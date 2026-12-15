import { WebSocket } from 'ws';
import { ServerPlayerData } from './anticheat/types';
import { ClientSocket, send } from './matchmaking';
import {
  ReportMetricsSnapshot,
  StoredReport,
  getMailboxReportsForReporter,
  markMailboxReadForReporter,
  updatePendingReportMetrics,
} from './reportStore';

export function buildMetricsSnapshot(data?: ServerPlayerData): ReportMetricsSnapshot {
  if (!data) {
    return {
      vl: 0,
      cumulativeSuspicion: 0,
      setbackStreak: 0,
      speedAbusePoints: 0,
      autoClickerFlags: 0,
      aimbotFlags: 0,
      recentViolations: [],
    };
  }
  return {
    vl: Number((data.violationLevel || 0).toFixed(2)),
    cumulativeSuspicion: Number((data.cumulativeSuspicion || 0).toFixed(2)),
    setbackStreak: data.setbackStreak || 0,
    speedAbusePoints: Number((data.speedAbusePoints || 0).toFixed(2)),
    autoClickerFlags: data.autoClickerFlags || 0,
    aimbotFlags: data.aimbotFlags || 0,
    recentViolations: (data.violations || []).slice(-8).map(v => `${v.category}:${v.rule}`),
  };
}

export function serializeMailboxReport(r: StoredReport) {
  return {
    id: r.id,
    timestamp: r.timestamp,
    completedAt: r.completedAt,
    analysisReadyAt: r.analysisReadyAt,
    roomId: r.roomId,
    targetName: r.targetName,
    reason: r.reason,
    details: r.details,
    status: r.status,
    actionTaken: r.actionTaken || 'none',
    actionSummary: r.actionSummary || '',
    blacklistExpiresAt: r.blacklistExpiresAt,
    readByReporter: Boolean(r.readByReporter),
    suspicionLevel: r.suspicionLevel || 'none',
  };
}

export function sendMailboxToSocket(ws: ClientSocket): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  const items = getMailboxReportsForReporter(ws.sessionId, ws.clientId).map(serializeMailboxReport);
  const unreadCount = items.filter(i => i.status !== 'analyzing' && !i.readByReporter).length;
  send(ws, 'mailbox:data', { items, unreadCount });
}

export function handleMailboxRequest(ws: ClientSocket): void {
  sendMailboxToSocket(ws);
}

export function handleMailboxMarkRead(ws: ClientSocket): void {
  markMailboxReadForReporter(ws.sessionId, ws.clientId);
  sendMailboxToSocket(ws);
}

export function pushMailboxToReporter(
  report: StoredReport,
  clients?: Iterable<ClientSocket>
): void {
  if (!clients) return;
  for (const client of clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const matchesSession = Boolean(client.sessionId && client.sessionId === report.reporterId);
    const matchesClient = Boolean(
      client.clientId &&
      (client.clientId === report.reporterClientId || client.clientId === report.reporterId)
    );
    if (matchesSession || matchesClient) {
      sendMailboxToSocket(client);
      send(client, 'mailbox:notification', {
        report: serializeMailboxReport(report),
      });
    }
  }
}

export function captureWatchedPlayerMetrics(targetData: ServerPlayerData): void {
  const watch = targetData.underReportWatch;
  if (!watch) return;
  updatePendingReportMetrics(watch.reportId, buildMetricsSnapshot(targetData));
}
