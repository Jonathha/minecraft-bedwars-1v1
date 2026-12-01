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
import { MatchInfo, ResourceCounts, HotbarItem, GameState } from '../types/game';
import type { QueueStatusPayload } from '../game/network/networkTypes';
import type { ReplayUiState } from '../types/replay';
import type { MailboxReportItem } from '../types/mailbox';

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
  reportFeedback: { status: string; message: string; alreadyReported?: boolean } | null;
  setReportFeedback: (feedback: { status: string; message: string; alreadyReported?: boolean } | null) => void;
  mailboxOpen: boolean;
  setMailboxOpen: (open: boolean) => void;
  mailboxItems: MailboxReportItem[];
}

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
}) => {
  const isOnlineMatch =
    Boolean(matchInfo.roomId) &&
    !matchInfo.roomId.startsWith('practice_') &&
    !matchInfo.roomId.startsWith('test_arena_');

  const handleWatchReplay = () => {
    if (!engine || !isOnlineMatch) return;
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
      {activeShop && (
        <ShopModal
          type={activeShop}
          resources={resources}
          hotbar={hotbar}
          myTeam={matchInfo.myTeam}
          onClose={() => setActiveShop(null)}
          onBuyItem={(item) => engine?.buyItem(item, matchInfo.myTeam) ?? false}
          onBuyUpgrade={(upgrade) => engine?.buyUpgrade(upgrade) ?? false}
        />
      )}

      {gameState === 'replay' && engine && (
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
        onCancelQueue={() => engine?.network.leaveQueue()}
        onReturnToLobby={() => engine?.enterLobby()}
        onWatchReplay={handleWatchReplay}
        onOpenReport={handleOpenReport}
      />

      <AntiCheatTestPanel
        engine={engine}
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

      <AntiCheatLogsButton rejectionCount={rejectionCount} onOpen={() => setLogsModalOpen(true)} />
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
    </>
  );
};
