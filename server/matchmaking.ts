import { WebSocket } from 'ws';
import type { ServerPlayerData } from './anticheat/types';
import { initMatchRecording, finalizeMatchReplay } from './replayRecorder';

export interface ClientSocket extends WebSocket {
  id?: string;
  sessionId?: string;
  clientId?: string;
  room?: string;
  name?: string;
  team?: 'red' | 'blue';
  initializedRoom?: string;
  lastSeen?: number;
  msgWindowStart?: number;
  msgCount?: number;
  queueJoinedAt?: number;
  botWaitMs?: number;
  botStartingEndsAt?: number;
  pendingStartId?: string;
  lastGamePacketAt?: number;
}

export interface DisconnectedSession {
  team: 'red' | 'blue';
  wsId?: string;
  disconnectedAt: number;
  playerData?: ServerPlayerData;
}

export interface MatchRoom {
  players: ClientSocket[];
  blocks: { x: number; y: number; z: number; type: number }[];
  redBed: boolean;
  blueBed: boolean;
  isPractice?: boolean;
  ended?: boolean;
  winnerTeam?: 'red' | 'blue';
  disconnectedSessions?: Map<string, DisconnectedSession>;
}

export interface EndedRoomInfo {
  winnerTeam?: 'red' | 'blue';
  reason: string;
  expiresAt: number;
}

export interface PendingStart {
  id: string;
  p1: ClientSocket;
  p2: ClientSocket;
  endsAt: number;
}

export const BOT_WAIT_TIMEOUT_MS = 22000;
export const BOT_WAIT_MIN_MS = 20000;
export const BOT_WAIT_MAX_MS = 26000;
export const MATCH_START_DELAY_MS = 1200;
export const RECONNECT_GRACE_MS = 8000;
export const MATCH_TIMEOUT_MS = 25000;
export const CLIENT_FREEZE_TIMEOUT_MS = 16000;

export function getRandomBotWaitMs(): number {
  return BOT_WAIT_MIN_MS + Math.floor(Math.random() * (BOT_WAIT_MAX_MS - BOT_WAIT_MIN_MS));
}

export const queue: ClientSocket[] = [];
export const matches = new Map<string, MatchRoom>();
export const pendingStarts = new Map<string, PendingStart>();
export const endedRooms = new Map<string, EndedRoomInfo>();

export function markRoomEnded(roomId: string, winnerTeam?: 'red' | 'blue', reason = 'opponent_left') {
  endedRooms.set(roomId, {
    winnerTeam,
    reason,
    expiresAt: Date.now() + 60000,
  });
}

export function endMatchRoom(roomId: string, winnerTeam?: 'red' | 'blue', reason = 'final_kill') {
  const match = matches.get(roomId);
  if (match) {
    finalizeMatchReplay(roomId, match.players, winnerTeam, reason, Boolean(match.isPractice));
    match.ended = true;
    match.winnerTeam = winnerTeam;
    for (const client of match.players) {
      send(client, 'match:ended', { winnerTeam, reason });
      client.room = undefined;
      client.initializedRoom = undefined;
    }
    matches.delete(roomId);
  }
  markRoomEnded(roomId, winnerTeam, reason);
}

export function send(ws: WebSocket, type: string, data: Record<string, unknown> = {}) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, ...data }));
  }
}

export function broadcastMatch(roomId: string, type: string, data: Record<string, unknown> = {}, exclude?: WebSocket) {
  const match = matches.get(roomId);
  if (!match) return;
  for (const client of match.players) {
    if (client !== exclude && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ type, ...data }));
    }
  }
}

export function removeFromQueueAndPending(ws: ClientSocket) {
  const idx = queue.indexOf(ws);
  if (idx !== -1) queue.splice(idx, 1);
  ws.queueJoinedAt = undefined;
  ws.botStartingEndsAt = undefined;

  if (ws.pendingStartId) {
    const pending = pendingStarts.get(ws.pendingStartId);
    ws.pendingStartId = undefined;
    if (pending) {
      pendingStarts.delete(pending.id);
      const other = pending.p1 === ws ? pending.p2 : pending.p1;
      other.pendingStartId = undefined;
      if (other.readyState === WebSocket.OPEN) {
        other.queueJoinedAt = Date.now();
        other.botWaitMs = getRandomBotWaitMs();
        other.botStartingEndsAt = undefined;
        if (!queue.includes(other)) queue.unshift(other);
        send(other, 'queue:status', {
          inQueue: true,
          phase: 'waiting',
          waitRemainingMs: other.botWaitMs,
          totalWaitMs: other.botWaitMs,
          opponentFound: false,
          position: queue.indexOf(other) + 1,
        });
      }
    }
  }
}

export function checkMatchTimeouts() {
  const now = Date.now();

  for (const [endedId, info] of Array.from(endedRooms.entries())) {
    if (now > info.expiresAt) endedRooms.delete(endedId);
  }

  for (const [roomId, match] of Array.from(matches.entries())) {
    // 1. Check expired reconnect grace windows
    if (match.disconnectedSessions && match.disconnectedSessions.size > 0) {
      for (const [sessId, disc] of Array.from(match.disconnectedSessions.entries())) {
        if (now - disc.disconnectedAt > RECONNECT_GRACE_MS) {
          match.disconnectedSessions.delete(sessId);
          const survivor = match.players.find(p => p.readyState === WebSocket.OPEN && p.team !== disc.team);
          if (survivor) {
            send(survivor, 'opponent:left', { team: disc.team, reason: 'disconnect' });
            survivor.room = undefined;
            survivor.initializedRoom = undefined;
          }
          finalizeMatchReplay(roomId, match.players, survivor?.team, 'disconnect', Boolean(match.isPractice));
          markRoomEnded(roomId, survivor?.team, 'disconnect');
          matches.delete(roomId);
          break;
        }
      }
      if (!matches.has(roomId)) continue;
    }

    if (match.players.length === 2) {
      const p1 = match.players[0];
      const p2 = match.players[1];

      const p1Disconnected = p1.readyState !== WebSocket.OPEN;
      const p2Disconnected = p2.readyState !== WebSocket.OPEN;
      const p1Frozen = !p1Disconnected && Boolean(p1.lastGamePacketAt && (now - p1.lastGamePacketAt > CLIENT_FREEZE_TIMEOUT_MS));
      const p2Frozen = !p2Disconnected && Boolean(p2.lastGamePacketAt && (now - p2.lastGamePacketAt > CLIENT_FREEZE_TIMEOUT_MS));
      const p1TimedOut = p1Frozen || (!p1Disconnected && Boolean(p1.lastSeen && (now - p1.lastSeen > MATCH_TIMEOUT_MS)));
      const p2TimedOut = p2Frozen || (!p2Disconnected && Boolean(p2.lastSeen && (now - p2.lastSeen > MATCH_TIMEOUT_MS)));

      if ((p1TimedOut && !p2TimedOut && !p2Disconnected) || (p1Disconnected && !match.disconnectedSessions?.size && !p2Disconnected)) {
        if (p2.readyState === WebSocket.OPEN) {
          send(p2, 'opponent:left', { team: p1.team, reason: 'timeout' });
          p2.room = undefined;
          p2.initializedRoom = undefined;
        }
        if (p1.readyState === WebSocket.OPEN) {
          send(p1, 'match:aborted', { reason: 'timeout', winnerTeam: p2.team });
          p1.room = undefined;
          p1.initializedRoom = undefined;
        }
        finalizeMatchReplay(roomId, match.players, p2.team, 'timeout', Boolean(match.isPractice));
        markRoomEnded(roomId, p2.team, 'timeout');
        matches.delete(roomId);
      } else if ((p2TimedOut && !p1TimedOut && !p1Disconnected) || (p2Disconnected && !match.disconnectedSessions?.size && !p1Disconnected)) {
        if (p1.readyState === WebSocket.OPEN) {
          send(p1, 'opponent:left', { team: p2.team, reason: 'timeout' });
          p1.room = undefined;
          p1.initializedRoom = undefined;
        }
        if (p2.readyState === WebSocket.OPEN) {
          send(p2, 'match:aborted', { reason: 'timeout', winnerTeam: p1.team });
          p2.room = undefined;
          p2.initializedRoom = undefined;
        }
        finalizeMatchReplay(roomId, match.players, p1.team, 'timeout', Boolean(match.isPractice));
        markRoomEnded(roomId, p1.team, 'timeout');
        matches.delete(roomId);
      } else if ((p1TimedOut || p1Disconnected) && (p2TimedOut || p2Disconnected)) {
        if (!match.disconnectedSessions?.size) {
          if (p1.readyState === WebSocket.OPEN) send(p1, 'match:aborted', { reason: 'timeout' });
          if (p2.readyState === WebSocket.OPEN) send(p2, 'match:aborted', { reason: 'timeout' });
          p1.room = undefined; p1.initializedRoom = undefined;
          p2.room = undefined; p2.initializedRoom = undefined;
          finalizeMatchReplay(roomId, match.players, undefined, 'timeout', Boolean(match.isPractice));
          markRoomEnded(roomId, undefined, 'timeout');
          matches.delete(roomId);
        }
      }
    }
  }
}

export function tryMatchmaking() {
  const now = Date.now();

  // Prune disconnected clients from queue
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].readyState !== WebSocket.OPEN) {
      queue.splice(i, 1);
    }
  }

  // Pair available players into a 1.5s server-side start countdown
  while (queue.length >= 2) {
    const p1 = queue.shift()!;
    const p2 = queue.shift()!;
    p1.queueJoinedAt = undefined;
    p1.botStartingEndsAt = undefined;
    p2.queueJoinedAt = undefined;
    p2.botStartingEndsAt = undefined;

    const pendingId = `pend_${now}_${Math.random().toString(36).slice(2, 7)}`;
    p1.pendingStartId = pendingId;
    p2.pendingStartId = pendingId;

    pendingStarts.set(pendingId, {
      id: pendingId,
      p1,
      p2,
      endsAt: now + MATCH_START_DELAY_MS,
    });

    send(p1, 'queue:status', {
      inQueue: true,
      phase: 'starting',
      waitRemainingMs: MATCH_START_DELAY_MS,
      totalWaitMs: MATCH_START_DELAY_MS,
      opponentFound: true,
      opponentName: p2.name || 'Jogador 2',
    });
    send(p2, 'queue:status', {
      inQueue: true,
      phase: 'starting',
      waitRemainingMs: MATCH_START_DELAY_MS,
      totalWaitMs: MATCH_START_DELAY_MS,
      opponentFound: true,
      opponentName: p1.name || 'Jogador 1',
    });
  }
}

export function tickMatchmaking() {
  const now = Date.now();
  tryMatchmaking();

  // 1. Update active PvP 1.5s start countdowns
  for (const [pendingId, pending] of Array.from(pendingStarts.entries())) {
    const { p1, p2, endsAt } = pending;
    const p1Ok = p1.readyState === WebSocket.OPEN;
    const p2Ok = p2.readyState === WebSocket.OPEN;

    if (!p1Ok || !p2Ok) {
      pendingStarts.delete(pendingId);
      p1.pendingStartId = undefined;
      p2.pendingStartId = undefined;
      if (p1Ok) {
        p1.queueJoinedAt = now;
        p1.botWaitMs = getRandomBotWaitMs();
        queue.unshift(p1);
      }
      if (p2Ok) {
        p2.queueJoinedAt = now;
        p2.botWaitMs = getRandomBotWaitMs();
        queue.unshift(p2);
      }
      continue;
    }

    const remaining = Math.max(0, endsAt - now);
    if (remaining <= 0) {
      pendingStarts.delete(pendingId);
      p1.pendingStartId = undefined;
      p2.pendingStartId = undefined;

      const roomId = `room_${now}_${Math.random().toString(36).slice(2, 7)}`;
      p1.room = roomId;
      p1.team = 'red';
      p2.room = roomId;
      p2.team = 'blue';

      matches.set(roomId, {
        players: [p1, p2],
        blocks: [],
        redBed: true,
        blueBed: true,
      });

      initMatchRecording(roomId, {
        red: { id: p1.id, sessionId: p1.sessionId, clientId: p1.clientId, name: p1.name || 'Jogador 1' },
        blue: { id: p2.id, sessionId: p2.sessionId, clientId: p2.clientId, name: p2.name || 'Jogador 2' },
      }, false);

      send(p1, 'match:found', { roomId, team: 'red', opponentName: p2.name || 'Jogador 2' });
      send(p2, 'match:found', { roomId, team: 'blue', opponentName: p1.name || 'Jogador 1' });
    } else {
      send(p1, 'queue:status', {
        inQueue: true,
        phase: 'starting',
        waitRemainingMs: remaining,
        totalWaitMs: MATCH_START_DELAY_MS,
        opponentFound: true,
        opponentName: p2.name || 'Jogador 2',
      });
      send(p2, 'queue:status', {
        inQueue: true,
        phase: 'starting',
        waitRemainingMs: remaining,
        totalWaitMs: MATCH_START_DELAY_MS,
        opponentFound: true,
        opponentName: p1.name || 'Jogador 1',
      });
    }
  }

  // 2. Update waiting solo players (wait up to BOT_WAIT_TIMEOUT_MS, then 1.5s start vs Bot)
  for (let i = queue.length - 1; i >= 0; i--) {
    const ws = queue[i];
    if (ws.readyState !== WebSocket.OPEN) {
      queue.splice(i, 1);
      continue;
    }

    if (ws.botStartingEndsAt) {
      const remaining = Math.max(0, ws.botStartingEndsAt - now);
      if (remaining <= 0) {
        queue.splice(i, 1);
        ws.queueJoinedAt = undefined;
        ws.botStartingEndsAt = undefined;
        const roomId = `practice_${now}_${Math.random().toString(36).slice(2, 6)}`;
        send(ws, 'match:found', { roomId, team: 'red', opponentName: 'Alex (Bot)' });
      } else {
        send(ws, 'queue:status', {
          inQueue: true,
          phase: 'starting',
          waitRemainingMs: remaining,
          totalWaitMs: MATCH_START_DELAY_MS,
          opponentFound: false,
          opponentName: 'Alex (Bot)',
        });
      }
    } else {
      const joinedAt = ws.queueJoinedAt || now;
      ws.queueJoinedAt = joinedAt;
      if (!ws.botWaitMs) ws.botWaitMs = getRandomBotWaitMs();
      const totalWait = ws.botWaitMs;
      const elapsed = now - joinedAt;
      const waitRemaining = Math.max(0, totalWait - elapsed);

      if (waitRemaining <= 0) {
        ws.botStartingEndsAt = now + MATCH_START_DELAY_MS;
        send(ws, 'queue:status', {
          inQueue: true,
          phase: 'starting',
          waitRemainingMs: MATCH_START_DELAY_MS,
          totalWaitMs: MATCH_START_DELAY_MS,
          opponentFound: false,
          opponentName: 'Alex (Bot)',
        });
      } else {
        send(ws, 'queue:status', {
          inQueue: true,
          phase: 'waiting',
          waitRemainingMs: waitRemaining,
          totalWaitMs: totalWait,
          opponentFound: false,
          position: i + 1,
        });
      }
    }
  }
}
