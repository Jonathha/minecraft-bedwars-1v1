import { WebSocket } from 'ws';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import type { ServerPlayerData } from './anticheat/types';
import { ClientSocket, matches, send } from './matchmaking';
import {
  ReportMetricsSnapshot,
  ReportReason,
  getPendingAnalysisReports,
  getRecentReportByReporterInRoom,
  getRecentReportCountAgainstTarget,
  getWatchlistEntry,
  saveReport,
} from './reportStore';
import {
  analyzeReplayForReport,
  getParticipantTeam,
  getSavedReplayRaw,
  hasParticipantReported,
  markParticipantReported,
} from './replayRecorder';
import {
  buildMetricsSnapshot,
  captureWatchedPlayerMetrics,
  handleMailboxMarkRead,
  handleMailboxRequest,
  sendMailboxToSocket,
  serializeMailboxReport,
} from './reportMailboxHelper';
import { evaluateFinalReportVerdict } from './reportVerdictHelper';
import { analyzeTargetSuspicion, buildInitialReportMessages } from './reportAnalysisLogic';

export {
  captureWatchedPlayerMetrics,
  evaluateFinalReportVerdict,
  handleMailboxMarkRead,
  handleMailboxRequest,
  sendMailboxToSocket,
  serializeMailboxReport,
};

const ALLOWED_REASONS = new Set<ReportReason>([
  'HACK',
  'AUTO_CLICKER',
  'FLY_SPEED',
  'KILLAURA_REACH',
  'OTHER',
]);

export const ANALYSIS_DELAY_MIN_MS = 30_000;
export const ANALYSIS_DELAY_MAX_MS = 120_000;

interface EndedMatchParticipantMeta {
  id?: string;
  sessionId?: string;
  clientId?: string;
  name: string;
  metrics?: ReportMetricsSnapshot;
}

interface EndedMatchReportSnapshot {
  roomId: string;
  endedAt: number;
  players: Partial<Record<'red' | 'blue', EndedMatchParticipantMeta>>;
  reportedBy: Set<string>;
}

const ENDED_MATCH_SNAPSHOT_TTL_MS = 15 * 60 * 1000;
const endedMatchSnapshots = new Map<string, EndedMatchReportSnapshot>();
let reportAntiCheatProvider: ((id: string) => ServerPlayerData | undefined) | null = null;

export function setReportAntiCheatProvider(provider: (id: string) => ServerPlayerData | undefined): void {
  reportAntiCheatProvider = provider;
}

function pruneEndedMatchSnapshots(): void {
  const now = Date.now();
  for (const [roomId, snap] of endedMatchSnapshots.entries()) {
    if (now - snap.endedAt > ENDED_MATCH_SNAPSHOT_TTL_MS) {
      endedMatchSnapshots.delete(roomId);
    }
  }
  while (endedMatchSnapshots.size > 60) {
    const oldest = endedMatchSnapshots.keys().next().value;
    if (!oldest) break;
    endedMatchSnapshots.delete(oldest);
  }
}

export function recordEndedMatchForReport(
  roomId: string,
  playersList: Array<{ id?: string; sessionId?: string; clientId?: string; name?: string; team?: 'red' | 'blue' }>,
  isPractice = false
): void {
  if (!roomId || isPractice || endedMatchSnapshots.has(roomId)) return;
  const players: Partial<Record<'red' | 'blue', EndedMatchParticipantMeta>> = {};
  for (const p of playersList) {
    if (p.team === 'red' || p.team === 'blue') {
      const pData = p.id && reportAntiCheatProvider ? reportAntiCheatProvider(p.id) : undefined;
      players[p.team] = {
        id: p.id,
        sessionId: p.sessionId,
        clientId: p.clientId,
        name: p.name || (p.team === 'red' ? 'Vermelho' : 'Azul'),
        metrics: pData ? buildMetricsSnapshot(pData) : undefined,
      };
    }
  }
  if (!players.red || !players.blue) return;

  const reportedBy = new Set<string>();
  for (const team of ['red', 'blue'] as const) {
    const meta = players[team];
    for (const key of [meta?.sessionId, meta?.clientId, meta?.id]) {
      if (key && getRecentReportByReporterInRoom(roomId, key)) {
        if (meta?.sessionId) reportedBy.add(meta.sessionId);
        if (meta?.clientId) reportedBy.add(meta.clientId);
        if (meta?.id) reportedBy.add(meta.id);
      }
    }
  }

  endedMatchSnapshots.set(roomId, {
    roomId,
    endedAt: Date.now(),
    players,
    reportedBy,
  });
  pruneEndedMatchSnapshots();
}

export function pickAnalysisDelayMs(): number {
  return ANALYSIS_DELAY_MIN_MS + Math.floor(Math.random() * (ANALYSIS_DELAY_MAX_MS - ANALYSIS_DELAY_MIN_MS + 1));
}

export function handleMatchReport(
  ws: ClientSocket,
  roomId: string,
  match: { players: ClientSocket[]; ended?: boolean; isPractice?: boolean } | undefined,
  msg: any,
  antiCheat: ServerAntiCheatEngine,
  allClients?: Iterable<ClientSocket>
) {
  if (!ws.id || !match || match.ended) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Nenhuma partida ativa para registrar denúncia.',
    });
    return;
  }
  if (match.isPractice || match.players.length < 2) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Denúncia disponível apenas contra jogadores online.',
    });
    return;
  }

  const targetWs = match.players.find(p => p !== ws);
  if (!targetWs || !targetWs.id) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Adversário não encontrado nesta partida.',
    });
    return;
  }

  const rawReason = typeof msg.reason === 'string' ? msg.reason.toUpperCase() : 'HACK';
  const reason: ReportReason = ALLOWED_REASONS.has(rawReason as ReportReason)
    ? (rawReason as ReportReason)
    : 'HACK';
  const details = typeof msg.details === 'string' ? msg.details.trim().slice(0, 160) : '';

  const reporterKey = ws.sessionId || ws.id;
  const existing =
    getRecentReportByReporterInRoom(roomId, reporterKey) ||
    (ws.clientId ? getRecentReportByReporterInRoom(roomId, ws.clientId) : undefined) ||
    getRecentReportByReporterInRoom(roomId, ws.id);

  const now = Date.now();
  if (existing) {
    send(ws, 'report:status', {
      status: 'already_reported',
      alreadyReported: true,
      roomId,
      message: 'Você já enviou uma denúncia nesta partida.',
    });
    return;
  }

  const targetData = antiCheat.getPlayerData(targetWs.id) || antiCheat.registerPlayer(targetWs.id);
  const reportId = `rep_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const analysisReadyAt = now + pickAnalysisDelayMs();
  const initialSnap = buildMetricsSnapshot(targetData);

  const safeTargetClientId =
    targetWs.clientId && targetWs.clientId !== ws.clientId
      ? targetWs.clientId
      : undefined;
  const priorWatch = getWatchlistEntry(targetWs.sessionId, safeTargetClientId);
  const recentReportsCount = getRecentReportCountAgainstTarget(targetWs.sessionId, safeTargetClientId);
  const preAnalysis = analyzeTargetSuspicion({
    reason,
    metrics: initialSnap,
    liveData: targetData,
    priorWatch,
    recentReportsCount,
  });
  const messages = buildInitialReportMessages({
    targetName: targetWs.name || 'Adversário',
    analysis: preAnalysis,
    isPostMatch: false,
  });

  saveReport({
    id: reportId,
    timestamp: now,
    roomId,
    reporterId: reporterKey,
    reporterClientId: ws.clientId,
    reporterName: ws.name || 'Jogador',
    reporterTeam: ws.team,
    targetId: targetWs.id,
    targetSessionId: targetWs.sessionId,
    targetClientId: targetWs.clientId,
    targetName: targetWs.name || 'Adversário',
    targetTeam: targetWs.team,
    reason,
    details,
    initialMetrics: initialSnap,
    peakMetrics: initialSnap,
    status: 'analyzing',
    actionTaken: 'none',
    analysisReadyAt,
    actionSummary: messages.mailboxSummary,
    readByReporter: false,
    suspicionLevel: preAnalysis.level,
  });

  targetData.underReportWatch = {
    reportId,
    reason,
    reportedAt: now,
    monitorUntil: analysisReadyAt,
    reporterId: ws.id,
  };

  send(ws, 'report:status', {
    status: 'analyzing',
    alreadyReported: true,
    roomId,
    suspicionLevel: preAnalysis.level,
    suspicionDetected: preAnalysis.level === 'high' || preAnalysis.level === 'confirmed',
    message: messages.immediateMessage,
  });
  sendMailboxToSocket(ws);
  if (allClients) {
    for (const c of allClients) {
      if (c !== ws && c.readyState === WebSocket.OPEN && ((c.sessionId && c.sessionId === reporterKey) || (c.clientId && c.clientId === ws.clientId))) {
        sendMailboxToSocket(c);
      }
    }
  }
}

export function handlePostMatchReplayReport(
  ws: ClientSocket,
  roomId: string,
  msg: any,
  antiCheat: ServerAntiCheatEngine
) {
  if (!roomId || typeof roomId !== 'string') {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Partida não informada para registrar denúncia.',
    });
    return;
  }

  pruneEndedMatchSnapshots();
  const endedSnap = endedMatchSnapshots.get(roomId);
  const replay = getSavedReplayRaw(roomId);

  if (!endedSnap && !replay) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Registros da partida expirados ou indisponíveis no servidor.',
    });
    return;
  }

  let myTeam: 'red' | 'blue' | null = null;
  if (endedSnap) {
    for (const team of ['red', 'blue'] as const) {
      const m = endedSnap.players[team];
      if (!m) continue;
      if ((ws.sessionId && m.sessionId === ws.sessionId) || (ws.clientId && m.clientId === ws.clientId) || (ws.id && m.id === ws.id)) {
        myTeam = team;
        break;
      }
    }
  }
  if (!myTeam && replay) {
    myTeam = getParticipantTeam(replay, ws.sessionId, ws.id);
  }

  if (!myTeam) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Você não participou desta partida.',
    });
    return;
  }

  const reporterKey = ws.sessionId || ws.id || myTeam;
  const existing =
    getRecentReportByReporterInRoom(roomId, reporterKey) ||
    (ws.clientId ? getRecentReportByReporterInRoom(roomId, ws.clientId) : undefined) ||
    (ws.id ? getRecentReportByReporterInRoom(roomId, ws.id) : undefined);

  const alreadyFlaggedSnap = endedSnap
    ? [ws.sessionId, ws.clientId, ws.id].some((k) => Boolean(k && endedSnap.reportedBy.has(k)))
    : false;

  if (alreadyFlaggedSnap || (replay && hasParticipantReported(replay, myTeam, ws.sessionId, ws.id)) || existing) {
    if (endedSnap) {
      for (const k of [ws.sessionId, ws.clientId, ws.id]) {
        if (k) endedSnap.reportedBy.add(k);
      }
    }
    if (replay) markParticipantReported(replay, myTeam, ws.sessionId, ws.id);
    send(ws, 'report:status', {
      status: 'already_reported',
      alreadyReported: true,
      roomId,
      message: 'Você já enviou uma denúncia nesta partida.',
    });
    return;
  }

  const oppTeam = myTeam === 'red' ? 'blue' : 'red';
  const targetMeta = endedSnap?.players[oppTeam] || replay?.players[oppTeam];
  if (!targetMeta) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Adversário não encontrado nos registros da partida.',
    });
    return;
  }

  if (endedSnap) {
    for (const k of [ws.sessionId, ws.clientId, ws.id]) {
      if (k) endedSnap.reportedBy.add(k);
    }
  }
  if (replay) markParticipantReported(replay, myTeam, ws.sessionId, ws.id);

  const rawReason = typeof msg.reason === 'string' ? msg.reason.toUpperCase() : 'HACK';
  const reason: ReportReason = ALLOWED_REASONS.has(rawReason as ReportReason)
    ? (rawReason as ReportReason)
    : 'HACK';
  const details = typeof msg.details === 'string' ? msg.details.trim().slice(0, 160) : '';

  const snap = endedSnap?.players[oppTeam]?.metrics || replay?.metricsByTeam[oppTeam];
  const liveData = targetMeta.id ? antiCheat.getPlayerData(targetMeta.id) : undefined;
  const mergedMetrics: ReportMetricsSnapshot = {
    vl: Number(Math.max(snap?.vl || 0, liveData?.violationLevel || 0).toFixed(2)),
    cumulativeSuspicion: Number(Math.max(snap?.cumulativeSuspicion || 0, liveData?.cumulativeSuspicion || 0).toFixed(2)),
    setbackStreak: Math.max(snap?.setbackStreak || 0, liveData?.setbackStreak || 0),
    speedAbusePoints: Number(Math.max(snap?.speedAbusePoints || 0, liveData?.speedAbusePoints || 0).toFixed(2)),
    autoClickerFlags: Math.max(snap?.autoClickerFlags || 0, liveData?.autoClickerFlags || 0),
    aimbotFlags: Math.max(snap?.aimbotFlags || 0, liveData?.aimbotFlags || 0),
    recentViolations: snap?.recentViolations || (liveData?.violations || []).slice(-8).map(v => `${v.category}:${v.rule}`),
  };

  const forensic = replay
    ? analyzeReplayForReport(replay, oppTeam)
    : { totalHits: 0, rapidHitBursts: 0, extremeAimSnaps: 0, farReachHits: 0 };

  const safeTargetClientId =
    targetMeta.clientId && targetMeta.clientId !== ws.clientId
      ? targetMeta.clientId
      : undefined;
  const priorWatch = getWatchlistEntry(targetMeta.sessionId, safeTargetClientId);
  const recentReportsCount = getRecentReportCountAgainstTarget(targetMeta.sessionId, safeTargetClientId);
  const preAnalysis = analyzeTargetSuspicion({
    reason,
    metrics: mergedMetrics,
    liveData,
    priorWatch,
    recentReportsCount,
    forensic,
  });

  const reporterName = ws.name || endedSnap?.players[myTeam]?.name || replay?.players[myTeam]?.name || 'Jogador';
  const messages = buildInitialReportMessages({
    targetName: targetMeta.name || 'Adversário',
    analysis: preAnalysis,
    isPostMatch: true,
  });

  const now = Date.now();
  const reportId = `rep_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const analysisReadyAt = now + pickAnalysisDelayMs();

  saveReport({
    id: reportId,
    timestamp: now,
    roomId,
    reporterId: reporterKey,
    reporterClientId: ws.clientId,
    reporterName,
    reporterTeam: myTeam,
    targetId: targetMeta.id || oppTeam,
    targetSessionId: targetMeta.sessionId,
    targetClientId: targetMeta.clientId,
    targetName: targetMeta.name || 'Adversário',
    targetTeam: oppTeam,
    reason,
    details,
    initialMetrics: mergedMetrics,
    peakMetrics: mergedMetrics,
    forensicSummary: forensic,
    status: 'analyzing',
    actionTaken: 'none',
    analysisReadyAt,
    actionSummary: messages.mailboxSummary,
    readByReporter: false,
    suspicionLevel: preAnalysis.level,
  });

  send(ws, 'report:status', {
    status: 'analyzing',
    alreadyReported: true,
    roomId,
    suspicionLevel: preAnalysis.level,
    suspicionDetected: preAnalysis.level === 'high' || preAnalysis.level === 'confirmed',
    message: messages.immediateMessage,
  });
  sendMailboxToSocket(ws);
}

export function tickReportSystem(
  antiCheat: ServerAntiCheatEngine,
  clients?: Iterable<ClientSocket>
): void {
  const now = Date.now();

  for (const match of Array.from(matches.values())) {
    if (match.ended || match.isPractice) continue;
    for (const playerWs of match.players) {
      if (!playerWs.id) continue;
      const pData = antiCheat.getPlayerData(playerWs.id);
      if (pData?.underReportWatch) {
        captureWatchedPlayerMetrics(pData);
      }
    }
  }

  const pending = getPendingAnalysisReports();
  for (const report of pending) {
    const readyAt = report.analysisReadyAt || (report.timestamp + ANALYSIS_DELAY_MIN_MS);
    if (now >= readyAt) {
      evaluateFinalReportVerdict(report, antiCheat, clients);
    }
  }
}
