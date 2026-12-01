import { ClientSocket, send } from './matchmaking';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { PredictionAntiCheat } from './anticheat/predictionAntiCheat';
import { handleServerViolation } from './anticheat/serverViolationHandler';
import { rollbackLastPlacedBlock } from './wsRollbackBlock';
import { broadcastMovementWithAntiEsp } from './wsAntiEspHelper';
import { ARENA_BARRIER_Z } from './anticheat/serverWorldBlocks';
import { computeForcedFallPos } from './anticheat/airGravitySimulator';
import { findServerSupportTopY } from './anticheat/groundCheck';
import { updateMobileEdgeSafetyOnServer } from './anticheat/mobileEdgeSafety';
import { runAimbotMovementAnalysis } from './anticheat/aimbotCheckHandler';
import { recordReplayEvent } from './replayRecorder';

function recordMoveFrame(ws: ClientSocket, roomId: string, msg: any) {
  if (!ws.team || !msg.pos) return;
  recordReplayEvent(roomId, {
    type: 'move',
    team: ws.team,
    pos: { x: msg.pos.x, y: msg.pos.y, z: msg.pos.z },
    yaw: typeof msg.rot === 'number' && Number.isFinite(msg.rot) ? msg.rot : 0,
    pitch: typeof msg.pitch === 'number' && Number.isFinite(msg.pitch) ? Math.max(-1.5708, Math.min(1.5708, msg.pitch)) : 0,
    sneaking: Boolean(msg.keys?.sneak),
    heldItem: msg.heldItem && typeof msg.heldItem.id === 'string'
      ? {
          id: msg.heldItem.id,
          type: typeof msg.heldItem.type === 'string' ? msg.heldItem.type : undefined,
          blockType: typeof msg.heldItem.blockType === 'number' ? msg.heldItem.blockType : undefined,
        }
      : null,
    armorTier: typeof msg.armorTier === 'number' ? msg.armorTier : 0,
  });
}

export function handlePlayerMovement(
  ws: ClientSocket,
  roomId: string,
  match: any,
  msg: any,
  antiCheat: ServerAntiCheatEngine
) {
  if (!msg.pos) return;
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pData?.awaitingRespawn) {
    const inBounds =
      Math.abs(msg.pos.x) <= 55 &&
      msg.pos.y >= -10 &&
      msg.pos.y <= 55 &&
      Math.abs(msg.pos.z) <= ARENA_BARRIER_Z + 4;
    if (!inBounds && pData.lastPos) {
      send(ws, 'player:teleport', { pos: pData.lastPos });
      return;
    }
    pData.lastPos = { ...msg.pos };
    pData.lastPosTime = Date.now();
    pData.lastRot = msg.rot || 0;
    return;
  }
  if (pData) {
    if (typeof msg.ping === 'number') pData.lastPing = Math.round(msg.ping);
    if (typeof msg.fps === 'number') pData.lastFps = Math.round(msg.fps);
    pData.lastClientGrounded = Boolean(msg.isGrounded);
    if (typeof msg.pitch === 'number' && Number.isFinite(msg.pitch)) pData.lastPitch = Math.max(-1.5708, Math.min(1.5708, msg.pitch));
    pData.lastHeldItem = msg.heldItem && typeof msg.heldItem.id === 'string'
      ? {
          id: msg.heldItem.id,
          type: typeof msg.heldItem.type === 'string' ? msg.heldItem.type : undefined,
          blockType: typeof msg.heldItem.blockType === 'number' ? msg.heldItem.blockType : undefined,
        }
      : null;
  }
  if (msg.isTeleport && pData) {
    // Só aceita isTeleport se o servidor autorizou o teleporte previamente (ex: pérola validada ou respawn)
    if (pData.teleportBypassUntil && Date.now() < pData.teleportBypassUntil) {
      pData.lastPos = { ...msg.pos };
      pData.lastPosTime = Date.now();
      pData.lastLegitGroundedPos = { ...msg.pos };
      pData.lastGroundY = msg.pos.y;
      pData.airTicks = 0;
      pData.speedSamples = [];
      pData.speedViolationScore = 0;
      pData.posHistory = [{ pos: { ...msg.pos }, timestamp: Date.now() }];
      if (ws.id) PredictionAntiCheat.handleRespawn(ws.id, msg.pos);
    }
  }
  const lastValidPos = pData && pData.lastPos ? { ...pData.lastPos } : undefined;
  if (Math.abs(msg.pos.z) > ARENA_BARRIER_Z) {
    if (lastValidPos) send(ws, 'player:teleport', { pos: lastValidPos });
    return;
  }

  const now = Date.now();
  if (pData && pData.airStallSimulated) {
    const stalledAboveSim = msg.pos.y > pData.lastPos.y + 0.45 && !(pData.knockbackUntil && now < pData.knockbackUntil);
    const supportTopY = stalledAboveSim
      ? findServerSupportTopY(pData.lastPos.x, pData.lastPos.y, pData.lastPos.z, match?.blocks)
      : null;
    const isLegitGroundJumpRecovery =
      supportTopY !== null &&
      pData.lastPos.y <= supportTopY + 0.08 &&
      msg.pos.y <= supportTopY + 1.78;
    pData.airStallSimulated = false;
    pData.stallSimVelX = 0;
    pData.stallSimVelZ = 0;
    if (stalledAboveSim && !isLegitGroundJumpRecovery && (!pData.teleportBypassUntil || now >= pData.teleportBypassUntil)) {
      const fallenPos = { ...pData.lastPos };
      pData.pendingSetback = { pos: fallenPos, until: now + Math.max(900, ((pData.lastPing || 200) * 2) + 450) };
      pData.lastPosTime = now;
      send(ws, 'player:teleport', { pos: fallenPos });
      if (ws.id) PredictionAntiCheat.handleSetbackAck(ws.id, fallenPos, pData.airSim?.simVelY ?? -5.0);
      handleServerViolation(ws, pData, {
        category: 'FLY',
        rule: 'Air Freeze / Mid-Air Packet Stall',
        weight: 4.5,
        details: `Tentou permanecer congelado no ar após pausa de pacotes (clienteY=${msg.pos.y.toFixed(2)}, servidorY=${fallenPos.y.toFixed(2)})`,
        timestamp: now,
        file: 'server/wsMovementHandler.ts',
        error: 'ERR_AIR_FREEZE_STALL',
        cause: 'O servidor aplicou gravidade durante a interrupção de pacotes e impediu flutuação no ar.',
      }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
      return;
    }
  }
  if (pData && pData.pendingSetback) {
    if (pData.airSim?.forcedFallActive && msg.pos.y > pData.pendingSetback.pos.y + 0.25) {
      const nextDrop = computeForcedFallPos(pData, pData.pendingSetback.pos, 0.05, match?.blocks);
      pData.pendingSetback = { pos: nextDrop, until: now + Math.max(900, ((pData.lastPing || 200) * 2) + 450) };
      pData.lastPos = { ...nextDrop };
      pData.lastPosTime = now;
      send(ws, 'player:teleport', { pos: nextDrop });
      return;
    }
    const distToSetback = Math.hypot(
      msg.pos.x - pData.pendingSetback.pos.x,
      msg.pos.y - pData.pendingSetback.pos.y,
      msg.pos.z - pData.pendingSetback.pos.z
    );
    if (distToSetback <= 1.35) {
      pData.pendingSetback = undefined;
      pData.lastPos = { ...msg.pos };
      pData.lastPosTime = now;
      pData.lastRot = msg.rot || 0;
      pData.airTicks = 0;
      pData.hoverTicks = 0;
      pData.lastDY = 0;
      pData.speedSamples = [];
      pData.posHistory = [{ pos: { ...msg.pos }, timestamp: now }];
      if (ws.id) {
        PredictionAntiCheat.handleSetbackAck(
          ws.id,
          msg.pos,
          pData.airSim?.forcedFallActive ? pData.airSim.simVelY : 0
        );
      }
      recordMoveFrame(ws, roomId, msg);
      broadcastMovementWithAntiEsp(ws, roomId, match, msg, antiCheat);
      return;
    }
    if (now < pData.pendingSetback.until) {
      return;
    }
    const retryPos = { ...pData.pendingSetback.pos };
    pData.pendingSetback.until = now + Math.max(900, ((pData.lastPing || 200) * 2) + 450);
    send(ws, 'player:teleport', { pos: retryPos });
    return;
  }

  if (pData) {
    const edgeRes = updateMobileEdgeSafetyOnServer(
      pData,
      msg.pos,
      Boolean(msg.isMobile),
      Boolean(msg.keys?.sneak),
      Boolean(msg.keys?.jump),
      typeof msg.isGrounded === 'boolean' ? msg.isGrounded : undefined,
      now,
      match?.blocks
    );
    if (edgeRes.stateChanged || edgeRes.reason) {
      send(ws, 'player:edge_state', {
        active: edgeRes.active,
        broken: edgeRes.broken,
        reason: edgeRes.reason,
      });
    }
    if (edgeRes.forcedDropPos) {
      pData.teleportBypassUntil = now + 260;
      pData.lastPos = { ...edgeRes.forcedDropPos };
      pData.lastPosTime = now;
      pData.speedSamples = [];
      pData.posHistory = [{ pos: { ...edgeRes.forcedDropPos }, timestamp: now }];
      if (ws.id) PredictionAntiCheat.handleRespawn(ws.id, edgeRes.forcedDropPos);
      send(ws, 'player:teleport', { pos: edgeRes.forcedDropPos });
      return;
    }
  }

  const check = antiCheat.processMovement(ws, msg.pos, msg.rot || 0, match.blocks, msg.keys, msg.isGrounded);
  if (!check.allowed) {
    rollbackLastPlacedBlock(roomId, match, pData);
    const targetPos = check.setbackPos || (pData && pData.lastLegitGroundedPos ? pData.lastLegitGroundedPos : lastValidPos);
    if (targetPos) {
      send(ws, 'player:teleport', { pos: targetPos });
      if (pData) {
        const graceMs = Math.max(900, ((pData.lastPing || 200) * 2) + 450);
        pData.pendingSetback = { pos: { ...targetPos }, until: now + graceMs };
        pData.lastPos = { ...targetPos };
        pData.lastPosTime = now;
        pData.teleportBypassUntil = 0;
        pData.isFirstPacket = false;
        pData.airTicks = 0;
        pData.hoverTicks = 0;
        pData.hoverBuffer = 0;
        pData.fallBoostBuffer = 0;
        pData.highJumpBuffer = 0;
        pData.speedViolationScore = 0;
        pData.speedSamples = [];
        pData.lastDY = 0;
        pData.posHistory = [{ pos: { ...targetPos }, timestamp: now }];
        if (ws.id) {
          PredictionAntiCheat.handleSetbackAck(
            ws.id,
            targetPos,
            pData.airSim?.forcedFallActive ? pData.airSim.simVelY : 0
          );
        }
      }
    }
    if (pData && check.violation) {
      handleServerViolation(ws, pData, check.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    }
    return;
  }

  if (pData && lastValidPos) {
    const predCheck = PredictionAntiCheat.validateMovement(pData, msg.pos, msg.rot || 0, msg.keys, msg.isGrounded, msg.dt, msg.velocity, match.blocks);
    if (!predCheck.allowed && predCheck.violation) {
      rollbackLastPlacedBlock(roomId, match, pData);
      const teleportPos = predCheck.setbackPos || (pData.lastLegitGroundedPos ? pData.lastLegitGroundedPos : lastValidPos);
      send(ws, 'player:teleport', { pos: teleportPos });
      const graceMs = Math.max(900, ((pData.lastPing || 200) * 2) + 450);
      pData.pendingSetback = { pos: { ...teleportPos }, until: now + graceMs };
      pData.lastPos = { ...teleportPos };
      pData.lastPosTime = now;
      pData.teleportBypassUntil = 0;
      pData.isFirstPacket = false;
      pData.airTicks = 0;
      pData.hoverTicks = 0;
      pData.hoverBuffer = 0;
      pData.fallBoostBuffer = 0;
      pData.highJumpBuffer = 0;
      pData.speedViolationScore = 0;
      pData.speedSamples = [];
      pData.lastDY = 0;
      pData.posHistory = [{ pos: { ...teleportPos }, timestamp: now }];
      if (ws.id) {
        PredictionAntiCheat.handleSetbackAck(
          ws.id,
          teleportPos,
          pData.airSim?.forcedFallActive ? pData.airSim.simVelY : 0
        );
      }
      handleServerViolation(ws, pData, predCheck.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
      return;
    }
  }

  if (pData) {
    const aimbotMoveCheck = runAimbotMovementAnalysis(pData, msg.rot || 0);
    if (!aimbotMoveCheck.allowed && aimbotMoveCheck.violation) {
      pData.aimbotFlags = (pData.aimbotFlags || 0) + 1;
      handleServerViolation(ws, pData, aimbotMoveCheck.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    }
  }

  recordMoveFrame(ws, roomId, msg);
  broadcastMovementWithAntiEsp(ws, roomId, match, msg, antiCheat);
}
