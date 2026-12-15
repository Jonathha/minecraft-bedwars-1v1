import { ClientSocket, broadcastMatch, ensureMatchStats, send } from './matchmaking';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { handleServerViolation } from './anticheat/serverViolationHandler';
import { canPlaceBlocksOnMap, hasBedsOnMap } from '../src/shared/arenaMaps';
import { registerRoomBedState } from './anticheat/serverWorldBlocks';
import { recordReplayEvent } from './replayRecorder';

export function handleBlockAndBedBreak(
  ws: ClientSocket,
  roomId: string,
  match: any,
  msg: any,
  antiCheat: ServerAntiCheatEngine
) {
  const pData = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  if (pData?.awaitingRespawn) {
    if (msg.type === 'block:break' && msg.pos && typeof msg.pos.x === 'number' && typeof msg.pos.y === 'number' && typeof msg.pos.z === 'number') {
      const rx = Math.round(msg.pos.x);
      const ry = Math.round(msg.pos.y);
      const rz = Math.round(msg.pos.z);
      const existing = match?.blocks?.find((b: any) => Math.round(b.x) === rx && Math.round(b.y) === ry && Math.round(b.z) === rz);
      send(ws, 'block:break_rejected', {
        pos: { x: rx, y: ry, z: rz },
        blockType: existing?.type || 0,
        rule: 'Break While Dead',
        reason: 'Quebra de bloco bloqueada durante o respawn.',
        error: 'ERR_DEAD_BREAK',
      });
    } else if (msg.type === 'bed:break') {
      send(ws, 'bed:break_rejected', {
        team: msg.team,
        redBed: match?.redBed ?? true,
        blueBed: match?.blueBed ?? true,
        rule: 'Break While Dead',
        reason: 'Quebra de cama bloqueada durante o respawn.',
        error: 'ERR_DEAD_BREAK',
      });
    }
    handleServerViolation(ws, pData, {
      category: 'PLACEMENT',
      rule: 'Break While Dead / Respawn Lock Bypass',
      weight: 5.5,
      details: `Tentativa de quebrar (${msg.type}) durante o tempo de morte.`,
      timestamp: Date.now(),
      file: 'server/wsBlockBreakHandler.ts',
      error: 'ERR_DEAD_BREAK',
      cause: 'Quebra de blocos e camas é bloqueada enquanto o jogador aguarda o respawn.',
    }, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return;
  }

  if (pData && ((pData.pendingSetback && Date.now() < pData.pendingSetback.until) || pData.airSim?.forcedFallActive)) {
    if (msg.type === 'block:break' && msg.pos && typeof msg.pos.x === 'number' && typeof msg.pos.y === 'number' && typeof msg.pos.z === 'number') {
      const rx = Math.round(msg.pos.x);
      const ry = Math.round(msg.pos.y);
      const rz = Math.round(msg.pos.z);
      const existing = match?.blocks?.find((b: any) => Math.round(b.x) === rx && Math.round(b.y) === ry && Math.round(b.z) === rz);
      send(ws, 'block:break_rejected', {
        pos: { x: rx, y: ry, z: rz },
        blockType: existing?.type || 0,
        rule: 'Movement Setback Active',
        reason: 'Aguarde sincronização de posição do servidor.',
        error: 'ERR_SETBACK_LOCK',
        cause: 'Ações são bloqueadas enquanto o servidor corrige a posição do jogador.',
      });
    } else if (msg.type === 'bed:break') {
      send(ws, 'bed:break_rejected', {
        team: msg.team,
        redBed: match?.redBed ?? true,
        blueBed: match?.blueBed ?? true,
        rule: 'Movement Setback Active',
        reason: 'Aguarde sincronização de posição do servidor.',
        error: 'ERR_SETBACK_LOCK',
        cause: 'Ações são bloqueadas enquanto o servidor corrige a posição do jogador.',
      });
    }
    return;
  }

  if (msg.type === 'block:break') {
    if (!msg.pos || typeof msg.pos.x !== 'number' || typeof msg.pos.y !== 'number' || typeof msg.pos.z !== 'number') return;
    const rx = Math.round(msg.pos.x);
    const ry = Math.round(msg.pos.y);
    const rz = Math.round(msg.pos.z);
    const existing = match?.blocks?.find((b: any) => Math.round(b.x) === rx && Math.round(b.y) === ry && Math.round(b.z) === rz);
    if (!canPlaceBlocksOnMap(match?.mapId)) {
      send(ws, 'block:break_rejected', {
        pos: { x: rx, y: ry, z: rz },
        blockType: existing?.type || 0,
        rule: 'Mode Disallows Blocks',
        reason: 'Quebra de blocos desativada na Arena Plana.',
        error: 'ERR_MODE_NO_BLOCKS',
      });
      return;
    }
    const check = antiCheat.processBlockBreak(ws, msg.pos, match ? match.blocks : undefined);
    if (!check.allowed) {
      send(ws, 'block:break_rejected', {
        pos: { x: rx, y: ry, z: rz },
        blockType: existing?.type || 0,
        rule: check.violation?.rule || 'Block Break Rejected',
        reason: check.violation?.details || 'Quebra de bloco rejeitada pelo servidor.',
        error: check.violation?.error || 'ERR_SERVER_BREAK_REJECT',
        cause: check.violation?.cause || check.violation?.details || 'O servidor rejeitou a quebra deste bloco.',
      });
      return;
    }
    if (match && (ws.team === 'red' || ws.team === 'blue')) {
      ensureMatchStats(match)[ws.team].blocksBroken += 1;
    }
    recordReplayEvent(roomId, { type: 'block_break', pos: { x: rx, y: ry, z: rz } });
    broadcastMatch(roomId, 'block:broken', { pos: { x: rx, y: ry, z: rz } }, ws);
  } else if (msg.type === 'bed:break') {
    if (!hasBedsOnMap(match?.mapId)) {
      send(ws, 'bed:break_rejected', {
        team: msg.team,
        redBed: false,
        blueBed: false,
        rule: 'Mode Disallows Beds',
        reason: 'Não há camas na Arena Plana.',
        error: 'ERR_MODE_NO_BEDS',
      });
      return;
    }
    if (match) {
      const check = antiCheat.processBedBreak(ws, msg.team, match);
      if (!check.allowed) {
        send(ws, 'bed:break_rejected', {
          team: msg.team,
          redBed: match.redBed,
          blueBed: match.blueBed,
          rule: check.violation?.rule || 'Bed Break Rejected',
          reason: check.violation?.details || 'Quebra de cama rejeitada pelo servidor.',
          error: check.violation?.error || 'ERR_SERVER_BED_BREAK_REJECT',
          cause: check.violation?.cause || check.violation?.details || 'O servidor rejeitou a destruição da cama.',
        });
        return;
      }
      if (msg.team === 'red') match.redBed = false;
      if (msg.team === 'blue') match.blueBed = false;
      registerRoomBedState(match.blocks, Boolean(match.redBed), Boolean(match.blueBed));
      if (ws.team === 'red' || ws.team === 'blue') {
        ensureMatchStats(match)[ws.team].bedsBroken += 1;
      }
    }
    if ((msg.team === 'red' || msg.team === 'blue') && ws.team) {
      recordReplayEvent(roomId, { type: 'bed_break', team: msg.team, by: ws.team });
    }
    broadcastMatch(roomId, 'bed:broken', { team: msg.team, by: ws.team });
  }
}
