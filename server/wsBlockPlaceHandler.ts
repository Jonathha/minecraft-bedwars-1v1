import { ClientSocket, ensureMatchStats, send, broadcastMatch } from './matchmaking';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { getArenaBarriers } from './anticheat/serverWorldBlocks';
import { canPlaceBlocksOnMap } from '../src/shared/arenaMaps';
import { handleServerViolation } from './anticheat/serverViolationHandler';
import { recordReplayEvent } from './replayRecorder';

export function handleBlockPlace(
  ws: ClientSocket,
  roomId: string,
  match: any,
  msg: any,
  antiCheat: ServerAntiCheatEngine
) {
  if (!msg.block) return;
  const pDataCheck = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pDataCheck?.awaitingRespawn) {
    send(ws, 'block:rejected', {
      pos: msg.block,
      rule: 'Action While Dead',
      reason: 'Colocação de bloco bloqueada durante o respawn.',
      file: 'server/wsBlockPlaceHandler.ts',
      error: 'ERR_DEAD_BLOCK_PLACE',
      cause: 'Ações são bloqueadas durante a tela de morte de 3 segundos.',
    });
    handleServerViolation(ws, pDataCheck, {
      category: 'PLACEMENT',
      rule: 'Place While Dead / Respawn Lock Bypass',
      weight: 5.0,
      details: 'Tentativa de colocar bloco durante o tempo de morte.',
      timestamp: Date.now(),
      file: 'server/wsBlockPlaceHandler.ts',
      error: 'ERR_DEAD_BLOCK_PLACE',
      cause: 'Colocação de blocos é bloqueada enquanto o jogador aguarda o respawn.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }
  const sanitizeVec3 = (v: any): { x: number; y: number; z: number } | undefined => {
    if (
      v &&
      typeof v.x === 'number' && Number.isFinite(v.x) &&
      typeof v.y === 'number' && Number.isFinite(v.y) &&
      typeof v.z === 'number' && Number.isFinite(v.z)
    ) {
      return { x: v.x, y: v.y, z: v.z };
    }
    return undefined;
  };
  const normalizedBlock = {
    x: Math.round(msg.block.x),
    y: Math.round(msg.block.y),
    z: Math.round(msg.block.z),
    type: msg.block.type,
    isVisual: msg.block.isVisual,
    faceNormal: sanitizeVec3(msg.block.faceNormal),
    cameraDir: sanitizeVec3(msg.block.cameraDir),
    cameraPos: sanitizeVec3(msg.block.cameraPos),
  };
  if (!canPlaceBlocksOnMap(match?.mapId)) {
    send(ws, 'block:rejected', {
      pos: normalizedBlock,
      rule: 'Mode Disallows Blocks',
      reason: 'Colocação de blocos desativada na Arena Plana.',
      file: 'server/wsBlockPlaceHandler.ts',
      error: 'ERR_MODE_NO_BLOCKS',
      cause: 'A Arena Plana é um duelo PvP puro sem blocos.',
    });
    return;
  }
  if (pDataCheck && ((pDataCheck.pendingSetback && Date.now() < pDataCheck.pendingSetback.until) || pDataCheck.airSim?.forcedFallActive)) {
    send(ws, 'block:rejected', {
      pos: normalizedBlock,
      rule: 'Movement Setback Active',
      reason: 'Aguarde sincronização de posição do servidor',
      file: 'server/wsBlockPlaceHandler.ts',
      error: 'ERR_SETBACK_LOCK',
      cause: 'Colocação de blocos é bloqueada enquanto o servidor corrige a posição do jogador.',
    });
    return;
  }
  const { barrierZ, barrierX } = getArenaBarriers(match?.mapId);
  if (Math.abs(normalizedBlock.z) > barrierZ - 1 || (barrierX !== null && Math.abs(normalizedBlock.x) > barrierX - 1)) {
    send(ws, 'block:rejected', {
      pos: normalizedBlock,
      rule: 'Arena Barrier',
      reason: 'Construção além da barreira da arena',
      file: 'server/wsBlockPlaceHandler.ts',
      error: 'ERR_ARENA_BARRIER',
      cause: 'Não é possível construir atrás da barreira.',
    });
    return;
  }
  const matchPlayers: Array<{ id: string; data: NonNullable<ReturnType<ServerAntiCheatEngine['getPlayerData']>> }> = [];
  if (Array.isArray(match?.players)) {
    for (const pWs of match.players) {
      if (!pWs?.id) continue;
      const d = antiCheat.getPlayerData(pWs.id);
      if (d) matchPlayers.push({ id: pWs.id, data: d });
    }
  }
  if (match?.disconnectedSessions instanceof Map) {
    for (const [, disc] of match.disconnectedSessions.entries()) {
      if (disc?.playerData) {
        const pid = disc.wsId || disc.playerData.id;
        if (!matchPlayers.some(mp => mp.id === pid)) {
          matchPlayers.push({ id: pid, data: disc.playerData });
        }
      }
    }
  }

  const check = antiCheat.processBlockPlace(ws, normalizedBlock, match.blocks, matchPlayers);
  if (!check.allowed) {
    send(ws, 'block:rejected', {
      pos: normalizedBlock,
      rule: check.violation?.rule || check.rejectReason?.rule || 'Placement Rejected',
      reason: check.violation?.details || check.rejectReason?.reason || 'Placement rejected by server anti-cheat',
      file: check.violation?.file || check.rejectReason?.file || 'server/anticheat/placementDetector.ts',
      error: check.violation?.error || check.rejectReason?.error || 'ERR_SERVER_PLACEMENT_REJECT',
      cause: check.violation?.cause || check.rejectReason?.cause || check.violation?.details || 'Servidor rejeitou a colocação do bloco.',
      details: check.violation ? {
        category: check.violation.category,
        weight: check.violation.weight,
        details: check.violation.details,
        file: check.violation.file,
        error: check.violation.error,
        cause: check.violation.cause,
      } : undefined,
    });
    return;
  }
  match.blocks.push(normalizedBlock);
  if (ws.team === 'red' || ws.team === 'blue') {
    const teamStats = ensureMatchStats(match)[ws.team];
    teamStats.blocksPlaced += 1;
  }
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pData) {
    pData.recentPlacedBlocks = pData.recentPlacedBlocks || [];
    pData.recentPlacedBlocks.push({ x: normalizedBlock.x, y: normalizedBlock.y, z: normalizedBlock.z, timestamp: Date.now() });
    if (pData.recentPlacedBlocks.length > 50) pData.recentPlacedBlocks.shift();
  }
  recordReplayEvent(roomId, {
    type: 'block_place',
    block: {
      x: normalizedBlock.x,
      y: normalizedBlock.y,
      z: normalizedBlock.z,
      type: normalizedBlock.type,
    },
  });
  send(ws, 'block:confirmed', { block: normalizedBlock });
  broadcastMatch(roomId, 'block:placed', { block: normalizedBlock }, ws);
}
