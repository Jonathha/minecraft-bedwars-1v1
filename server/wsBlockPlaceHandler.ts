import { ClientSocket, send, broadcastMatch } from './matchmaking';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ARENA_BARRIER_Z } from './anticheat/serverWorldBlocks';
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
  const normalizedBlock = {
    x: Math.round(msg.block.x),
    y: Math.round(msg.block.y),
    z: Math.round(msg.block.z),
    type: msg.block.type,
    isVisual: msg.block.isVisual,
  };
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
  if (Math.abs(normalizedBlock.z) > ARENA_BARRIER_Z - 1) {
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
  const check = antiCheat.processBlockPlace(ws, normalizedBlock, match.blocks);
  if (!check.allowed) {
    send(ws, 'block:rejected', {
      pos: normalizedBlock,
      rule: check.violation?.rule || 'Placement Rejected',
      reason: check.violation?.details || 'Placement rejected by server anti-cheat',
      file: check.violation?.file || 'server/anticheat/placementDetector.ts',
      error: check.violation?.error || 'ERR_SERVER_PLACEMENT_REJECT',
      cause: check.violation?.cause || check.violation?.details || 'Servidor rejeitou a colocação do bloco.',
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
