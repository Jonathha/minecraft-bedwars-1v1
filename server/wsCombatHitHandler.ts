import { ClientSocket, MatchRoom, broadcastMatch, ensureMatchStats, send } from './matchmaking';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { handleServerViolation } from './anticheat/serverViolationHandler';
import { breakMobileEdgeSafetyOnServer } from './anticheat/mobileEdgeSafety';
import { resolveAuthoritativePlayerDeath } from './matchDeathHelper';
import { recordReplayEvent } from './replayRecorder';

export function handleCombatHit(
  ws: ClientSocket,
  roomId: string,
  match: MatchRoom | undefined,
  msg: any,
  antiCheat: ServerAntiCheatEngine
) {
  const attackerData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (attackerData?.awaitingRespawn) {
    handleServerViolation(ws, attackerData, {
      category: 'COMBAT',
      rule: 'Attack While Dead / Respawn Lock Bypass',
      weight: 5.5,
      details: 'Tentativa de ataque corpo-a-corpo durante o tempo de morte.',
      timestamp: Date.now(),
      file: 'server/wsCombatHitHandler.ts',
      error: 'ERR_DEAD_COMBAT',
      cause: 'Ataques são bloqueados enquanto o jogador aguarda o respawn.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }

  if (attackerData && ((attackerData.pendingSetback && Date.now() < attackerData.pendingSetback.until) || attackerData.airSim?.forcedFallActive)) {
    return;
  }

  let targetPos: { x: number; y: number; z: number } | undefined = undefined;
  let targetWsId: string | undefined = undefined;
  let targetData: ReturnType<ServerAntiCheatEngine['getPlayerData']> = undefined;
  let targetWs: ClientSocket | undefined = undefined;
  let isTargetDisconnected = false;

  if (match) {
    targetWs = match.players.find((p: any) => p !== ws && p.team === msg.targetTeam);
    if (targetWs && targetWs.id) {
      targetWsId = targetWs.id;
      targetData = antiCheat.getPlayerData(targetWs.id);
      if (targetData) targetPos = targetData.lastPos;
    }

    if (!targetData && match.disconnectedSessions && (msg.targetTeam === 'red' || msg.targetTeam === 'blue')) {
      for (const disc of match.disconnectedSessions.values()) {
        if (disc.team === msg.targetTeam && disc.playerData) {
          targetData = disc.playerData;
          targetWsId = disc.wsId || disc.playerData.id;
          targetPos = disc.playerData.lastPos;
          isTargetDisconnected = true;
          break;
        }
      }
    }
  }

  // Bloqueia dano se o alvo estiver morto/espectador ou com escudo de 0,5s pós-respawn controlado pelo servidor
  if (targetData?.awaitingRespawn) {
    return;
  }
  if (targetData?.spawnProtectionUntil && Date.now() < targetData.spawnProtectionUntil) {
    return;
  }

  const check = antiCheat.processCombatHit(
    ws,
    {
      targetTeam: msg.targetTeam,
      damage: msg.damage,
      dir: msg.dir,
      targetPos: msg.targetPos,
      lookDir: msg.lookDir,
      yaw: typeof msg.yaw === 'number' ? msg.yaw : undefined,
      pitch: typeof msg.pitch === 'number' ? msg.pitch : undefined,
    },
    targetPos,
    targetWsId,
    match ? match.blocks : undefined,
    targetData
  );
  if (!check.allowed) return;

  const now = Date.now();
  if (targetData) {
    breakMobileEdgeSafetyOnServer(targetData, now);
    if (targetWs && !isTargetDisconnected) {
      send(targetWs, 'player:edge_state', { active: false, broken: true, reason: 'damage' });
    }

    // Se o alvo está desconectado ou com pacotes travados, aplica impulso de knockback no estado simulado do servidor
    const targetStalled = isTargetDisconnected || (now - targetData.lastPosTime > 240);
    if (targetStalled && msg.dir && typeof msg.dir.x === 'number' && typeof msg.dir.z === 'number') {
      const hLen = Math.hypot(msg.dir.x, msg.dir.z);
      const nx = hLen > 0.001 ? msg.dir.x / hLen : 0;
      const nz = hLen > 0.001 ? msg.dir.z / hLen : 0;
      targetData.stallSimVelX = (targetData.stallSimVelX || 0) * 0.3 + nx * 7.2;
      targetData.stallSimVelZ = (targetData.stallSimVelZ || 0) * 0.3 + nz * 7.2;
      const curVy = targetData.airSim?.isAirborne ? targetData.airSim.simVelY : 0;
      targetData.airSim = {
        isAirborne: true,
        airStartGroundY: targetData.lastGroundY ?? targetData.lastPos.y,
        simY: targetData.lastPos.y,
        simVelY: Math.max(curVy, 4.8),
        airCeilingY: Infinity,
        forcedFallActive: false,
      };
    }

    // Cálculo autoritativo de dano/armadura e morte no servidor (impede imortalidade quando o cliente sai/trava)
    const tier = targetData.armorTier || 0;
    const reduction = tier === 3 ? 0.6 : tier === 2 ? 0.4 : tier === 1 ? 0.2 : 0;
    const finalDamage = Math.max(1, Math.round(msg.damage * (1 - reduction)));
    targetData.health = Math.max(0, (targetData.health ?? 20) - finalDamage);

    if (match && (ws.team === 'red' || ws.team === 'blue') && (msg.targetTeam === 'red' || msg.targetTeam === 'blue')) {
      const targetTeam: 'red' | 'blue' = msg.targetTeam;
      const stats = ensureMatchStats(match);
      stats[ws.team].damageDealt += finalDamage;
      stats[targetTeam].damageTaken += finalDamage;
      if (!match.lastDamagedBy) match.lastDamagedBy = {};
      match.lastDamagedBy[targetTeam] = { by: ws.team, at: now };
    }
  }

  if (match && match.players.length > 1) {
    if (ws.team && (msg.targetTeam === 'red' || msg.targetTeam === 'blue')) {
      const yaw = typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)
        ? msg.yaw
        : (attackerData?.lastRot || 0);
      const pitch = typeof msg.pitch === 'number' && Number.isFinite(msg.pitch)
        ? Math.max(-1.5708, Math.min(1.5708, msg.pitch))
        : (attackerData?.lastPitch || 0);
      recordReplayEvent(roomId, {
        type: 'hit',
        attackerTeam: ws.team,
        targetTeam: msg.targetTeam,
        damage: msg.damage,
        yaw,
        pitch,
        pos: attackerData?.lastPos ? { ...attackerData.lastPos } : undefined,
      });
      recordReplayEvent(roomId, {
        type: 'damage',
        targetTeam: msg.targetTeam,
        damage: msg.damage,
        dir: msg.dir,
      });
    }
    broadcastMatch(roomId, 'combat:damage', { targetTeam: msg.targetTeam, damage: msg.damage, dir: msg.dir });

    if (
      targetData &&
      (targetData.health ?? 20) <= 0 &&
      (msg.targetTeam === 'red' || msg.targetTeam === 'blue') &&
      targetWsId
    ) {
      resolveAuthoritativePlayerDeath({
        roomId,
        match,
        victimId: targetWsId,
        victimTeam: msg.targetTeam,
        victimData: targetData,
        victimWs: isTargetDisconnected ? undefined : targetWs,
        antiCheat,
        excludeVictimBroadcast: false,
      });
    }
  }
}
