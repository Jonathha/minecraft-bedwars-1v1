import fs from 'fs';
import path from 'path';
import {
  getRankProgress,
  LeaderboardEntry,
  MatchPerformanceStats,
  MatchRankResult,
  PlayerRankProfile,
} from '../src/types/ranking';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const RANKS_FILE = path.join(DATA_DIR, 'ranks.json');

let ranksCache: Record<string, PlayerRankProfile> | null = null;

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {}
}

function loadRanks(): Record<string, PlayerRankProfile> {
  if (ranksCache) return ranksCache;
  ensureDataDir();
  try {
    if (fs.existsSync(RANKS_FILE)) {
      const raw = fs.readFileSync(RANKS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        ranksCache = parsed as Record<string, PlayerRankProfile>;
        return ranksCache;
      }
    }
  } catch {}
  ranksCache = {};
  return ranksCache;
}

function persistRanks() {
  if (!ranksCache) return;
  ensureDataDir();
  try {
    fs.writeFileSync(RANKS_FILE, JSON.stringify(ranksCache, null, 2), 'utf8');
  } catch {}
}

function sanitizeName(name?: string): string {
  const clean = typeof name === 'string' ? name.trim().slice(0, 24) : '';
  return clean || 'Jogador';
}

export function resolveRankKey(clientId?: string, sessionId?: string): string | null {
  if (typeof clientId === 'string' && clientId.trim().length > 0) {
    return clientId.trim().slice(0, 64);
  }
  if (typeof sessionId === 'string' && sessionId.trim().length > 0) {
    return sessionId.trim().slice(0, 64);
  }
  return null;
}

export function getOrCreatePlayerRank(key: string, name?: string): PlayerRankProfile {
  const db = loadRanks();
  const existing = db[key];
  const resolvedName = sanitizeName(name);
  if (existing) {
    if (name && name.trim() && existing.name !== resolvedName) {
      existing.name = resolvedName;
      persistRanks();
    }
    return { ...existing };
  }
  const created: PlayerRankProfile = {
    clientId: key,
    name: resolvedName,
    totalStars: 0,
    wins: 0,
    losses: 0,
    bedsBroken: 0,
    kills: 0,
    deaths: 0,
    currentStreak: 0,
    bestStreak: 0,
    updatedAt: Date.now(),
  };
  db[key] = created;
  persistRanks();
  return { ...created };
}

export function syncPlayerRankIdentity(key: string | null, name?: string): PlayerRankProfile | null {
  if (!key) return null;
  return getOrCreatePlayerRank(key, name);
}

export function recordRankedMatchOutcome(params: {
  key: string;
  name?: string;
  roomId: string;
  won: boolean;
  reason?: string;
  stats: MatchPerformanceStats;
}): MatchRankResult {
  const { key, name, roomId, won, reason, stats } = params;
  const db = loadRanks();
  const profile = db[key] || {
    clientId: key,
    name: sanitizeName(name),
    totalStars: 0,
    wins: 0,
    losses: 0,
    bedsBroken: 0,
    kills: 0,
    deaths: 0,
    currentStreak: 0,
    bestStreak: 0,
    updatedAt: Date.now(),
  };

  if (name && name.trim()) {
    profile.name = sanitizeName(name);
  }

  const oldStars = Math.max(0, profile.totalStars || 0);
  const oldTierId = getRankProgress(oldStars).tier.id;

  const newStars = won ? oldStars + 1 : Math.max(0, oldStars - 1);
  const deltaStars = newStars - oldStars;
  const newTierId = getRankProgress(newStars).tier.id;

  profile.totalStars = newStars;
  if (won) {
    profile.wins += 1;
    profile.currentStreak += 1;
    profile.bestStreak = Math.max(profile.bestStreak, profile.currentStreak);
  } else {
    profile.losses += 1;
    profile.currentStreak = 0;
  }
  profile.bedsBroken += Math.max(0, stats.bedsBroken || 0);
  profile.kills += Math.max(0, stats.kills || 0);
  profile.deaths += Math.max(0, stats.deaths || 0);
  profile.updatedAt = Date.now();

  db[key] = profile;
  persistRanks();

  return {
    roomId,
    isRanked: true,
    won,
    reason,
    oldStars,
    newStars,
    deltaStars,
    oldTierId,
    newTierId,
    promoted: newTierId > oldTierId,
    demoted: newTierId < oldTierId,
    profile: { ...profile },
    stats,
  };
}

function compareProfiles(a: PlayerRankProfile, b: PlayerRankProfile): number {
  if (b.totalStars !== a.totalStars) return b.totalStars - a.totalStars;
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (b.bedsBroken !== a.bedsBroken) return b.bedsBroken - a.bedsBroken;
  if (b.kills !== a.kills) return b.kills - a.kills;
  return a.updatedAt - b.updatedAt;
}

export function getLeaderboardSnapshot(params?: {
  limit?: number;
  selfKey?: string | null;
  selfName?: string;
}): {
  entries: LeaderboardEntry[];
  totalPlayers: number;
  selfProfile: PlayerRankProfile | null;
  selfPosition: number | null;
} {
  const limit = Math.max(1, Math.min(100, params?.limit ?? 50));
  const db = loadRanks();
  if (params?.selfKey) {
    getOrCreatePlayerRank(params.selfKey, params.selfName);
  }

  const allProfiles = Object.values(db).sort(compareProfiles);
  const entries: LeaderboardEntry[] = allProfiles.slice(0, limit).map((p, idx) => {
    const progress = getRankProgress(p.totalStars);
    return {
      ...p,
      position: idx + 1,
      tierId: progress.tier.id,
      tierName: progress.tier.name,
    };
  });

  let selfProfile: PlayerRankProfile | null = null;
  let selfPosition: number | null = null;
  if (params?.selfKey) {
    const idx = allProfiles.findIndex((p) => p.clientId === params.selfKey);
    if (idx !== -1) {
      selfProfile = { ...allProfiles[idx] };
      selfPosition = idx + 1;
    }
  }

  return {
    entries,
    totalPlayers: allProfiles.length,
    selfProfile,
    selfPosition,
  };
}
