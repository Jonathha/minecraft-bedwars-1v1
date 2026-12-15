import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, matches, send } from './matchmaking';
import { handleMoveAndCombat, handleBlockAndBed } from './wsCombatBlockHandler';
import {
  handleMailboxMarkRead,
  handleMailboxRequest,
  handleMatchReport,
  handlePostMatchReplayReport,
} from './reportAnalyzer';
import { REPLAY_SYSTEM_ENABLED, getSavedReplayForClient } from './replayRecorder';
import {
  handleMatchLeave,
  handleMatchRejoin,
  handleMatchStart,
  handleQueueJoin,
  handleQueueLeave,
  handleSessionInit,
  handleWsClose,
  isRoomLocked,
  sendRankingToSocket,
} from './wsSessionHandler';
import { ensureMatchStats } from './matchmaking';
import { recordRankedMatchOutcome, resolveRankKey } from './rankStore';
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
    if (msg.type !== 'ping:check' && msg.type !== 'mailbox:request' && msg.type !== 'mailbox:mark_read' && msg.type !== 'rank:request') {
      ws.lastGamePacketAt = ws.lastSeen;
    }
    if (msg.type === 'session:init') {
      handleSessionInit(ws, msg);
    } else if (msg.type === 'rank:request') {
      if (typeof msg.name === 'string' && msg.name.trim()) {
        ws.name = String(msg.name).slice(0, 24);
      }
      sendRankingToSocket(ws);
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
    } else if (msg.type === 'match:bot_end') {
      const roomId = ws.room || '';
      const match = roomId ? matches.get(roomId) : undefined;
      if (!match || !match.isRankedBot || match.botMatchSettled) return;
      const won = msg.won === true;
      const durationSec = Math.max(1, Math.round((Date.now() - (match.startedAt || Date.now())) / 1000));
      // Server-side integrity check: cannot claim win on a ranked bot match unless opponent bed was actually broken via server-validated bed:break
      if (won && match.blueBed) return;
      match.botMatchSettled = true;
      match.ended = true;
      match.winnerTeam = won ? 'red' : 'blue';
      const serverStats = ensureMatchStats(match).red;
      const clientStats = msg.stats && typeof msg.stats === 'object' ? msg.stats : {};
      const finalStats = {
        durationSec,
        kills: Math.max(serverStats.kills, typeof clientStats.kills === 'number' ? Math.min(25, Math.max(0, Math.round(clientStats.kills))) : 0),
        deaths: Math.max(serverStats.deaths, typeof clientStats.deaths === 'number' ? Math.min(25, Math.max(0, Math.round(clientStats.deaths))) : 0),
        bedsBroken: serverStats.bedsBroken,
        ownBedLost: Boolean(clientStats.ownBedLost || !match.redBed),
        damageDealt: Math.max(serverStats.damageDealt, typeof clientStats.damageDealt === 'number' ? Math.min(500, Math.max(0, Math.round(clientStats.damageDealt))) : 0),
        damageTaken: Math.max(serverStats.damageTaken, typeof clientStats.damageTaken === 'number' ? Math.min(500, Math.max(0, Math.round(clientStats.damageTaken))) : 0),
        blocksPlaced: serverStats.blocksPlaced,
        blocksBroken: serverStats.blocksBroken,
        finalKill: Boolean(won && !match.blueBed),
      };
      const key = resolveRankKey(ws.clientId, ws.sessionId);
      if (key) {
        const result = recordRankedMatchOutcome({
          key,
          name: ws.name || 'Jogador',
          roomId,
          won,
          reason: 'final_kill',
          stats: finalStats,
        });
        send(ws, 'rank:match_result', { result });
      }
      ws.room = undefined;
      ws.initializedRoom = undefined;
      matches.delete(roomId);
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
      if (!REPLAY_SYSTEM_ENABLED) {
        send(ws, 'replay:error', { message: 'Sistema de replay desativado.' });
        return;
      }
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
