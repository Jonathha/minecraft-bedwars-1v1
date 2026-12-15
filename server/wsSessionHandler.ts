import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import {
  ClientSocket,
  queue,
  matches,
  endedRooms,
  markRoomEnded,
  send,
  broadcastMatch,
  tryMatchmaking,
  removeFromQueueAndPending,
  getRandomBotWaitMs,
  captureMatchPlayerMeta,
  createTeamStats,
  settleRankedMatchResults,
} from './matchmaking';
import { PredictionAntiCheat } from './anticheat/predictionAntiCheat';
import { recordEndedMatchForReport, sendMailboxToSocket } from './reportAnalyzer';
import { formatRemainingDuration, getBanBySession, getWatchlistEntry } from './reportStore';
import { finalizeMatchReplay, updateRecordingPlayer } from './replayRecorder';
import {
  getLeaderboardSnapshot,
  getOrCreatePlayerRank,
  resolveRankKey,
  syncPlayerRankIdentity,
} from './rankStore';
import type { MapId, QueueMode } from '../src/types/game';
import { getMapSpec, hasBedsOnMap, normalizeMapId } from '../src/shared/arenaMaps';
import { registerRoomBedState, registerRoomBlocksMapId } from './anticheat/serverWorldBlocks';

function buildPenaltyMessage(ban: { reason: string; type?: 'ban' | 'blacklist'; expiresAt?: number }): string {
  if (ban.type === 'blacklist' && ban.expiresAt) {
    const remaining = formatRemainingDuration(ban.expiresAt - Date.now());
    return `Você está na Blacklist por comportamento suspeito. Tempo restante: ${remaining}.`;
  }
  return ban.reason;
}

export function sendRankingToSocket(ws: ClientSocket) {
  const key = resolveRankKey(ws.clientId, ws.sessionId);
  const snap = getLeaderboardSnapshot({ limit: 50, selfKey: key, selfName: ws.name });
  if (snap.selfProfile) {
    send(ws, 'rank:profile', { profile: snap.selfProfile, position: snap.selfPosition });
  }
  send(ws, 'rank:leaderboard', {
    entries: snap.entries,
    totalPlayers: snap.totalPlayers,
    selfPosition: snap.selfPosition,
    selfProfile: snap.selfProfile,
  });
}

export function isRoomLocked(ws: ClientSocket): boolean {
  if (!ws.room) return false;
  const ended = endedRooms.get(ws.room);
  if (ended) {
    const isMatchEnd = ended.reason === 'final_kill' || ended.reason === 'opponent_banned' || ended.reason === 'opponent_kicked';
    send(ws, isMatchEnd ? 'match:ended' : 'match:aborted', { reason: ended.reason, winnerTeam: ended.winnerTeam });
    ws.room = undefined;
    ws.initializedRoom = undefined;
    return true;
  }
  const room = matches.get(ws.room);
  if (room?.ended) {
    send(ws, 'match:ended', { winnerTeam: room.winnerTeam, reason: 'final_kill' });
    ws.room = undefined;
    ws.initializedRoom = undefined;
    return true;
  }
  return false;
}

export function handleSessionInit(ws: ClientSocket, msg: any) {
  if (typeof msg.sessionId === 'string' && msg.sessionId.length > 0) {
    ws.sessionId = msg.sessionId.slice(0, 64);
  }
  if (typeof msg.clientId === 'string' && msg.clientId.length > 0) {
    ws.clientId = msg.clientId.slice(0, 64);
  }
  if (typeof msg.name === 'string' && msg.name.trim()) {
    ws.name = String(msg.name).slice(0, 24);
  }
  const rankKey = resolveRankKey(ws.clientId, ws.sessionId);
  if (rankKey) {
    syncPlayerRankIdentity(rankKey, ws.name);
  }
  sendMailboxToSocket(ws);
  sendRankingToSocket(ws);
}

export function handleQueueJoin(ws: ClientSocket, msg: any) {
  ws.name = String(msg.name || 'Jogador').slice(0, 24);
  if (typeof msg.sessionId === 'string' && msg.sessionId.length > 0) {
    ws.sessionId = msg.sessionId.slice(0, 64);
  }
  if (typeof msg.clientId === 'string' && msg.clientId.length > 0) {
    ws.clientId = msg.clientId.slice(0, 64);
  }
  const rankKey = resolveRankKey(ws.clientId, ws.sessionId);
  if (rankKey) {
    getOrCreatePlayerRank(rankKey, ws.name);
  }
  const ban = getBanBySession(ws.sessionId, ws.clientId);
  if (ban) {
    send(ws, 'anticheat:ban', { reason: buildPenaltyMessage(ban), vl: 15 });
    ws.close(4002, 'Banned by Anti-Cheat');
    return;
  }
  ws.room = undefined;
  ws.initializedRoom = undefined;
  ws.team = undefined;
  ws.queueMode = msg.mode === 'flat' ? 'flat' : 'classic';
  removeFromQueueAndPending(ws);
  ws.queueJoinedAt = Date.now();
  ws.botWaitMs = getRandomBotWaitMs();
  ws.botStartingEndsAt = undefined;
  queue.push(ws);
  send(ws, 'queue:status', {
    inQueue: true,
    phase: 'waiting',
    waitRemainingMs: ws.botWaitMs,
    totalWaitMs: ws.botWaitMs,
    opponentFound: false,
    position: queue.length,
  });
  tryMatchmaking();
}

export function handleQueueLeave(ws: ClientSocket) {
  removeFromQueueAndPending(ws);
  send(ws, 'queue:status', { inQueue: false });
}

export function handleMatchRejoin(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
  const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId.slice(0, 64) : '';
  if (!roomId || !sessionId) return;

  const ended = endedRooms.get(roomId);
  if (ended) {
    const isMatchEnd = ended.reason === 'final_kill' || ended.reason === 'opponent_banned' || ended.reason === 'opponent_kicked';
    send(ws, isMatchEnd ? 'match:ended' : 'match:aborted', { reason: ended.reason, winnerTeam: ended.winnerTeam });
    return;
  }

  const ban = getBanBySession(sessionId, typeof msg.clientId === 'string' ? msg.clientId.slice(0, 64) : ws.clientId);
  if (ban) {
    send(ws, 'anticheat:ban', { reason: buildPenaltyMessage(ban), vl: 15 });
    ws.close(4002, 'Banned by Anti-Cheat');
    return;
  }

  const existingMatch = matches.get(roomId);
  const disc = existingMatch?.disconnectedSessions?.get(sessionId);
  if (existingMatch && disc && ws.id) {
    existingMatch.disconnectedSessions!.delete(sessionId);
    ws.room = roomId;
    ws.initializedRoom = roomId;
    ws.team = disc.team;
    ws.sessionId = sessionId;
    captureMatchPlayerMeta(existingMatch, ws);

    const oldIdx = existingMatch.players.findIndex(p => p.sessionId === sessionId || p.team === disc.team);
    if (oldIdx !== -1) existingMatch.players[oldIdx] = ws;
    else existingMatch.players.push(ws);

    if (disc.playerData) {
      disc.playerData.lastPosTime = Date.now();
      antiCheat.restorePlayerData(ws.id, disc.playerData);
      PredictionAntiCheat.handleSetbackAck(
        ws.id,
        disc.playerData.lastPos,
        disc.playerData.airSim?.simVelY ?? 0
      );
      if (disc.playerData.awaitingRespawn && ws.team) {
        send(ws, 'player:died', { id: ws.id, team: ws.team });
      } else if (disc.playerData.airStallSimulated) {
        send(ws, 'player:teleport', { pos: disc.playerData.lastPos });
      }
    }
    send(ws, 'match:rejoined', { roomId, team: ws.team, mapId: existingMatch.mapId || 'classic', mode: existingMatch.mode || 'classic' });
  } else {
    send(ws, 'match:aborted', { reason: 'session_expired' });
  }
}

export function handleMatchStart(ws: ClientSocket, msg: any, antiCheat: ServerAntiCheatEngine) {
  if (typeof msg.sessionId === 'string' && msg.sessionId.length > 0) {
    ws.sessionId = msg.sessionId.slice(0, 64);
  }
  if (typeof msg.clientId === 'string' && msg.clientId.length > 0) {
    ws.clientId = msg.clientId.slice(0, 64);
  }
  const ban = getBanBySession(ws.sessionId, ws.clientId);
  if (ban) {
    send(ws, 'anticheat:ban', { reason: buildPenaltyMessage(ban), vl: 15 });
    ws.close(4002, 'Banned by Anti-Cheat');
    return;
  }
  const isSingleArenaId = typeof msg.roomId === 'string' && (msg.roomId.startsWith('practice_') || msg.roomId.startsWith('test_arena_'));
  const roomId = ws.room || (isSingleArenaId ? msg.roomId : `room_${ws.id}`);
  ws.room = roomId;
  ws.initializedRoom = roomId;
  ws.lastGamePacketAt = Date.now();
  const isPracticeMatch = !ws.team && isSingleArenaId;
  const existingMatch = matches.get(roomId);
  const resolvedMapId: MapId = existingMatch?.mapId || normalizeMapId(msg.mapId || (msg.mode === 'flat' ? 'flat_stone' : 'classic'));
  const resolvedMode: QueueMode = existingMatch?.mode || (msg.mode === 'flat' || resolvedMapId === 'flat_stone' ? 'flat' : 'classic');
  const mapSpec = getMapSpec(resolvedMapId);
  const defaultSpawn = ws.team === 'blue' ? mapSpec.blueSpawn : mapSpec.redSpawn;
  const spawnPos = (!ws.team && msg.spawnPos && typeof msg.spawnPos.x === 'number' && typeof msg.spawnPos.y === 'number' && typeof msg.spawnPos.z === 'number')
    ? msg.spawnPos
    : defaultSpawn;
  if (!ws.team && spawnPos) ws.team = spawnPos.z < 0 ? 'blue' : 'red';
  if (ws.id) {
    antiCheat.resetPlayerMatchState(ws.id, spawnPos, resolvedMapId);
    PredictionAntiCheat.handleRespawn(ws.id, spawnPos);
    const startData = antiCheat.getPlayerData(ws.id);
    if (startData) {
      startData.awaitingRespawn = false;
      startData.deathTime = undefined;
      startData.spawnAnchor = { ...spawnPos };
      startData.spawnProtectionUntil = 0;
      const watchEntry = getWatchlistEntry(ws.sessionId, ws.clientId);
      startData.persistentWatchlist = watchEntry
        ? {
            strikes: watchEntry.strikes,
            suspicionScore: watchEntry.suspicionScore,
            lastReportId: watchEntry.lastReportId,
            reason: watchEntry.lastReasons[watchEntry.lastReasons.length - 1],
          }
        : undefined;
    }
  }

  const mapHasBeds = hasBedsOnMap(resolvedMapId);
  if (!existingMatch) {
    const roomBlocks: { x: number; y: number; z: number; type: number }[] = [];
    registerRoomBlocksMapId(roomBlocks, resolvedMapId);
    registerRoomBedState(roomBlocks, mapHasBeds, mapHasBeds);
    const newMatch = {
      players: [ws],
      blocks: roomBlocks,
      redBed: mapHasBeds,
      blueBed: mapHasBeds,
      mapId: resolvedMapId,
      mode: resolvedMode,
      isPractice: isPracticeMatch,
      startedAt: Date.now(),
      stats: { red: createTeamStats(), blue: createTeamStats() },
    };
    captureMatchPlayerMeta(newMatch, ws);
    matches.set(roomId, newMatch);
  } else {
    existingMatch.mapId = resolvedMapId;
    existingMatch.mode = resolvedMode;
    registerRoomBlocksMapId(existingMatch.blocks, resolvedMapId);
    if (!existingMatch.players.includes(ws)) {
      existingMatch.players.push(ws);
    }
    captureMatchPlayerMeta(existingMatch, ws);
    if (ws.team === 'red' || ws.team === 'blue') {
      updateRecordingPlayer(roomId, ws.team, {
        id: ws.id,
        sessionId: ws.sessionId,
        clientId: ws.clientId,
        name: ws.name || (ws.team === 'red' ? 'Vermelho' : 'Azul'),
      });
    }
    if (existingMatch.players.length === 1 && !existingMatch.isRankedBot) {
      existingMatch.isPractice = isPracticeMatch;
      existingMatch.blocks = [];
      registerRoomBlocksMapId(existingMatch.blocks, resolvedMapId);
      registerRoomBedState(existingMatch.blocks, mapHasBeds, mapHasBeds);
      existingMatch.redBed = mapHasBeds;
      existingMatch.blueBed = mapHasBeds;
      existingMatch.startedAt = Date.now();
      existingMatch.stats = { red: createTeamStats(), blue: createTeamStats() };
    }
  }
}

export function handleMatchLeave(ws: ClientSocket, antiCheat: ServerAntiCheatEngine) {
  if (ws.room) {
    const oppTeam = ws.team === 'red' ? 'blue' : 'red';
    const leavingMatch = matches.get(ws.room);
    if (leavingMatch) {
      if (!leavingMatch.isPractice && !leavingMatch.ended) {
        settleRankedMatchResults(ws.room, leavingMatch, oppTeam, 'opponent_left');
      }
      recordEndedMatchForReport(ws.room, leavingMatch.players, Boolean(leavingMatch.isPractice));
      finalizeMatchReplay(ws.room, leavingMatch.players, oppTeam, 'opponent_left', Boolean(leavingMatch.isPractice));
    }
    broadcastMatch(ws.room, 'opponent:left', { team: ws.team }, ws);
    markRoomEnded(ws.room, oppTeam, 'opponent_left');
    matches.delete(ws.room);
    ws.room = undefined;
    ws.initializedRoom = undefined;
  }
  removeFromQueueAndPending(ws);
  const lobbySpawn = { x: 0, y: 1, z: 8 };
  if (ws.id) {
    const pData = antiCheat.getPlayerData(ws.id);
    if (pData) { pData.awaitingRespawn = false; pData.deathTime = undefined; pData.spawnProtectionUntil = 0; }
    antiCheat.resetPlayerRespawnState(ws.id, lobbySpawn);
    PredictionAntiCheat.handleRespawn(ws.id, lobbySpawn);
  }
}

export function handleWsClose(ws: ClientSocket, antiCheat: ServerAntiCheatEngine) {
  const playerDataSnapshot = ws.id ? antiCheat.getPlayerData(ws.id) : undefined;
  removeFromQueueAndPending(ws);
  if (ws.room) {
    if (!endedRooms.has(ws.room)) {
      const match = matches.get(ws.room);
      if (match && !match.ended) {
        if (!match.ended && ws.sessionId && ws.team) {
          if (!match.disconnectedSessions) match.disconnectedSessions = new Map();
          if (playerDataSnapshot) {
            playerDataSnapshot.lastGravityTickTime = Date.now();
          }
          match.disconnectedSessions.set(ws.sessionId, {
            team: ws.team,
            wsId: ws.id,
            disconnectedAt: Date.now(),
            playerData: playerDataSnapshot,
          });
          if (ws.id) {
            antiCheat.unregisterPlayer(ws.id);
            PredictionAntiCheat.handleDisconnect(ws.id);
          }
          return;
        }
        const oppTeam = ws.team === 'red' ? 'blue' : 'red';
        if (!match.isPractice) {
          settleRankedMatchResults(ws.room, match, oppTeam, 'disconnect');
        }
        recordEndedMatchForReport(ws.room, match.players, Boolean(match.isPractice));
        finalizeMatchReplay(ws.room, match.players, oppTeam, 'disconnect', Boolean(match.isPractice));
        broadcastMatch(ws.room, 'opponent:left', { team: ws.team }, ws);
        markRoomEnded(ws.room, oppTeam, 'disconnect');
        matches.delete(ws.room);
      }
    }
  }
  if (ws.id) {
    antiCheat.unregisterPlayer(ws.id);
    PredictionAntiCheat.handleDisconnect(ws.id);
  }
}
