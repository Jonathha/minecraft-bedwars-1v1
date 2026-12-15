import React from 'react';
import { GameEngine } from '../game/gameEngine';
import { ShopModal } from './ShopModal';
import { MatchOverlay } from './MatchOverlay';
import { ReportModal } from './ReportModal';
import { ReplayOverlay } from './ReplayOverlay';
import { LobbyMailboxModal } from './LobbyMailboxModal';
import { AntiCheatTestPanel } from './AntiCheatTestPanel';
import { BanTestModal } from './BanTestModal';
import { AntiCheatLogsModal } from './AntiCheatLogsModal';
import { AntiCheatLogsButton } from './AntiCheatLogsButton';
import { RankingModal } from './RankingModal';
import { MatchInfo, ResourceCounts, HotbarItem, GameState } from '../types/game';
import type { QueueStatusPayload } from '../game/network/networkTypes';
import type { ReplayUiState } from '../types/replay';
import type { MailboxReportItem } from '../types/mailbox';
import type {
  LeaderboardEntry,
  MatchPerformanceStats,
  MatchRankResult,
  PlayerRankProfile,
} from '../types/ranking';

interface GameModalsAndOverlaysProps {
  engine: GameEngine | null;
  gameState: GameState;
  activeShop: 'item_shop' | 'upgrade_shop' | null;
  setActiveShop: (shop: 'item_shop' | 'upgrade_shop' | null) => void;
  resources: ResourceCounts;
  hotbar: (HotbarItem | null)[];
  matchInfo: MatchInfo;
  inQueue: boolean;
  queueStatus: QueueStatusPayload;
  isRespawning: boolean;
  respawnRemainingMs: number;
  replayState: ReplayUiState;
  replayWatchedOnce: boolean;
  replayLoading: boolean;
  setReplayLoading: (loading: boolean) => void;
  replayError: string | null;
  setReplayError: (err: string | null) => void;
  hasReportedMatch: boolean;
  banModalOpen: boolean;
  setBanModalOpen: (open: boolean) => void;
  banReason: string;
  setBanReason: (reason: string) => void;
  banVL: number;
  setBanVL: (vl: number) => void;
  logsModalOpen: boolean;
  setLogsModalOpen: (open: boolean) => void;
  rejectionCount: number;
  reportModalOpen: boolean;
  setReportModalOpen: (open: boolean) => void;
  reportFeedback: { status: string; message: string; alreadyReported?: boolean; suspicionDetected?: boolean; suspicionLevel?: string } | null;
  setReportFeedback: (feedback: { status: string; message: string; alreadyReported?: boolean; suspicionDetected?: boolean; suspicionLevel?: string } | null) => void;
  mailboxOpen: boolean;
  setMailboxOpen: (open: boolean) => void;
  mailboxItems: MailboxReportItem[];
  rankingOpen: boolean;
  setRankingOpen: (open: boolean) => void;
  rankingTab: 'ranks' | 'leaderboard';
  rankProfile: PlayerRankProfile;
  leaderboardEntries: LeaderboardEntry[];
  leaderboardTotalPlayers: number;
  leaderboardSelfPosition: number | null;
  lastMatchResult: MatchRankResult | null;
  fallbackStats: MatchPerformanceStats | null;
  onOpenRanking: (tab?: 'ranks' | 'leaderboard') => void;
  onRefreshRanking: () => void;
}

const REPLAY_UI_ENABLED = false;

export const GameModalsAndOverlays: React.FC<GameModalsAndOverlaysProps> = ({
  engine,
  gameState,
  activeShop,
  setActiveShop,
  resources,
  hotbar,
  matchInfo,
  inQueue,
  queueStatus,
  isRespawning,
  respawnRemainingMs,
  replayState,
  replayWatchedOnce,
  replayLoading,
  setReplayLoading,
  replayError,
  setReplayError,
  hasReportedMatch,
  banModalOpen,
  setBanModalOpen,
  banReason,
  setBanReason,
  banVL,
  setBanVL,
  logsModalOpen,
  setLogsModalOpen,
  rejectionCount,
  reportModalOpen,
  setReportModalOpen,
  reportFeedback,
  setReportFeedback,
  mailboxOpen,
  setMailboxOpen,
  mailboxItems,
  rankingOpen,
  setRankingOpen,
  rankingTab,
  rankProfile,
  leaderboardEntries,
  leaderboardTotalPlayers,
  leaderboardSelfPosition,
  lastMatchResult,
  fallbackStats,
  onOpenRanking,
  onRefreshRanking,
}) => {
  const isOnlineMatch =
    Boolean(matchInfo.roomId) &&
    !matchInfo.roomId.startsWith('practice_') &&
    !matchInfo.roomId.startsWith('rankedbot_') &&
    !matchInfo.roomId.startsWith('test_arena_');

  const handleWatchReplay = () => {
    if (!REPLAY_UI_ENABLED || !engine || !isOnlineMatch) return;
    setReplayError(null);
    const cached = engine.replay.getCachedReplay(matchInfo.roomId);
    if (cached) {
      engine.replay.start(cached, engine);
      return;
    }
    setReplayLoading(true);
    engine.network.requestReplay(matchInfo.roomId);
  };

  const handleOpenReport = () => {
    if (hasReportedMatch) return;
    document.exitPointerLock?.();
    engine?.interaction.stopBreak();
    engine?.interaction.stopPlace();
    engine?.player.clearInputs();
    setReportFeedback(null);
    setReportModalOpen(true);
  };

  return (
    <>
      {activeShop && matchInfo.mapId !== 'flat_stone' && (
        <ShopModal
          type={activeShop}
          resources={resources}
          hotbar={hotbar}
          myTeam={matchInfo.myTeam}
          mapId={matchInfo.mapId}
          onClose={() => setActiveShop(null)}
          onBuyItem={(item) => engine?.buyItem(item, matchInfo.myTeam) ?? false}
          onBuyUpgrade={(upgrade) => engine?.buyUpgrade(upgrade) ?? false}
        />
      )}

      {REPLAY_UI_ENABLED && gameState === 'replay' && engine && (
        <ReplayOverlay
          replayState={replayState}
          hasReported={hasReportedMatch}
          onTogglePlay={() => engine.replay.togglePlayPause(engine)}
          onRestart={(fromStart) => engine.replay.restart(engine, fromStart)}
          onJumpToKill={() => engine.replay.jumpToFinalKill(engine)}
          onSeek={(ms) => engine.replay.seekTo(ms, engine)}
          onChangeSpeed={(spd) => engine.replay.setSpeed(spd, engine)}
          onChangeCamera={(mode) => engine.replay.setCameraMode(mode, engine)}
          onOpenReport={handleOpenReport}
          onExit={() => engine.replay.exit(engine)}
        />
      )}

      <MatchOverlay
        inQueue={inQueue}
        queueStatus={queueStatus}
        matchInfo={matchInfo}
        isEnded={gameState === 'ended'}
        isRespawning={isRespawning}
        respawnRemainingMs={respawnRemainingMs}
        isOnlineMatch={isOnlineMatch}
        replayWatchedOnce={replayWatchedOnce}
        replayLoading={replayLoading}
        replayError={replayError}
        hasReportedMatch={hasReportedMatch}
        rankProfile={rankProfile}
        lastMatchResult={lastMatchResult}
        fallbackStats={fallbackStats}
        onCancelQueue={() => engine?.network.leaveQueue()}
        onReturnToLobby={() => engine?.enterLobby()}
        onWatchReplay={handleWatchReplay}
        onOpenReport={handleOpenReport}
        onOpenRanking={onOpenRanking}
      />

      <AntiCheatTestPanel
        engine={engine}
        belowTopHud={gameState === 'lobby' || gameState === 'match'}
        onSimulateBanModal={() => {
          document.exitPointerLock?.();
          const currentVl = engine?.antiCheat.getViolationLevel() || 8.0;
          setBanReason('Scaffold / Colocação de blocos anormal');
          setBanVL(Math.max(currentVl, 8.0));
          setBanModalOpen(true);
        }}
        onOpenRejectionLogs={() => {
          document.exitPointerLock?.();
          setLogsModalOpen(true);
        }}
      />

      <AntiCheatLogsButton
        rejectionCount={rejectionCount}
        belowTopHud={gameState === 'lobby' || gameState === 'match'}
        onOpen={() => setLogsModalOpen(true)}
      />
      <AntiCheatLogsModal isOpen={logsModalOpen} onClose={() => setLogsModalOpen(false)} />

      {banModalOpen && (
        <BanTestModal
          reason={banReason}
          vlScore={banVL}
          onClose={() => setBanModalOpen(false)}
          onResetVL={() => engine?.antiCheat.reset()}
        />
      )}

      {reportModalOpen && (gameState === 'match' || gameState === 'ended' || gameState === 'replay') && (
        <ReportModal
          opponentName={matchInfo.opponentName}
          isBotMatch={!isOnlineMatch}
          hasReported={hasReportedMatch}
          reportFeedback={reportFeedback}
          onSubmit={(reason, details) => {
            const targetRoomId = replayState.roomId || matchInfo.roomId;
            if (gameState === 'match') {
              engine?.network.sendReport(reason, details, targetRoomId);
            } else {
              engine?.network.sendReplayReport(targetRoomId, reason, details);
            }
          }}
          onClose={() => {
            setReportModalOpen(false);
            setReportFeedback(null);
          }}
        />
      )}

      {mailboxOpen && (gameState === 'menu' || gameState === 'lobby') && (
        <LobbyMailboxModal
          items={mailboxItems}
          onClose={() => setMailboxOpen(false)}
        />
      )}

      <RankingModal
        isOpen={rankingOpen}
        initialTab={rankingTab}
        profile={rankProfile}
        leaderboard={leaderboardEntries}
        totalPlayers={leaderboardTotalPlayers}
        selfPosition={leaderboardSelfPosition}
        onRefresh={onRefreshRanking}
        onClose={() => setRankingOpen(false)}
      />
    </>
  );
};
