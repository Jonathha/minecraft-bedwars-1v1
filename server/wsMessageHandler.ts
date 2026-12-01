import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, matches, send } from './matchmaking';
import { handleMoveAndCombat, handleBlockAndBed } from './wsCombatBlockHandler';
import {
  handleMailboxMarkRead,
  handleMailboxRequest,
  handleMatchReport,
  handlePostMatchReplayReport,
} from './reportAnalyzer';
import { getSavedReplayForClient } from './replayRecorder';
import {
  handleMatchLeave,
  handleMatchRejoin,
  handleMatchStart,
  handleQueueJoin,
  handleQueueLeave,
  handleSessionInit,
  handleWsClose,
  isRoomLocked,
} from './wsSessionHandler';
import {
  handleBotBlockAction,
  handleDirectTeleport,
  handlePearlLand,
  handlePearlThrow,
  handlePlayerDeath,
  handlePlayerHeal,
  handlePlayerRespawn,
  handlePlayerSwing,
  handleShopBuy,
} from './wsActionHandler';

export { handleWsClose };

export function handleWsMessage(ws: ClientSocket, raw: any, antiCheat: ServerAntiCheatEngine) {
  ws.lastSeen = Date.now();
  if (!ws.msgWindowStart || ws.lastSeen - ws.msgWindowStart > 1000) { ws.msgWindowStart = ws.lastSeen; ws.msgCount = 0; }
  ws.msgCount = (ws.msgCount || 0) + 1;
  if (ws.msgCount > 300) { ws.close(1008, 'Rate limit'); return; }
  try {
    const msg = JSON.parse(raw.toString());
    if (msg.type !== 'ping:check' && msg.type !== 'mailbox:request' && msg.type !== 'mailbox:mark_read') {
      ws.lastGamePacketAt = ws.lastSeen;
    }
    if (msg.type === 'session:init') {
      handleSessionInit(ws, msg);
    } else if (msg.type === 'mailbox:request') {
      handleMailboxRequest(ws);
    } else if (msg.type === 'mailbox:mark_read') {
      handleMailboxMarkRead(ws);
    } else if (msg.type === 'queue:join') {
      handleQueueJoin(ws, msg);
    } else if (msg.type === 'queue:leave') {
      handleQueueLeave(ws);
    } else if (msg.type === 'match:rejoin') {
      handleMatchRejoin(ws, msg, antiCheat);
    } else if (msg.type === 'match:start') {
      handleMatchStart(ws, msg, antiCheat);
    } else if (msg.type === 'player:respawn') {
      handlePlayerRespawn(ws, antiCheat);
    } else if (msg.type === 'player:swing') {
      handlePlayerSwing(ws, antiCheat);
    } else if (msg.type === 'pearl:throw') {
      handlePearlThrow(ws, msg, antiCheat);
    } else if (msg.type === 'pearl:land') {
      handlePearlLand(ws, msg, antiCheat);
    } else if (msg.type === 'player:teleport') {
      handleDirectTeleport(ws, msg, antiCheat);
    } else if (msg.type === 'player:heal') {
      handlePlayerHeal(ws, msg, antiCheat);
    } else if (msg.type === 'ping:check') {
      send(ws, 'ping:reply', { clientTime: msg.clientTime, serverTime: Date.now() });
    } else if (msg.type === 'shop:buy') {
      handleShopBuy(ws, msg, antiCheat);
    } else if (msg.type === 'match:report') {
      const targetRoomId = typeof msg.roomId === 'string' && msg.roomId ? msg.roomId : (ws.room || '');
      const match = targetRoomId ? matches.get(targetRoomId) : undefined;
      if (!match || match.ended) {
        handlePostMatchReplayReport(ws, targetRoomId, msg, antiCheat);
        return;
      }
      if (isRoomLocked(ws)) return;
      handleMatchReport(ws, targetRoomId, match, msg, antiCheat);
    } else if (msg.type === 'replay:request') {
      const targetRoomId = typeof msg.roomId === 'string' ? msg.roomId : '';
      const replay = getSavedReplayForClient(targetRoomId, ws.sessionId, ws.id);
      if (!replay) {
        send(ws, 'replay:error', { message: 'Replay indisponível para esta partida.' });
        return;
      }
      send(ws, 'replay:data', { replay });
    } else if (msg.type === 'replay:report') {
      const targetRoomId = typeof msg.roomId === 'string' ? msg.roomId : '';
      handlePostMatchReplayReport(ws, targetRoomId, msg, antiCheat);
    } else if (msg.type === 'player:move' || msg.type === 'combat:hit') {
      handleMoveAndCombat(ws, msg, antiCheat);
    } else if (msg.type === 'block:place' || msg.type === 'block:break' || msg.type === 'bed:break') {
      handleBlockAndBed(ws, msg, antiCheat);
    } else if (msg.type === 'bot:block_place' || msg.type === 'bot:block_break') {
      handleBotBlockAction(ws, msg);
    } else if (msg.type === 'player:death') {
      handlePlayerDeath(ws, antiCheat);
    } else if (msg.type === 'match:leave') {
      handleMatchLeave(ws, antiCheat);
    }
  } catch {}
}
