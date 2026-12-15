import { WebSocket } from 'ws';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, endMatchRoom, matches, removeFromQueueAndPending, send } from './matchmaking';
import {
  BLACKLIST_DURATION_MS,
  StoredReport,
  clearWatchlistEntry,
  formatRemainingDuration,
  getRecentReportCountAgainstTarget,
  getWatchlistEntry,
  recordBan,
  recordBlacklist,
  recordSuspicionWatch,
  updateReportStatus,
} from './reportStore';
import { analyzeReplayForReport, getSavedReplayRaw } from './replayRecorder';
import { pushMailboxToReporter } from './reportMailboxHelper';
import { analyzeTargetSuspicion, buildFinalVerdictSummary } from './reportAnalysisLogic';

function disconnectActiveTargetSockets(
  targetSessionId: string | undefined,
  targetClientId: string | undefined,
  targetWsId: string | undefined,
  reasonMessage: string,
  vl: number,
  details: string,
  clients?: Iterable<ClientSocket>
) {
  const activeSockets = new Set<ClientSocket>();
  for (const activeRoom of Array.from(matches.values())) {
    for (const p of activeRoom.players) {
      const matchSess = Boolean(targetSessionId && p.sessionId === targetSessionId);
      const matchClient = Boolean(targetClientId && p.clientId === targetClientId);
      const matchId = Boolean(targetWsId && p.id === targetWsId);
      if (matchSess || matchClient || matchId) {
        activeSockets.add(p);
      }
    }
  }
  if (clients) {
    for (const c of clients) {
      const matchSess = Boolean(targetSessionId && c.sessionId === targetSessionId);
      const matchClient = Boolean(targetClientId && c.clientId === targetClientId);
      const matchId = Boolean(targetWsId && c.id === targetWsId);
      if (matchSess || matchClient || matchId) {
        activeSockets.add(c);
      }
    }
  }

  for (const sock of activeSockets) {
    const roomId = sock.room;
    const winnerTeam = sock.team === 'red' ? 'blue' : 'red';
    removeFromQueueAndPending(sock);
    if (sock.readyState === WebSocket.OPEN) {
      send(sock, 'anticheat:ban', {
        reason: reasonMessage,
        vl,
        details,
      });
      sock.close(4002, 'Banned by Anti-Cheat');
    }
    if (roomId && matches.has(roomId)) {
      endMatchRoom(roomId, winnerTeam, 'opponent_banned');
    }
  }
}

export function evaluateFinalReportVerdict(
  report: StoredReport,
  antiCheat: ServerAntiCheatEngine,
  clients?: Iterable<ClientSocket>
): StoredReport | undefined {
  const liveData = report.targetId ? antiCheat.getPlayerData(report.targetId) : undefined;
  const peak = report.peakMetrics || report.initialMetrics;
  const vl = Math.max(peak.vl || 0, liveData?.violationLevel || 0);
  const cum = Math.max(peak.cumulativeSuspicion || 0, liveData?.cumulativeSuspicion || 0);

  const replay = getSavedReplayRaw(report.roomId);
  const forensic =
    report.forensicSummary ||
    (replay && report.targetTeam ? analyzeReplayForReport(replay, report.targetTeam) : {
      totalHits: 0,
      rapidHitBursts: 0,
      extremeAimSnaps: 0,
      farReachHits: 0,
    });

  const safeTargetClientId =
    report.targetClientId && report.targetClientId !== report.reporterClientId
      ? report.targetClientId
      : undefined;

  const priorWatch = getWatchlistEntry(report.targetSessionId, safeTargetClientId);
  const recentReportsCount = getRecentReportCountAgainstTarget(report.targetSessionId, safeTargetClientId);
  const now = Date.now();

  if (liveData?.underReportWatch?.reportId === report.id) {
    liveData.underReportWatch = undefined;
  }

  const analysis = analyzeTargetSuspicion({
    reason: report.reason,
    metrics: peak,
    liveData,
    priorWatch,
    recentReportsCount,
    forensic,
  });

  if (analysis.level === 'confirmed') {
    const summary = buildFinalVerdictSummary({
      verdict: 'banned',
      targetName: report.targetName,
      analysis,
    });
    const updated = updateReportStatus(report.id, 'banned', 'banned', summary, {
      completedAt: now,
      readByReporter: false,
      forensicSummary: forensic,
      suspicionLevel: 'confirmed',
    });
    recordBan(
      report.targetSessionId || report.targetId,
      report.targetName,
      `Banido após análise da denúncia (${report.reason})`,
      report.id,
      safeTargetClientId
    );
    clearWatchlistEntry(report.targetSessionId, safeTargetClientId);
    disconnectActiveTargetSockets(
      report.targetSessionId,
      safeTargetClientId,
      report.targetId,
      `Banido após análise de denúncia (${report.reason})`,
      vl,
      summary,
      clients
    );
    if (updated) pushMailboxToReporter(updated, clients);
    return updated;
  }

  if (analysis.level === 'high') {
    const expiresAt = recordBlacklist(
      report.targetSessionId || report.targetId,
      safeTargetClientId,
      report.targetName,
      `Você está na Blacklist por 6 dias por comportamento suspeito (${report.reason}).`,
      BLACKLIST_DURATION_MS,
      report.id
    );
    const remainingText = formatRemainingDuration(expiresAt - now);
    const summary = buildFinalVerdictSummary({
      verdict: 'blacklisted',
      targetName: report.targetName,
      analysis,
      remainingText,
    });
    const updated = updateReportStatus(report.id, 'blacklisted', 'blacklisted', summary, {
      completedAt: now,
      blacklistExpiresAt: expiresAt,
      readByReporter: false,
      forensicSummary: forensic,
      suspicionLevel: 'high',
    });
    disconnectActiveTargetSockets(
      report.targetSessionId,
      safeTargetClientId,
      report.targetId,
      `Você está na Blacklist por 6 dias por comportamento suspeito (${report.reason}). Tempo restante: ${remainingText}.`,
      vl,
      summary,
      clients
    );
    if (updated) pushMailboxToReporter(updated, clients);
    return updated;
  }

  if (analysis.level === 'moderate') {
    const forensicScore = forensic.extremeAimSnaps + forensic.rapidHitBursts + forensic.farReachHits;
    recordSuspicionWatch({
      sessionId: report.targetSessionId || report.targetId,
      clientId: safeTargetClientId,
      name: report.targetName,
      suspicionDelta: Math.max(4, cum + forensicScore * 2),
      reason: report.reason,
      reportId: report.id,
    });
    const summary = buildFinalVerdictSummary({
      verdict: 'monitoring_saved',
      targetName: report.targetName,
      analysis,
    });
    const updated = updateReportStatus(report.id, 'monitoring_saved', 'monitored', summary, {
      completedAt: now,
      readByReporter: false,
      forensicSummary: forensic,
      suspicionLevel: 'moderate',
    });
    if (updated) pushMailboxToReporter(updated, clients);
    return updated;
  }

  const cleanSummary = buildFinalVerdictSummary({
    verdict: 'completed_clean',
    targetName: report.targetName,
    analysis,
  });
  const updated = updateReportStatus(report.id, 'completed_clean', 'none', cleanSummary, {
    completedAt: now,
    readByReporter: false,
    forensicSummary: forensic,
    suspicionLevel: 'none',
  });
  if (updated) pushMailboxToReporter(updated, clients);
  return updated;
}
