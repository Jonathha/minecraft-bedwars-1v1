import { WebSocket } from 'ws';
import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import { ClientSocket, endMatchRoom, matches, removeFromQueueAndPending, send } from './matchmaking';
import {
  BLACKLIST_DURATION_MS,
  StoredReport,
  clearWatchlistEntry,
  formatRemainingDuration,
  getWatchlistEntry,
  recordBan,
  recordBlacklist,
  recordSuspicionWatch,
  updateReportStatus,
} from './reportStore';
import { analyzeReplayForReport, getSavedReplayRaw } from './replayRecorder';
import { pushMailboxToReporter } from './reportMailboxHelper';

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
  const streak = Math.max(peak.setbackStreak || 0, liveData?.setbackStreak || 0);
  const speedAbuse = Math.max(peak.speedAbusePoints || 0, liveData?.speedAbusePoints || 0);
  const autoClicks = Math.max(peak.autoClickerFlags || 0, liveData?.autoClickerFlags || 0);
  const aimbots = Math.max(peak.aimbotFlags || 0, liveData?.aimbotFlags || 0);

  const replay = getSavedReplayRaw(report.roomId);
  const forensic =
    report.forensicSummary ||
    (replay && report.targetTeam ? analyzeReplayForReport(replay, report.targetTeam) : {
      totalHits: 0,
      rapidHitBursts: 0,
      extremeAimSnaps: 0,
      farReachHits: 0,
    });

  const forensicScore = forensic.extremeAimSnaps + forensic.rapidHitBursts + forensic.farReachHits;
  const safeTargetClientId =
    report.targetClientId && report.targetClientId !== report.reporterClientId
      ? report.targetClientId
      : undefined;

  const priorWatch = getWatchlistEntry(report.targetSessionId, safeTargetClientId);
  const now = Date.now();

  if (liveData?.underReportWatch?.reportId === report.id) {
    liveData.underReportWatch = undefined;
  }

  const isConfirmedCheat =
    (cum >= 26.0 && vl >= 18.0) ||
    speedAbuse >= 11.0 ||
    (streak >= 7 && cum >= 22.0) ||
    autoClicks >= 7 ||
    aimbots >= 6 ||
    forensic.extremeAimSnaps >= 5 ||
    forensic.rapidHitBursts >= 6 ||
    forensic.farReachHits >= 5;

  const isBlacklistSuspicion =
    cum >= 16.0 ||
    vl >= 13.0 ||
    speedAbuse >= 5.5 ||
    (streak >= 5 && cum >= 13.0) ||
    autoClicks >= 4 ||
    aimbots >= 4 ||
    (aimbots >= 3 && (forensic.extremeAimSnaps >= 2 || cum >= 12.0)) ||
    forensicScore >= 3 ||
    Boolean(
      priorWatch &&
      priorWatch.strikes >= 1 &&
      (cum >= 10.0 || vl >= 8.0 || speedAbuse >= 3.5 || autoClicks >= 2 || aimbots >= 2 || forensicScore >= 2)
    );

  const isModerateSuspicion =
    cum >= 8.0 ||
    vl >= 6.5 ||
    speedAbuse >= 2.5 ||
    autoClicks >= 2 ||
    aimbots >= 1 ||
    forensicScore >= 2;

  const techSummary = `VL=${vl.toFixed(1)}, Suspeita=${cum.toFixed(1)}, Speed=${speedAbuse.toFixed(1)}, AutoClick=${autoClicks}, Aimbot=${aimbots}, Snaps=${forensic.extremeAimSnaps}, Bursts=${forensic.rapidHitBursts}, Reach=${forensic.farReachHits}`;

  if (isConfirmedCheat) {
    const summary = `Trapaça confirmada contra ${report.targetName}. Jogador banido pelo servidor (${techSummary}).`;
    const updated = updateReportStatus(report.id, 'banned', 'banned', summary, {
      completedAt: now,
      readByReporter: false,
      forensicSummary: forensic,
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

  if (isBlacklistSuspicion) {
    const expiresAt = recordBlacklist(
      report.targetSessionId || report.targetId,
      safeTargetClientId,
      report.targetName,
      `Você está na Blacklist por 6 dias por comportamento suspeito (${report.reason}).`,
      BLACKLIST_DURATION_MS,
      report.id
    );
    const remainingText = formatRemainingDuration(expiresAt - now);
    const summary = `Comportamento suspeito confirmado em ${report.targetName}. Blacklist de 6 dias aplicada (${remainingText}).`;
    const updated = updateReportStatus(report.id, 'blacklisted', 'blacklisted', summary, {
      completedAt: now,
      blacklistExpiresAt: expiresAt,
      readByReporter: false,
      forensicSummary: forensic,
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

  if (isModerateSuspicion) {
    recordSuspicionWatch({
      sessionId: report.targetSessionId || report.targetId,
      clientId: safeTargetClientId,
      name: report.targetName,
      suspicionDelta: Math.max(4, cum + forensicScore * 2),
      reason: report.reason,
      reportId: report.id,
    });
    const summary = `Sinais suspeitos salvos para ${report.targetName}. Nenhuma punição injusta aplicada agora; o servidor monitorará as próximas partidas.`;
    const updated = updateReportStatus(report.id, 'monitoring_saved', 'monitored', summary, {
      completedAt: now,
      readByReporter: false,
      forensicSummary: forensic,
    });
    if (updated) pushMailboxToReporter(updated, clients);
    return updated;
  }

  const cleanSummary = `Análise concluída para ${report.targetName}: nenhuma trapaça detectada pelo servidor.`;
  const updated = updateReportStatus(report.id, 'completed_clean', 'none', cleanSummary, {
    completedAt: now,
    readByReporter: false,
    forensicSummary: forensic,
  });
  if (updated) pushMailboxToReporter(updated, clients);
  return updated;
}
