import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, matches, endedRooms, send } from './matchmaking';
import { handlePlayerMovement } from './wsMovementHandler';
import { handleCombatHit } from './wsCombatHitHandler';
import { handleBlockPlace } from './wsBlockPlaceHandler';
import { handleBlockAndBedBreak } from './wsBlockBreakHandler';

function getOrCreateMatch(ws: ClientSocket): { roomId: string; match: any } | null {
  if (ws.room && endedRooms.has(ws.room)) {
    const ended = endedRooms.get(ws.room)!;
    const isMatchEnd = ended.reason === 'final_kill' || ended.reason === 'opponent_banned' || ended.reason === 'opponent_kicked';
    send(ws, isMatchEnd ? 'match:ended' : 'match:aborted', { reason: ended.reason, winnerTeam: ended.winnerTeam });
    ws.room = undefined;
    ws.initializedRoom = undefined;
    return null;
  }
  const roomId = ws.room || ws.initializedRoom;
  if (!roomId || !ws.initializedRoom) {
    return null;
  }
  const existing = matches.get(roomId);
  if (existing?.ended) {
    send(ws, 'match:ended', { winnerTeam: existing.winnerTeam, reason: 'final_kill' });
    ws.room = undefined;
    ws.initializedRoom = undefined;
    return null;
  }
  if (!existing) {
    return null;
  }
  ws.room = roomId;
  return { roomId, match: existing };
}

export function handleMoveAndCombat(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  const res = getOrCreateMatch(ws);
  if (!res) return;
  const { roomId, match } = res;
  if (msg.type === 'player:move') {
    handlePlayerMovement(ws, roomId, match, msg, antiCheat);
  } else if (msg.type === 'combat:hit') {
    handleCombatHit(ws, roomId, match, msg, antiCheat);
  }
}

export function handleBlockAndBed(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  const res = getOrCreateMatch(ws);
  if (!res) return;
  const { roomId, match } = res;
  if (msg.type === 'block:place') {
    handleBlockPlace(ws, roomId, match, msg, antiCheat);
  } else if (msg.type === 'block:break' || msg.type === 'bed:break') {
    handleBlockAndBedBreak(ws, roomId, match, msg, antiCheat);
  }
}
