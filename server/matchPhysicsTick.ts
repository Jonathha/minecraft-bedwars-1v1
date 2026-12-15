import { WebSocket } from 'ws';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import type { ServerPlayerData } from './anticheat/types';
import { findServerSupportTopY } from './anticheat/groundCheck';
import { resetAirSim } from './anticheat/airGravitySimulator';
import { getArenaBarriers, isSolidBlockOnServer } from './anticheat/serverWorldBlocks';
import { PredictionAntiCheat } from './anticheat/predictionAntiCheat';
import { ClientSocket, MatchRoom, matches } from './matchmaking';
import { resolveAuthoritativePlayerDeath } from './matchDeathHelper';
import { broadcastSimulatedMoveWithAntiEsp } from './wsAntiEspHelper';
import { recordReplayEvent } from './replayRecorder';

const SIM_GRAVITY = 22.0;
const SIM_TERMINAL_VEL_Y = -32.0;
const STALL_THRESHOLD_MS = 240;

function stepPlayerGravityAndKnockback(
  roomId: string,
  match: MatchRoom,
  playerId: string,
  team: 'red' | 'blue',
  pData: ServerPlayerData,
  ws: ClientSocket | undefined,
  isDisconnected: boolean,
  antiCheat: ServerAntiCheatEngine,
  now: number
): void {
  if (match.ended || pData.awaitingRespawn || pData.isFirstPacket) return;
  if (pData.teleportBypassUntil && now < pData.teleportBypassUntil) return;

  const pos = pData.lastPos;
  if (!pos) return;

  const prevTick = pData.lastGravityTickTime || (isDisconnected ? now - 100 : pData.lastPosTime);
  const rawDt = Math.max(0.02, Math.min((now - prevTick) / 1000, 0.15));
  pData.lastGravityTickTime = now;

  // Check if horizontally pushed by knockback while stalled/disconnected
  let vx = pData.stallSimVelX || 0;
  let vz = pData.stallSimVelZ || 0;
  const hasHorizMotion = Math.hypot(vx, vz) > 0.05;

  const supportTopY = findServerSupportTopY(pos.x, pos.y, pos.z, match.blocks);
  const curVelY = pData.airSim?.isAirborne
    ? pData.airSim.simVelY
    : (typeof pData.lastDY === 'number' && pData.lastDY > 0.02 ? Math.min(8.5, pData.lastDY / 0.05) : 0);

  const isRestingOnGround = supportTopY !== null && pos.y <= supportTopY + 0.08 && curVelY <= 0;

  if (isRestingOnGround && !hasHorizMotion) {
    if (Math.abs(pos.y - supportTopY) > 0.01) {
      pos.y = supportTopY;
      pData.lastGroundY = supportTopY;
      pData.lastLegitGroundedPos = { ...pos };
    }
    pData.airTicks = 0;
    resetAirSim(pData, supportTopY);
    return;
  }

  let changed = false;

  // Apply horizontal knockback drift (damped, respecting walls and barrier)
  if (hasHorizMotion) {
    const { barrierZ, barrierX } = getArenaBarriers(match.mapId);
    const rawNextX = pos.x + vx * rawDt;
    const nextX = barrierX !== null
      ? Math.max(-(barrierX - 0.28), Math.min(barrierX - 0.28, rawNextX))
      : rawNextX;
    const nextZ = Math.max(-(barrierZ - 0.28), Math.min(barrierZ - 0.28, pos.z + vz * rawDt));
    const blockedFeet = isSolidBlockOnServer(nextX, pos.y + 0.3, nextZ, match.blocks, match.mapId);
    const blockedHead = isSolidBlockOnServer(nextX, pos.y + 1.3, nextZ, match.blocks, match.mapId);
    if (!blockedFeet && !blockedHead) {
      pos.x = nextX;
      pos.z = nextZ;
      changed = true;
    } else {
      vx = 0;
      vz = 0;
    }
    const damp = Math.exp(-8.0 * rawDt);
    pData.stallSimVelX = Math.abs(vx * damp) < 0.08 ? 0 : vx * damp;
    pData.stallSimVelZ = Math.abs(vz * damp) < 0.08 ? 0 : vz * damp;
  }

  // Re-evaluate support after horizontal displacement
  const postHorizSupportY = findServerSupportTopY(pos.x, pos.y, pos.z, match.blocks);
  if (postHorizSupportY !== null && pos.y <= postHorizSupportY + 0.08 && curVelY <= 0) {
    if (Math.abs(pos.y - postHorizSupportY) > 0.005) {
      pos.y = postHorizSupportY;
      changed = true;
    }
    pData.lastGroundY = postHorizSupportY;
    pData.lastLegitGroundedPos = { ...pos };
    pData.airTicks = 0;
    resetAirSim(pData, postHorizSupportY);
  } else {
    // Player is airborne: simulate authoritative gravity so they never freeze in mid-air
    const nextVelY = Math.max(SIM_TERMINAL_VEL_Y, curVelY - SIM_GRAVITY * rawDt);
    let nextY = pos.y + nextVelY * rawDt;

    if (postHorizSupportY !== null && nextY <= postHorizSupportY && nextVelY <= 0) {
      nextY = postHorizSupportY;
      pos.y = nextY;
      pData.lastGroundY = nextY;
      pData.lastLegitGroundedPos = { ...pos };
      pData.airTicks = 0;
      resetAirSim(pData, nextY);
    } else {
      pos.y = nextY;
      pData.airTicks = (pData.airTicks || 0) + 1;
      pData.airSim = {
        isAirborne: true,
        airStartGroundY: pData.lastGroundY ?? pos.y,
        simY: nextY,
        simVelY: nextVelY,
        airCeilingY: Math.min(pData.airSim?.airCeilingY ?? Infinity, nextY + 0.15),
        forcedFallActive: pData.airSim?.forcedFallActive ?? false,
      };
      pData.airStallSimulated = true;
    }

    changed = true;
  }

  if (!changed) return;

  if (!isDisconnected && ws?.id) {
    PredictionAntiCheat.handleSetbackAck(ws.id, pos, pData.airSim?.simVelY ?? 0);
  }

  const rot = pData.lastRot || 0;
  const pitch = pData.lastPitch || 0;
  const armorTier = pData.armorTier || 0;
  const heldItem = pData.lastHeldItem ?? null;

  recordReplayEvent(roomId, {
    type: 'move',
    team,
    pos: { ...pos },
    yaw: rot,
    pitch,
    sneaking: false,
    heldItem,
    armorTier,
  });

  broadcastSimulatedMoveWithAntiEsp(
    playerId,
    team,
    roomId,
    match,
    pos,
    rot,
    { pitch, sneaking: false, heldItem, armorTier },
    antiCheat,
    ws
  );

  // Void death check while falling offline or stalled
  if (pos.y < -8) {
    resolveAuthoritativePlayerDeath({
      roomId,
      match,
      victimId: playerId,
      victimTeam: team,
      victimData: pData,
      victimWs: ws,
      antiCheat,
      excludeVictimBroadcast: false,
    });
  }
}

export function tickDisconnectedAndStalledPhysics(antiCheat: ServerAntiCheatEngine): void {
  const now = Date.now();
  for (const [roomId, match] of Array.from(matches.entries())) {
    if (match.ended || match.isPractice) continue;

    // 1. Disconnected sessions still within reconnect grace
    if (match.disconnectedSessions && match.disconnectedSessions.size > 0) {
      for (const [, disc] of Array.from(match.disconnectedSessions.entries())) {
        if (!disc.playerData) continue;
        const pid = disc.wsId || disc.playerData.id;
        stepPlayerGravityAndKnockback(
          roomId,
          match,
          pid,
          disc.team,
          disc.playerData,
          undefined,
          true,
          antiCheat,
          now
        );
        if (match.ended || !matches.has(roomId)) break;
      }
      if (!matches.has(roomId)) continue;
    }

    // 2. Active connected players whose movement packets stalled (e.g. frozen tab or fake-lag mid-air)
    for (const pWs of match.players) {
      if (pWs.readyState !== WebSocket.OPEN || !pWs.id || !pWs.team) continue;
      const pData = antiCheat.getPlayerData(pWs.id);
      if (!pData || pData.awaitingRespawn || pData.isFirstPacket) continue;
      if (now - pData.lastPosTime > STALL_THRESHOLD_MS) {
        stepPlayerGravityAndKnockback(
          roomId,
          match,
          pWs.id,
          pWs.team,
          pData,
          pWs,
          false,
          antiCheat,
          now
        );
        if (match.ended || !matches.has(roomId)) break;
      }
    }
  }
}
