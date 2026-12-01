import { WebSocket } from 'ws';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, matches, send } from './matchmaking';
import {
  ReportMetricsSnapshot,
  ReportReason,
  getPendingAnalysisReports,
  getRecentReportByReporterInRoom,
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
    actionSummary: 'Denúncia em análise pelo servidor (30s a 2 min).',
    readByReporter: false,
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
    message: 'Denúncia enviada! O servidor levará de 30s a 2 min para analisar e enviar o resultado ao seu Correio.',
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
      message: 'Replay da partida não informado.',
    });
    return;
  }

  const replay = getSavedReplayRaw(roomId);
  if (!replay) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Replay expirado ou indisponível no servidor.',
    });
    return;
  }

  const myTeam = getParticipantTeam(replay, ws.sessionId, ws.id);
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

  if (hasParticipantReported(replay, myTeam, ws.sessionId, ws.id) || existing) {
    markParticipantReported(replay, myTeam, ws.sessionId, ws.id);
    send(ws, 'report:status', {
      status: 'already_reported',
      alreadyReported: true,
      roomId,
      message: 'Você já enviou uma denúncia nesta partida.',
    });
    return;
  }

  const oppTeam = myTeam === 'red' ? 'blue' : 'red';
  const targetMeta = replay.players[oppTeam];
  if (!targetMeta) {
    send(ws, 'report:status', {
      status: 'error',
      message: 'Adversário não encontrado nos registros do replay.',
    });
    return;
  }

  markParticipantReported(replay, myTeam, ws.sessionId, ws.id);

  const rawReason = typeof msg.reason === 'string' ? msg.reason.toUpperCase() : 'HACK';
  const reason: ReportReason = ALLOWED_REASONS.has(rawReason as ReportReason)
    ? (rawReason as ReportReason)
    : 'HACK';
  const details = typeof msg.details === 'string' ? msg.details.trim().slice(0, 160) : '';

  const snap = replay.metricsByTeam[oppTeam];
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

  const forensic = analyzeReplayForReport(replay, oppTeam);
  const now = Date.now();
  const reportId = `rep_${now}_${Math.random().toString(36).slice(2, 7)}`;
  const analysisReadyAt = now + pickAnalysisDelayMs();

  saveReport({
    id: reportId,
    timestamp: now,
    roomId,
    reporterId: reporterKey,
    reporterClientId: ws.clientId,
    reporterName: ws.name || replay.players[myTeam]?.name || 'Jogador',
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
    actionSummary: 'Replay e métricas em análise pelo servidor (30s a 2 min).',
    readByReporter: false,
  });

  send(ws, 'report:status', {
    status: 'analyzing',
    alreadyReported: true,
    roomId,
    message: 'Denúncia registrada! O servidor levará de 30s a 2 min para analisar o replay e enviar o resultado ao seu Correio.',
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
