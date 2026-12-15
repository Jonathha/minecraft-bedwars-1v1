import fs from 'fs';
import path from 'path';

export type ReportReason = 'HACK' | 'AUTO_CLICKER' | 'FLY_SPEED' | 'KILLAURA_REACH' | 'OTHER';

export type ReportStatus =
  | 'analyzing'
  | 'monitoring'
  | 'monitoring_saved'
  | 'blacklisted'
  | 'kicked'
  | 'banned'
  | 'completed_clean';

export type ReportActionTaken = 'none' | 'monitored' | 'blacklisted' | 'kicked' | 'banned';

export interface ReportMetricsSnapshot {
  vl: number;
  cumulativeSuspicion: number;
  setbackStreak: number;
  speedAbusePoints?: number;
  autoClickerFlags: number;
  aimbotFlags?: number;
  recentViolations: string[];
}

export interface StoredReport {
  id: string;
  timestamp: number;
  roomId: string;
  reporterId: string;
  reporterClientId?: string;
  reporterName: string;
  reporterTeam?: 'red' | 'blue';
  targetId: string;
  targetSessionId?: string;
  targetClientId?: string;
  targetName: string;
  targetTeam?: 'red' | 'blue';
  reason: ReportReason;
  details: string;
  initialMetrics: ReportMetricsSnapshot;
  peakMetrics?: ReportMetricsSnapshot;
  forensicSummary?: {
    totalHits: number;
    rapidHitBursts: number;
    extremeAimSnaps: number;
    farReachHits: number;
  };
  status: ReportStatus;
  actionTaken?: ReportActionTaken;
  actionAt?: number;
  analysisReadyAt?: number;
  completedAt?: number;
  blacklistExpiresAt?: number;
  actionSummary?: string;
  readByReporter?: boolean;
  suspicionLevel?: 'none' | 'moderate' | 'high' | 'confirmed';
}

export interface StoredBan {
  sessionId: string;
  clientId?: string;
  name: string;
  reason: string;
  bannedAt: number;
  expiresAt?: number;
  type?: 'ban' | 'blacklist';
  reportId?: string;
}

export interface StoredWatchEntry {
  key: string;
  sessionId?: string;
  clientId?: string;
  name: string;
  strikes: number;
  suspicionScore: number;
  lastReasons: string[];
  lastReportId?: string;
  updatedAt: number;
  expiresAt: number;
}

export const BLACKLIST_DURATION_MS = 6 * 24 * 60 * 60 * 1000; // 6 dias
const WATCHLIST_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 dias sem infrações

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const REPORTS_FILE = path.join(DATA_DIR, 'reports.json');
const BANS_FILE = path.join(DATA_DIR, 'bans.json');
const WATCHLIST_FILE = path.join(DATA_DIR, 'watchlist.json');

let reportsCache: StoredReport[] | null = null;
let bansCache: StoredBan[] | null = null;
let watchlistCache: StoredWatchEntry[] | null = null;

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {}
}

function loadReports(): StoredReport[] {
  if (reportsCache) return reportsCache;
  ensureDataDir();
  try {
    if (fs.existsSync(REPORTS_FILE)) {
      const raw = fs.readFileSync(REPORTS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        reportsCache = parsed;
        return reportsCache;
      }
    }
  } catch {}
  reportsCache = [];
  return reportsCache;
}

function persistReports() {
  if (!reportsCache) return;
  ensureDataDir();
  try {
    fs.writeFileSync(REPORTS_FILE, JSON.stringify(reportsCache, null, 2), 'utf8');
  } catch {}
}

function loadBans(): StoredBan[] {
  if (bansCache) return bansCache;
  ensureDataDir();
  try {
    if (fs.existsSync(BANS_FILE)) {
      const raw = fs.readFileSync(BANS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        bansCache = parsed;
        return bansCache;
      }
    }
  } catch {}
  bansCache = [];
  return bansCache;
}

function persistBans() {
  if (!bansCache) return;
  ensureDataDir();
  try {
    fs.writeFileSync(BANS_FILE, JSON.stringify(bansCache, null, 2), 'utf8');
  } catch {}
}

function loadWatchlist(): StoredWatchEntry[] {
  if (watchlistCache) return watchlistCache;
  ensureDataDir();
  try {
    if (fs.existsSync(WATCHLIST_FILE)) {
      const raw = fs.readFileSync(WATCHLIST_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        watchlistCache = parsed;
        return watchlistCache;
      }
    }
  } catch {}
  watchlistCache = [];
  return watchlistCache;
}

function persistWatchlist() {
  if (!watchlistCache) return;
  ensureDataDir();
  try {
    fs.writeFileSync(WATCHLIST_FILE, JSON.stringify(watchlistCache, null, 2), 'utf8');
  } catch {}
}

function pruneExpiredBans(list: StoredBan[]): boolean {
  const now = Date.now();
  let changed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const exp = list[i].expiresAt;
    if (exp && now >= exp) {
      list.splice(i, 1);
      changed = true;
    }
  }
  return changed;
}

function pruneExpiredWatchlist(list: StoredWatchEntry[]): boolean {
  const now = Date.now();
  let changed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    if (now >= list[i].expiresAt) {
      list.splice(i, 1);
      changed = true;
    }
  }
  return changed;
}

export function saveReport(report: StoredReport): StoredReport {
  const list = loadReports();
  list.push(report);
  if (list.length > 500) list.splice(0, list.length - 500);
  persistReports();
  return report;
}

export function getPendingAnalysisReports(): StoredReport[] {
  const list = loadReports();
  return list.filter(r => r.status === 'analyzing' || r.status === 'monitoring');
}

export function updatePendingReportMetrics(reportId: string, metrics: ReportMetricsSnapshot): void {
  const list = loadReports();
  const entry = list.find(r => r.id === reportId);
  if (!entry) return;
  const cur = entry.peakMetrics || entry.initialMetrics;
  entry.peakMetrics = {
    vl: Math.max(cur.vl || 0, metrics.vl || 0),
    cumulativeSuspicion: Math.max(cur.cumulativeSuspicion || 0, metrics.cumulativeSuspicion || 0),
    setbackStreak: Math.max(cur.setbackStreak || 0, metrics.setbackStreak || 0),
    speedAbusePoints: Math.max(cur.speedAbusePoints || 0, metrics.speedAbusePoints || 0),
    autoClickerFlags: Math.max(cur.autoClickerFlags || 0, metrics.autoClickerFlags || 0),
    aimbotFlags: Math.max(cur.aimbotFlags || 0, metrics.aimbotFlags || 0),
    recentViolations:
      metrics.recentViolations.length > 0 ? metrics.recentViolations : cur.recentViolations,
  };
  persistReports();
}

export function updateReportStatus(
  reportId: string,
  status: ReportStatus,
  actionTaken?: ReportActionTaken,
  actionSummary?: string,
  extra?: Partial<Pick<StoredReport, 'completedAt' | 'blacklistExpiresAt' | 'readByReporter' | 'forensicSummary' | 'suspicionLevel'>>
): StoredReport | undefined {
  const list = loadReports();
  const entry = list.find(r => r.id === reportId);
  if (!entry) return undefined;
  entry.status = status;
  if (actionTaken) entry.actionTaken = actionTaken;
  if (actionSummary) entry.actionSummary = actionSummary;
  if (actionTaken && actionTaken !== 'none') entry.actionAt = Date.now();
  if (extra?.completedAt !== undefined) entry.completedAt = extra.completedAt;
  if (extra?.blacklistExpiresAt !== undefined) entry.blacklistExpiresAt = extra.blacklistExpiresAt;
  if (extra?.readByReporter !== undefined) entry.readByReporter = extra.readByReporter;
  if (extra?.forensicSummary !== undefined) entry.forensicSummary = extra.forensicSummary;
  if (extra?.suspicionLevel !== undefined) entry.suspicionLevel = extra.suspicionLevel;
  persistReports();
  return entry;
}

export function getRecentReportByReporterInRoom(roomId: string, reporterKey: string): StoredReport | undefined {
  if (!roomId || !reporterKey) return undefined;
  const list = loadReports();
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    if (
      r.roomId === roomId &&
      (r.reporterId === reporterKey || r.reporterClientId === reporterKey)
    ) {
      return r;
    }
  }
  return undefined;
}

export function getRecentReportCountAgainstTarget(
  targetSessionId?: string,
  targetClientId?: string,
  windowMs = 24 * 60 * 60 * 1000
): number {
  if (!targetSessionId && !targetClientId) return 0;
  const list = loadReports();
  const cutoff = Date.now() - windowMs;
  const reporters = new Set<string>();
  for (const r of list) {
    if (r.timestamp < cutoff) continue;
    const matchesTarget =
      (targetSessionId && r.targetSessionId === targetSessionId) ||
      (targetClientId && r.targetClientId === targetClientId);
    if (matchesTarget) {
      reporters.add(r.reporterClientId || r.reporterId);
    }
  }
  return reporters.size;
}

export function getMailboxReportsForReporter(sessionId?: string, clientId?: string): StoredReport[] {
  if (!sessionId && !clientId) return [];
  const list = loadReports();
  const matched: StoredReport[] = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    const matchesSession = Boolean(sessionId && r.reporterId === sessionId);
    const matchesClient = Boolean(clientId && (r.reporterClientId === clientId || r.reporterId === clientId));
    if (matchesSession || matchesClient) {
      matched.push(r);
      if (matched.length >= 40) break;
    }
  }
  return matched;
}

export function markMailboxReadForReporter(sessionId?: string, clientId?: string): number {
  if (!sessionId && !clientId) return 0;
  const list = loadReports();
  let updated = 0;
  for (const r of list) {
    const matchesSession = Boolean(sessionId && r.reporterId === sessionId);
    const matchesClient = Boolean(clientId && (r.reporterClientId === clientId || r.reporterId === clientId));
    if ((matchesSession || matchesClient) && r.status !== 'analyzing' && !r.readByReporter) {
      r.readByReporter = true;
      updated++;
    }
  }
  if (updated > 0) persistReports();
  return updated;
}

export function recordBan(
  sessionId: string | undefined,
  name: string,
  reason: string,
  reportId?: string,
  clientId?: string
): void {
  if (!sessionId && !clientId) return;
  const list = loadBans();
  pruneExpiredBans(list);
  const existing = list.find(
    b => (sessionId && b.sessionId === sessionId) || (clientId && b.clientId === clientId)
  );
  if (!existing) {
    list.push({
      sessionId: sessionId || clientId || 'unknown',
      clientId,
      name,
      reason,
      bannedAt: Date.now(),
      type: 'ban',
      reportId,
    });
    if (list.length > 500) list.splice(0, list.length - 500);
    persistBans();
  } else if (existing.type === 'blacklist') {
    existing.type = 'ban';
    existing.expiresAt = undefined;
    existing.reason = reason;
    existing.bannedAt = Date.now();
    if (reportId) existing.reportId = reportId;
    persistBans();
  }
}

export function recordBlacklist(
  sessionId: string | undefined,
  clientId: string | undefined,
  name: string,
  reason: string,
  durationMs = BLACKLIST_DURATION_MS,
  reportId?: string
): number {
  const now = Date.now();
  const expiresAt = now + durationMs;
  if (!sessionId && !clientId) return expiresAt;
  const list = loadBans();
  pruneExpiredBans(list);
  const existing = list.find(
    b => (sessionId && b.sessionId === sessionId) || (clientId && b.clientId === clientId)
  );
  if (existing) {
    if (existing.type === 'ban') return expiresAt;
    existing.expiresAt = Math.max(existing.expiresAt || 0, expiresAt);
    existing.reason = reason;
    existing.bannedAt = now;
    if (clientId && !existing.clientId) existing.clientId = clientId;
    if (reportId) existing.reportId = reportId;
    persistBans();
    return existing.expiresAt;
  }
  list.push({
    sessionId: sessionId || clientId || 'unknown',
    clientId,
    name,
    reason,
    bannedAt: now,
    expiresAt,
    type: 'blacklist',
    reportId,
  });
  if (list.length > 500) list.splice(0, list.length - 500);
  persistBans();
  return expiresAt;
}

export function getBanBySession(sessionId?: string, clientId?: string): StoredBan | undefined {
  if (!sessionId && !clientId) return undefined;
  const list = loadBans();
  const changed = pruneExpiredBans(list);
  if (changed) persistBans();
  return list.find(
    b => (sessionId && b.sessionId === sessionId) || (clientId && b.clientId === clientId)
  );
}

export function getWatchlistEntry(sessionId?: string, clientId?: string): StoredWatchEntry | undefined {
  if (!sessionId && !clientId) return undefined;
  const list = loadWatchlist();
  const changed = pruneExpiredWatchlist(list);
  if (changed) persistWatchlist();
  return list.find(
    w => (sessionId && w.sessionId === sessionId) || (clientId && w.clientId === clientId)
  );
}

export function recordSuspicionWatch(params: {
  sessionId?: string;
  clientId?: string;
  name: string;
  suspicionDelta: number;
  reason: string;
  reportId?: string;
}): StoredWatchEntry | undefined {
  const key = params.clientId || params.sessionId;
  if (!key) return undefined;
  const now = Date.now();
  const list = loadWatchlist();
  pruneExpiredWatchlist(list);

  let entry = list.find(
    w => (params.sessionId && w.sessionId === params.sessionId) || (params.clientId && w.clientId === params.clientId)
  );
  if (!entry) {
    entry = {
      key,
      sessionId: params.sessionId,
      clientId: params.clientId,
      name: params.name,
      strikes: 1,
      suspicionScore: Number(params.suspicionDelta.toFixed(2)),
      lastReasons: [params.reason],
      lastReportId: params.reportId,
      updatedAt: now,
      expiresAt: now + WATCHLIST_TTL_MS,
    };
    list.push(entry);
  } else {
    entry.strikes += 1;
    entry.suspicionScore = Number((entry.suspicionScore + params.suspicionDelta).toFixed(2));
    if (params.sessionId) entry.sessionId = params.sessionId;
    if (params.clientId) entry.clientId = params.clientId;
    entry.name = params.name || entry.name;
    entry.lastReasons.push(params.reason);
    if (entry.lastReasons.length > 5) entry.lastReasons.shift();
    if (params.reportId) entry.lastReportId = params.reportId;
    entry.updatedAt = now;
    entry.expiresAt = now + WATCHLIST_TTL_MS;
  }
  if (list.length > 500) list.splice(0, list.length - 500);
  persistWatchlist();
  return entry;
}

export function clearWatchlistEntry(sessionId?: string, clientId?: string): void {
  if (!sessionId && !clientId) return;
  const list = loadWatchlist();
  let removed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const w = list[i];
    if ((sessionId && w.sessionId === sessionId) || (clientId && w.clientId === clientId)) {
      list.splice(i, 1);
      removed = true;
    }
  }
  if (removed) persistWatchlist();
}

export function formatRemainingDuration(ms: number): string {
  const safe = Math.max(0, ms);
  const totalMinutes = Math.ceil(safe / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days} dias`;
  }
  if (hours > 0) {
    return `${hours}h ${mins}min`;
  }
  return `${Math.max(1, mins)} min`;
}
