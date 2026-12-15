import type { ServerPlayerData, Vector3D } from './anticheat/types';
import { getRecentReportByReporterInRoom } from './reportStore';

export type ReplayTeam = 'red' | 'blue';

export interface ReplayHeldItem {
  id: string;
  type?: string;
  blockType?: number;
}

export type ReplayEvent =
  | {
      t: number;
      type: 'move';
      team: ReplayTeam;
      pos: Vector3D;
      yaw: number;
      pitch: number;
      sneaking?: boolean;
      heldItem?: ReplayHeldItem | null;
      armorTier?: number;
    }
  | { t: number; type: 'swing'; team: ReplayTeam }
  | {
      t: number;
      type: 'hit';
      attackerTeam: ReplayTeam;
      targetTeam: ReplayTeam;
      damage: number;
      yaw: number;
      pitch: number;
      pos?: Vector3D;
    }
  | {
      t: number;
      type: 'damage';
      targetTeam: ReplayTeam;
      damage: number;
      dir?: Vector3D;
    }
  | { t: number; type: 'death'; team: ReplayTeam }
  | { t: number; type: 'respawn'; team: ReplayTeam; pos: Vector3D }
  | { t: number; type: 'teleport'; team: ReplayTeam; pos: Vector3D }
  | { t: number; type: 'block_place'; block: { x: number; y: number; z: number; type: number } }
  | { t: number; type: 'block_break'; pos: Vector3D }
  | { t: number; type: 'bed_break'; team: ReplayTeam; by: ReplayTeam };

export interface ReplayPlayerMeta {
  id?: string;
  sessionId?: string;
  clientId?: string;
  name: string;
}

export interface ReplayPlayerMetricsSnapshot {
  vl: number;
  cumulativeSuspicion: number;
  setbackStreak: number;
  speedAbusePoints: number;
  autoClickerFlags: number;
  aimbotFlags: number;
  recentViolations: string[];
}

export interface ActiveMatchRecording {
  roomId: string;
  startedAt: number;
  isPractice: boolean;
  players: Partial<Record<ReplayTeam, ReplayPlayerMeta>>;
  events: ReplayEvent[];
  lastKillAtMs: number;
}

export interface SavedMatchReplay {
  roomId: string;
  endedAt: number;
  durationMs: number;
  winnerTeam?: ReplayTeam;
  reason: string;
  isPractice: boolean;
  finalKillAtMs: number;
  players: Partial<Record<ReplayTeam, ReplayPlayerMeta>>;
  metricsByTeam: Partial<Record<ReplayTeam, ReplayPlayerMetricsSnapshot>>;
  reportedBy: Set<string>;
  events: ReplayEvent[];
}

export interface ReplayForensicSummary {
  totalHits: number;
  rapidHitBursts: number;
  extremeAimSnaps: number;
  farReachHits: number;
}

export const REPLAY_SYSTEM_ENABLED = false;

const MAX_REPLAY_EVENTS = 24000;
const MAX_SAVED_REPLAYS = 40;
const REPLAY_TTL_MS = 15 * 60 * 1000;

const activeRecordings = new Map<string, ActiveMatchRecording>();
const savedReplays = new Map<string, SavedMatchReplay>();

let playerDataProvider: ((id: string) => ServerPlayerData | undefined) | null = null;

export function setReplayAntiCheatProvider(provider: (id: string) => ServerPlayerData | undefined): void {
  playerDataProvider = provider;
}

function capturePlayerMetrics(playerId?: string): ReplayPlayerMetricsSnapshot | undefined {
  if (!playerId || !playerDataProvider) return undefined;
  const p = playerDataProvider(playerId);
  if (!p) return undefined;
  return {
    vl: Number((p.violationLevel || 0).toFixed(2)),
    cumulativeSuspicion: Number((p.cumulativeSuspicion || 0).toFixed(2)),
    setbackStreak: p.setbackStreak || 0,
    speedAbusePoints: Number((p.speedAbusePoints || 0).toFixed(2)),
    autoClickerFlags: p.autoClickerFlags || 0,
    aimbotFlags: p.aimbotFlags || 0,
    recentViolations: (p.violations || []).slice(-8).map(v => `${v.category}:${v.rule}`),
  };
}

export function initMatchRecording(
  roomId: string,
  players: Partial<Record<ReplayTeam, ReplayPlayerMeta>>,
  isPractice = false
): void {
  if (!REPLAY_SYSTEM_ENABLED) return;
  if (!roomId) return;
  const existing = activeRecordings.get(roomId);
  if (existing) {
    if (players.red) existing.players.red = players.red;
    if (players.blue) existing.players.blue = players.blue;
    existing.isPractice = isPractice;
    return;
  }
  activeRecordings.set(roomId, {
    roomId,
    startedAt: Date.now(),
    isPractice,
    players: { ...players },
    events: [],
    lastKillAtMs: 0,
  });
}

export function updateRecordingPlayer(roomId: string, team: ReplayTeam, meta: ReplayPlayerMeta): void {
  if (!REPLAY_SYSTEM_ENABLED) return;
  const rec = activeRecordings.get(roomId);
  if (!rec) return;
  rec.players[team] = meta;
}

type DistributiveOmit<T, K extends keyof any> = T extends any ? Omit<T, K> : never;

export function recordReplayEvent(roomId: string | undefined, event: DistributiveOmit<ReplayEvent, 't'>): void {
  if (!REPLAY_SYSTEM_ENABLED) return;
  if (!roomId) return;
  const rec = activeRecordings.get(roomId);
  if (!rec) return;
  const t = Math.max(0, Date.now() - rec.startedAt);
  const fullEvent = { ...event, t } as ReplayEvent;
  rec.events.push(fullEvent);
  if (event.type === 'death' || event.type === 'hit') {
    rec.lastKillAtMs = t;
  }
  if (rec.events.length > MAX_REPLAY_EVENTS) {
    // Drop oldest movement frames while preserving structural block/bed events
    const removeIdx = rec.events.findIndex(e => e.type === 'move' || e.type === 'swing');
    if (removeIdx !== -1) rec.events.splice(removeIdx, 1);
    else rec.events.shift();
  }
}

export function finalizeMatchReplay(
  roomId: string,
  playersList: Array<{ id?: string; sessionId?: string; clientId?: string; name?: string; team?: ReplayTeam }>,
  winnerTeam?: ReplayTeam,
  reason = 'final_kill',
  isPractice = false
): void {
  if (!REPLAY_SYSTEM_ENABLED) {
    activeRecordings.delete(roomId);
    return;
  }
  if (!roomId || savedReplays.has(roomId)) {
    activeRecordings.delete(roomId);
    return;
  }
  const rec = activeRecordings.get(roomId);
  activeRecordings.delete(roomId);
  if (!rec || rec.isPractice || isPractice) return;

  const players: Partial<Record<ReplayTeam, ReplayPlayerMeta>> = { ...rec.players };
  for (const p of playersList) {
    if (p.team === 'red' || p.team === 'blue') {
      players[p.team] = {
        id: p.id || players[p.team]?.id,
        sessionId: p.sessionId || players[p.team]?.sessionId,
        clientId: p.clientId || players[p.team]?.clientId,
        name: p.name || players[p.team]?.name || (p.team === 'red' ? 'Vermelho' : 'Azul'),
      };
    }
  }

  // Only save replays for real 2-player PvP matches
  if (!players.red || !players.blue) return;

  const metricsByTeam: Partial<Record<ReplayTeam, ReplayPlayerMetricsSnapshot>> = {};
  const redMetrics = capturePlayerMetrics(players.red.id);
  const blueMetrics = capturePlayerMetrics(players.blue.id);
  if (redMetrics) metricsByTeam.red = redMetrics;
  if (blueMetrics) metricsByTeam.blue = blueMetrics;

  const durationMs = Math.max(1000, Date.now() - rec.startedAt);
  const finalKillAtMs = rec.lastKillAtMs > 0 ? rec.lastKillAtMs : durationMs;

  const reportedBy = new Set<string>();
  for (const team of ['red', 'blue'] as const) {
    const meta = players[team];
    const keys = [meta?.sessionId, meta?.id].filter((v): v is string => Boolean(v));
    for (const k of keys) {
      if (getRecentReportByReporterInRoom(roomId, k)) {
        if (meta?.sessionId) reportedBy.add(meta.sessionId);
        if (meta?.id) reportedBy.add(meta.id);
      }
    }
  }

  const saved: SavedMatchReplay = {
    roomId,
    endedAt: Date.now(),
    durationMs,
    winnerTeam,
    reason,
    isPractice: false,
    finalKillAtMs,
    players,
    metricsByTeam,
    reportedBy,
    events: rec.events,
  };

  savedReplays.set(roomId, saved);
  pruneSavedReplays();
}

function pruneSavedReplays(): void {
  const now = Date.now();
  for (const [id, r] of savedReplays.entries()) {
    if (now - r.endedAt > REPLAY_TTL_MS) {
      savedReplays.delete(id);
    }
  }
  while (savedReplays.size > MAX_SAVED_REPLAYS) {
    const oldestKey = savedReplays.keys().next().value;
    if (!oldestKey) break;
    savedReplays.delete(oldestKey);
  }
}

export function getSavedReplayRaw(roomId: string): SavedMatchReplay | undefined {
  pruneSavedReplays();
  return savedReplays.get(roomId);
}

export function getParticipantTeam(
  replay: SavedMatchReplay,
  sessionId?: string,
  wsId?: string
): ReplayTeam | null {
  for (const team of ['red', 'blue'] as const) {
    const meta = replay.players[team];
    if (!meta) continue;
    if (sessionId && meta.sessionId === sessionId) return team;
    if (wsId && meta.id === wsId) return team;
  }
  return null;
}

export function hasParticipantReported(
  replay: SavedMatchReplay,
  team: ReplayTeam,
  sessionId?: string,
  wsId?: string
): boolean {
  const meta = replay.players[team];
  const candidates = [sessionId, wsId, meta?.sessionId, meta?.id].filter((v): v is string => Boolean(v));
  return candidates.some(k => replay.reportedBy.has(k));
}

export function markParticipantReported(
  replay: SavedMatchReplay,
  team: ReplayTeam,
  sessionId?: string,
  wsId?: string
): void {
  const meta = replay.players[team];
  for (const k of [sessionId, wsId, meta?.sessionId, meta?.id]) {
    if (k) replay.reportedBy.add(k);
  }
}

export function getSavedReplayForClient(
  roomId: string,
  sessionId?: string,
  wsId?: string
): {
  roomId: string;
  durationMs: number;
  finalKillAtMs: number;
  winnerTeam?: ReplayTeam;
  reason: string;
  myTeam: ReplayTeam;
  killerTeam: ReplayTeam;
  alreadyReported: boolean;
  players: {
    red: { name: string };
    blue: { name: string };
  };
  events: ReplayEvent[];
} | null {
  if (!REPLAY_SYSTEM_ENABLED) return null;
  const replay = getSavedReplayRaw(roomId);
  if (!replay) return null;
  const myTeam = getParticipantTeam(replay, sessionId, wsId);
  if (!myTeam) return null;

  const oppTeam: ReplayTeam = myTeam === 'red' ? 'blue' : 'red';
  const killerTeam: ReplayTeam = replay.winnerTeam || oppTeam;

  return {
    roomId: replay.roomId,
    durationMs: replay.durationMs,
    finalKillAtMs: replay.finalKillAtMs,
    winnerTeam: replay.winnerTeam,
    reason: replay.reason,
    myTeam,
    killerTeam,
    alreadyReported: hasParticipantReported(replay, myTeam, sessionId, wsId),
    players: {
      red: { name: replay.players.red?.name || 'Vermelho' },
      blue: { name: replay.players.blue?.name || 'Azul' },
    },
    events: replay.events,
  };
}

function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function analyzeReplayForReport(
  replay: SavedMatchReplay,
  targetTeam: ReplayTeam
): ReplayForensicSummary {
  const oppTeam: ReplayTeam = targetTeam === 'red' ? 'blue' : 'red';
  let lastTargetYaw: number | null = null;
  let lastTargetPos: Vector3D | null = null;
  let lastOppPos: Vector3D | null = null;
  let lastHitTime = -9999;

  let totalHits = 0;
  let rapidHitBursts = 0;
  let extremeAimSnaps = 0;
  let farReachHits = 0;

  for (const ev of replay.events) {
    if (ev.type === 'move') {
      if (ev.team === targetTeam) {
        lastTargetYaw = ev.yaw;
        lastTargetPos = ev.pos;
      } else if (ev.team === oppTeam) {
        lastOppPos = ev.pos;
      }
    } else if (ev.type === 'hit' && ev.attackerTeam === targetTeam) {
      totalHits++;
      if (lastHitTime >= 0 && ev.t - lastHitTime < 220) {
        rapidHitBursts++;
      }
      lastHitTime = ev.t;

      if (lastTargetYaw !== null) {
        const yawJumpDeg = Math.abs(normalizeAngleRad(ev.yaw - lastTargetYaw)) * (180 / Math.PI);
        if (yawJumpDeg >= 55) {
          extremeAimSnaps++;
        }
      }

      if (lastTargetPos && lastOppPos) {
        const eyeY = lastTargetPos.y + 1.62;
        const cx = Math.max(lastOppPos.x - 0.42, Math.min(lastTargetPos.x, lastOppPos.x + 0.42));
        const cy = Math.max(lastOppPos.y, Math.min(eyeY, lastOppPos.y + 1.85));
        const cz = Math.max(lastOppPos.z - 0.42, Math.min(lastTargetPos.z, lastOppPos.z + 0.42));
        const dist = Math.hypot(cx - lastTargetPos.x, cy - eyeY, cz - lastTargetPos.z);
        if (dist > 4.55) {
          farReachHits++;
        }
      }
    }
  }

  return { totalHits, rapidHitBursts, extremeAimSnaps, farReachHits };
}
