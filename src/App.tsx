import React, { useEffect, useRef, useState } from 'react';
import { GameEngine } from './game/gameEngine';
import { MainMenu } from './components/MainMenu';
import { GameHud } from './components/GameHud';
import { MobileControls } from './components/MobileControls';
import { GameModalsAndOverlays } from './components/GameModalsAndOverlays';
import { useGameInput } from './hooks/useGameInput';
import { useGameStateSync } from './hooks/useGameStateSync';
import { useRejectionLogsListener } from './hooks/useRejectionLogsListener';
import { requestGameFullscreen } from './utils/fullscreen';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [activeShop, setActiveShop] = useState<'item_shop' | 'upgrade_shop' | null>(null);
  const [banModalOpen, setBanModalOpen] = useState(false);
  const [banReason, setBanReason] = useState('Scaffold / Rotação impossível detectada');
  const [banVL, setBanVL] = useState(8.0);
  const [logsModalOpen, setLogsModalOpen] = useState(false);
  const [mobileSneaking, setMobileSneaking] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<{ status: string; message: string; alreadyReported?: boolean; suspicionDetected?: boolean; suspicionLevel?: string } | null>(null);
  const [mailboxOpen, setMailboxOpen] = useState(false);
  const [rankingOpen, setRankingOpen] = useState(false);
  const [rankingTab, setRankingTab] = useState<'ranks' | 'leaderboard'>('ranks');

  const {
    gameState,
    health,
    resources,
    matchInfo,
    hotbar,
    selectedSlot,
    setSelectedSlot,
    inQueue,
    queueStatus,
    isMobile,
    freeCamEnabled,
    hurtActive,
    shieldActive,
    isRespawning,
    respawnRemainingMs,
    replayState,
    replayWatchedOnce,
    replayLoading,
    setReplayLoading,
    replayError,
    setReplayError,
    hasReportedMatch,
    mailboxItems,
    mailboxUnreadCount,
    rankProfile,
    leaderboardEntries,
    leaderboardTotalPlayers,
    leaderboardSelfPosition,
    lastMatchResult,
  } = useGameStateSync({
    canvasRef,
    engineRef,
    setActiveShop,
    setReportModalOpen,
    setReportFeedback,
    setBanReason,
    setBanVL,
    setBanModalOpen,
  });

  const { rejectionCount } = useRejectionLogsListener(setLogsModalOpen);
  useGameInput({
    engineRef,
    canvasRef,
    activeShop,
    setActiveShop,
    setSelectedSlot,
    modalOpen: reportModalOpen || banModalOpen || logsModalOpen || mailboxOpen || rankingOpen,
  });

  useEffect(() => {
    if (isRespawning || gameState === 'menu' || gameState === 'ended' || gameState === 'replay') {
      setMobileSneaking(false);
      engineRef.current?.player.setSneak(false);
    }
    if (gameState !== 'menu' && gameState !== 'lobby') {
      setMailboxOpen(false);
    }
    if (gameState === 'match') {
      setRankingOpen(false);
    }
    if (activeShop || banModalOpen || logsModalOpen || reportModalOpen || mailboxOpen || rankingOpen || isRespawning || gameState === 'menu' || gameState === 'ended' || gameState === 'replay') {
      engineRef.current?.interaction.stopBreak();
      engineRef.current?.interaction.stopPlace();
    }
  }, [isRespawning, gameState, activeShop, banModalOpen, logsModalOpen, reportModalOpen, mailboxOpen, rankingOpen]);

  const handleCanvasMouseDown = () => {
    const engine = engineRef.current;
    if (!engine || activeShop || gameState === 'menu' || gameState === 'ended' || gameState === 'replay' || banModalOpen || logsModalOpen || reportModalOpen || mailboxOpen || rankingOpen) return;
    if (!isMobile && document.pointerLockElement !== canvasRef.current) {
      try { canvasRef.current?.requestPointerLock?.()?.catch?.(() => {}); } catch {}
    }
  };

  const handleCanvasTouchStart = () => {
    if (isMobile && (gameState === 'lobby' || gameState === 'match')) {
      requestGameFullscreen();
    }
  };

  const handleCanvasMouseUp = () => {};

  const showMobileControls =
    isMobile &&
    (gameState === 'match' || gameState === 'lobby') &&
    !activeShop &&
    !banModalOpen &&
    !logsModalOpen &&
    !reportModalOpen &&
    !mailboxOpen &&
    !rankingOpen;

  const mailboxAnalyzingCount = mailboxItems.filter(
    (item) => item.status === 'analyzing' || item.status === 'monitoring'
  ).length;

  const getSavedPlayerName = () => {
    try {
      return localStorage.getItem('bw_player_name') || 'Jogador';
    } catch {
      return 'Jogador';
    }
  };

  const handleRefreshRanking = () => {
    engineRef.current?.network.requestRanking(getSavedPlayerName());
  };

  const handleOpenRanking = (tab: 'ranks' | 'leaderboard' = 'ranks') => {
    document.exitPointerLock?.();
    engineRef.current?.interaction.stopBreak();
    engineRef.current?.interaction.stopPlace();
    engineRef.current?.player.clearInputs();
    engineRef.current?.network.requestRanking(getSavedPlayerName());
    setRankingTab(tab);
    setRankingOpen(true);
  };

  const handleOpenMailbox = () => {
    document.exitPointerLock?.();
    engineRef.current?.interaction.stopBreak();
    engineRef.current?.interaction.stopPlace();
    engineRef.current?.player.clearInputs();
    engineRef.current?.network.requestMailbox();
    engineRef.current?.network.markMailboxRead();
    setMailboxOpen(true);
  };

  return (
    <div className="fixed inset-0 w-full h-full overflow-hidden bg-neutral-950 font-sans select-none">
      <canvas
        ref={canvasRef}
        id="game-canvas"
        onMouseDown={handleCanvasMouseDown}
        onMouseUp={handleCanvasMouseUp}
        onTouchStart={handleCanvasTouchStart}
        onContextMenu={(e) => e.preventDefault()}
        className="w-full h-full block cursor-crosshair"
      />

      {gameState === 'menu' && (
        <MainMenu
          engine={engineRef.current}
          onEnter={() => {
            if (isMobile) requestGameFullscreen();
            engineRef.current?.enterLobby();
          }}
          onPlay1v1={(playerName) => {
            if (isMobile) requestGameFullscreen();
            engineRef.current?.network.joinQueue(playerName);
          }}
          onPlayBot={() => {
            if (isMobile) requestGameFullscreen();
            engineRef.current?.startMatch(`practice_${Date.now()}`, 'red', 'Alex (Bot)');
          }}
          mailboxUnreadCount={mailboxUnreadCount}
          mailboxAnalyzingCount={mailboxAnalyzingCount}
          onOpenMailbox={handleOpenMailbox}
          rankProfile={rankProfile}
          selfRankPosition={leaderboardSelfPosition}
          onOpenRanking={handleOpenRanking}
        />
      )}

      {(gameState === 'match' || gameState === 'lobby') && (
        <GameHud
          health={health}
          resources={resources}
          hotbar={hotbar}
          selectedSlot={selectedSlot}
          matchInfo={matchInfo}
          state={gameState}
          freeCamEnabled={freeCamEnabled}
          hurtActive={hurtActive}
          shieldActive={shieldActive}
          isRespawning={isRespawning}
          onExitFreeCam={() => {
            engineRef.current?.player.setFreeCam(false);
            engineRef.current?.onSyncUI?.();
          }}
          onSelectSlot={(slot) => {
            if (engineRef.current) engineRef.current.selectedSlot = slot;
            setSelectedSlot(slot);
          }}
          onOpenReport={() => {
            engineRef.current?.interaction.stopBreak();
            engineRef.current?.interaction.stopPlace();
            engineRef.current?.player.clearInputs();
            setReportFeedback(null);
            setReportModalOpen(true);
          }}
          mailboxUnreadCount={mailboxUnreadCount}
          mailboxAnalyzingCount={mailboxAnalyzingCount}
          onOpenMailbox={handleOpenMailbox}
          isMobile={isMobile}
        />
      )}

      {showMobileControls && (
        <MobileControls
          gameState={gameState}
          isSpectating={isRespawning}
          sneaking={mobileSneaking}
          onSneakToggle={() => {
            setMobileSneaking((prev) => {
              const next = !prev;
              engineRef.current?.player.setSneak(next);
              return next;
            });
          }}
          onMove={(x, y) => engineRef.current?.player.setMoveInput(x, y)}
          onLook={(dx, dy) => engineRef.current?.player.applyTouchLook(dx, dy)}
          onJump={(jumping) => engineRef.current?.player.setJump(jumping)}
          onAttack={() => {
            if (engineRef.current?.aimbot.aimbotEnabled) {
              engineRef.current.aimbot.onAttackPulse(engineRef.current, true);
            }
            engineRef.current?.interaction.handleAttackOrBreak();
          }}
          onAttackStart={() => {
            if (engineRef.current?.aimbot.aimbotEnabled) {
              engineRef.current.aimbot.setAttackHeld(true);
              engineRef.current.aimbot.onAttackPulse(engineRef.current, true);
            }
            engineRef.current?.interaction.startBreak();
          }}
          onAttackEnd={() => {
            engineRef.current?.aimbot.setAttackHeld(false);
            engineRef.current?.interaction.stopBreak();
          }}
          onPlaceStart={() => engineRef.current?.interaction.startPlace()}
          onPlaceEnd={() => engineRef.current?.interaction.stopPlace()}
          onInteract={() => engineRef.current?.interaction.handleAttackOrBreak()}
        />
      )}

      <GameModalsAndOverlays
        engine={engineRef.current}
        gameState={gameState}
        activeShop={activeShop}
        setActiveShop={setActiveShop}
        resources={resources}
        hotbar={hotbar}
        matchInfo={matchInfo}
        inQueue={inQueue}
        queueStatus={queueStatus}
        isRespawning={isRespawning}
        respawnRemainingMs={respawnRemainingMs}
        replayState={replayState}
        replayWatchedOnce={replayWatchedOnce}
        replayLoading={replayLoading}
        setReplayLoading={setReplayLoading}
        replayError={replayError}
        setReplayError={setReplayError}
        hasReportedMatch={hasReportedMatch}
        banModalOpen={banModalOpen}
        setBanModalOpen={setBanModalOpen}
        banReason={banReason}
        setBanReason={setBanReason}
        banVL={banVL}
        setBanVL={setBanVL}
        logsModalOpen={logsModalOpen}
        setLogsModalOpen={setLogsModalOpen}
        rejectionCount={rejectionCount}
        reportModalOpen={reportModalOpen}
        setReportModalOpen={setReportModalOpen}
        reportFeedback={reportFeedback}
        setReportFeedback={setReportFeedback}
        mailboxOpen={mailboxOpen}
        setMailboxOpen={setMailboxOpen}
        mailboxItems={mailboxItems}
        rankingOpen={rankingOpen}
        setRankingOpen={setRankingOpen}
        rankingTab={rankingTab}
        rankProfile={rankProfile}
        leaderboardEntries={leaderboardEntries}
        leaderboardTotalPlayers={leaderboardTotalPlayers}
        leaderboardSelfPosition={leaderboardSelfPosition}
        lastMatchResult={lastMatchResult}
        fallbackStats={gameState === 'ended' ? engineRef.current?.match.getFinalStatsSnapshot() ?? null : null}
        onOpenRanking={handleOpenRanking}
        onRefreshRanking={handleRefreshRanking}
      />
    </div>
  );
}
