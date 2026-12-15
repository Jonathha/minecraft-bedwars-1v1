export type MailboxReportStatus =
  | 'analyzing'
  | 'monitoring'
  | 'monitoring_saved'
  | 'blacklisted'
  | 'kicked'
  | 'banned'
  | 'completed_clean';

export interface MailboxReportItem {
  id: string;
  timestamp: number;
  completedAt?: number;
  analysisReadyAt?: number;
  roomId: string;
  targetName: string;
  reason: string;
  details: string;
  status: MailboxReportStatus;
  actionTaken: 'none' | 'monitored' | 'blacklisted' | 'kicked' | 'banned';
  actionSummary: string;
  blacklistExpiresAt?: number;
  readByReporter: boolean;
  suspicionLevel?: 'none' | 'moderate' | 'high' | 'confirmed';
}
