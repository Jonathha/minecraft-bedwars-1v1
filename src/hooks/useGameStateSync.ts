import { useState, useCallback, useEffect, useRef, RefObject, MutableRefObject } from 'react';
import { GameEngine } from '../game/gameEngine';
import { GameState, HotbarItem, MatchInfo, ResourceCounts } from '../types/game';
import type { QueueStatusPayload } from '../game/network/networkTypes';
import type { ReplayUiState } from '../types/replay';
import type { MailboxReportItem } from '../types/mailbox';
import type { LeaderboardEntry, MatchPerformanceStats, MatchRankResult, PlayerRankProfile } from '../types/ranking';
import { getRankProgress } from '../types/ranking';
import { hasShopsOnMap } from '../shared/arenaMaps';

interface UseGameStateSyncParams {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  engineRef: MutableRefObject<GameEngine | null>;
  setActiveShop: (shop: 'item_shop' | 'upgrade_shop' | null) => void;
  setReportModalOpen: (open: boolean) => void;
  setReportFeedback: (feedback: { status: string; message: string; alreadyReported?: boolean; suspicionDetected?: boolean; suspicionLevel?: string } | null) => void;
  setBanReason: (reason: string) => void;
  setBanVL: (vl: number) => void;
  setBanModalOpen: (open: boolean) => void;
}

export function useGameStateSync({
  canvasRef,
  engineRef,
  setActiveShop,
  setReportModalOpen,
  setReportFeedback,
  setBanReason,
  setBanVL,
  setBanModalOpen,
}: UseGameStateSyncParams) {
  const [gameState, setGameState] = useState<GameState>('menu');
  const [health, setHealth] = useState(20);
  const [resources, setResources] = useState<ResourceCounts>({ iron: 18, gold: 4, diamond: 0, emerald: 0 });
  const [matchInfo, setMatchInfo] = useState<MatchInfo>({
    roomId: 'test_match', myTeam: 'red', opponentName: 'Bot Azul',
    redBed: true, blueBed: true, redAlive: true, blueAlive: true
  });
  const [hotbar, setHotbar] = useState<(HotbarItem | null)[]>([]);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [queueStatus, setQueueStatus] = useState<QueueStatusPayload>({ inQueue: false });
  const [isMobile, setIsMobile] = useState(false);
  const [freeCamEnabled, setFreeCamEnabled] = useState(false);
  const [hurtActive, setHurtActive] = useState(false);
  const [shieldActive, setShieldActive] = useState(false);
  const [isRespawning, setIsRespawning] = useState(false);
  const [respawnRemainingMs, setRespawnRemainingMs] = useState(0);
  const [replayState, setReplayState] = useState<ReplayUiState>({
    active: false,
    roomId: '',
    isPlaying: false,
    playbackMs: 0,
    durationMs: 0,
    finalKillAtMs: 0,
    speed: 1,
    cameraMode: 'killer',
    focusedPlayerName: '',
    killerName: '',
    victimName: '',
  });
  const [replayWatchedOnce, setReplayWatchedOnce] = useState(false);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [hasReportedMatch, setHasReportedMatch] = useState(false);
  const [mailboxItems, setMailboxItems] = useState<MailboxReportItem[]>([]);
  const [mailboxUnreadCount, setMailboxUnreadCount] = useState(0);
  const [rankProfile, setRankProfile] = useState<PlayerRankProfile>({
    clientId: 'local',
    name: 'Jogador',
    totalStars: 0,
    wins: 0,
    losses: 0,
    bedsBroken: 0,
    kills: 0,
    deaths: 0,
    currentStreak: 0,
    bestStreak: 0,
    updatedAt: 0,
  });
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [leaderboardTotalPlayers, setLeaderboardTotalPlayers] = useState(0);
  const [leaderboardSelfPosition, setLeaderboardSelfPosition] = useState<number | null>(null);
  const [lastMatchResult, setLastMatchResult] = useState<MatchRankResult | null>(null);
  const rankProfileRef = useRef(rankProfile);
  rankProfileRef.current = rankProfile;

  const lastSyncRef = useRef({
    state: '' as string,
    health: -1,
    iron: -1,
    gold: -1,
    diamond: -1,
    emerald: -1,
    selectedSlot: -1,
    freeCam: false,
    hurt: false,
    shield: false,
    isRespawning: false,
    hotbarSig: '',
    matchSig: '',
    replaySig: '',
    replayWatched: false,
  });

  const syncUI = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.syncResourcesToHotbar();

    const last = lastSyncRef.current;
    const curState = engine.state;
    const curHealth = engine.match.health;
    const curInv = engine.inventory;
    const curSlot = engine.selectedSlot;
    const curFreeCam = engine.player.isFreeCamEnabled;
    const curHurt = performance.now() < engine.match.hurtFlashUntil;
    const curShield = engine.match.hasSpawnShield();
    const curRespawning = engine.match.isRespawning;
    const curHotbarSig = engine.hotbar.map(h => h ? `${h.id}:${h.count}:${h.blockType ?? ''}` : '').join('|');
    const mi = engine.match.matchInfo;
    const curMatchSig = `${mi.roomId}|${mi.myTeam}|${mi.mapId ?? ''}|${mi.redBed}|${mi.blueBed}|${mi.redAlive}|${mi.blueAlive}|${mi.winner ?? ''}`;

    if (last.state !== curState) {
      last.state = curState;
      setGameState(curState);
      if (curState === 'ended' || curState === 'menu' || curState === 'lobby' || curState === 'replay') {
        setActiveShop(null);
        setReportModalOpen(false);
      }
      if (curState === 'menu' || curState === 'lobby') {
        setReportFeedback(null);
        setHasReportedMatch(false);
        setReplayLoading(false);
        setReplayError(null);
        setReplayWatchedOnce(false);
        setLastMatchResult(null);
        engine.network.requestMailbox();
        let savedName = 'Jogador';
        try {
          savedName = localStorage.getItem('bw_player_name') || 'Jogador';
        } catch {}
        engine.network.requestRanking(savedName);
      }
      if (curState === 'match') {
        setReportFeedback(null);
        setHasReportedMatch(false);
        setReplayLoading(false);
        setReplayError(null);
        setReplayWatchedOnce(false);
        setLastMatchResult(null);
      }
    }
    if (last.health !== curHealth) { last.health = curHealth; setHealth(curHealth); }
    if (
      last.iron !== curInv.iron ||
      last.gold !== curInv.gold ||
      last.diamond !== curInv.diamond ||
      last.emerald !== curInv.emerald
    ) {
      last.iron = curInv.iron;
      last.gold = curInv.gold;
      last.diamond = curInv.diamond;
      last.emerald = curInv.emerald;
      setResources({ ...curInv });
    }
    if (last.matchSig !== curMatchSig) { last.matchSig = curMatchSig; setMatchInfo({ ...mi }); }
    if (last.hotbarSig !== curHotbarSig) { last.hotbarSig = curHotbarSig; setHotbar([...engine.hotbar]); }
    if (last.selectedSlot !== curSlot) { last.selectedSlot = curSlot; setSelectedSlot(curSlot); }
    if (last.freeCam !== curFreeCam) { last.freeCam = curFreeCam; setFreeCamEnabled(curFreeCam); }
    if (last.hurt !== curHurt) { last.hurt = curHurt; setHurtActive(curHurt); }
    if (last.shield !== curShield) { last.shield = curShield; setShieldActive(curShield); }
    if (last.isRespawning !== curRespawning) {
      last.isRespawning = curRespawning;
      setIsRespawning(curRespawning);
      if (curRespawning) {
        setActiveShop(null);
        setRespawnRemainingMs(Math.max(0, engine.match.respawnUntil - performance.now()));
      } else {
        setRespawnRemainingMs(0);
      }
    }

    const rUi = engine.replay.getUiState();
    const curReplaySig = `${rUi.active}|${rUi.roomId}|${rUi.isPlaying}|${Math.floor(rUi.playbackMs / 80)}|${rUi.speed}|${rUi.cameraMode}`;
    if (last.replaySig !== curReplaySig) {
      last.replaySig = curReplaySig;
      setReplayState(rUi);
    }
    if (last.replayWatched !== engine.replay.watchedOnce) {
      last.replayWatched = engine.replay.watchedOnce;
      setReplayWatchedOnce(engine.replay.watchedOnce);
    }
  }, [engineRef, setActiveShop, setReportModalOpen, setReportFeedback]);

  useEffect(() => {
    if (!isRespawning) return;
    const timer = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine || !engine.match.isRespawning) {
        setRespawnRemainingMs(0);
        return;
      }
      setRespawnRemainingMs(Math.max(0, engine.match.respawnUntil - performance.now()));
    }, 80);
    return () => clearInterval(timer);
  }, [isRespawning, engineRef]);

  useEffect(() => {
    const checkTouchDevice = () => {
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const mobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || coarse;
      setIsMobile(mobile);
      if (engineRef.current?.player) {
        engineRef.current.player.isMobileDevice = mobile;
      }
    };
    checkTouchDevice();
    window.addEventListener('resize', checkTouchDevice);

    if (!canvasRef.current) {
      return () => window.removeEventListener('resize', checkTouchDevice);
    }

    const engine = new GameEngine(canvasRef.current);
    engineRef.current = engine;
    {
      const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      engine.player.isMobileDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || coarse;
    }

    engine.onSyncUI = syncUI;
    engine.onOpenShop = (shopType) => {
      if (!hasShopsOnMap(engine.match.matchInfo.mapId)) return;
      document.exitPointerLock?.();
      setActiveShop(shopType);
    };

    engine.antiCheat.setCallbacks({
      onWarning: (msg) => console.warn(msg),
      onAction: (reason, vl) => {
        document.exitPointerLock?.();
        setBanReason(reason);
        setBanVL(vl);
        setBanModalOpen(true);
      }
    });

    engine.network.callbacks.onQueueStatus = (status) => {
      setQueueStatus(status);
    };

    engine.network.callbacks.onReportStatus = (data) => {
      setReportFeedback(data);
      if (data.alreadyReported || (data.status && data.status !== 'error')) {
        setHasReportedMatch(true);
      }
    };

    engine.network.callbacks.onReplayData = (_replay) => {
      // Sistema de replay desativado
      setReplayLoading(false);
    };

    engine.network.callbacks.onReplayError = (_message) => {
      setReplayLoading(false);
    };

    engine.network.callbacks.onMailboxData = (data) => {
      setMailboxItems(data.items);
      setMailboxUnreadCount(data.unreadCount);
    };

    engine.network.callbacks.onMailboxNotification = (report) => {
      setMailboxItems((prev) => {
        const filtered = prev.filter((item) => item.id !== report.id);
        return [report, ...filtered];
      });
      if (report.status !== 'analyzing' && !report.readByReporter) {
        setMailboxUnreadCount((c) => c + 1);
      }
    };

    engine.network.callbacks.onRankProfile = (data) => {
      if (data.profile) setRankProfile(data.profile);
      if (data.position !== undefined) setLeaderboardSelfPosition(data.position);
    };

    engine.network.callbacks.onRankLeaderboard = (data) => {
      setLeaderboardEntries(data.entries || []);
      setLeaderboardTotalPlayers(data.totalPlayers || 0);
      setLeaderboardSelfPosition(data.selfPosition ?? null);
      if (data.selfProfile) setRankProfile(data.selfProfile);
    };

    engine.network.callbacks.onMatchRankResult = (result) => {
      setLastMatchResult(result);
      if (result.profile) setRankProfile(result.profile);
      engine.network.requestRanking(result.profile?.name);
    };

    engine.onLocalMatchSummary = (summary: { roomId: string; won: boolean; reason?: string; stats: MatchPerformanceStats }) => {
      setLastMatchResult((prev) => {
        if (prev && prev.roomId === summary.roomId && prev.isRanked) {
          return prev;
        }
        const latestProfile = rankProfileRef.current;
        const currentStars = latestProfile?.totalStars ?? 0;
        const currentTierId = getRankProgress(currentStars).tier.id;
        return {
          roomId: summary.roomId,
          isRanked: false,
          won: summary.won,
          reason: summary.reason,
          oldStars: currentStars,
          newStars: currentStars,
          deltaStars: 0,
          oldTierId: currentTierId,
          newTierId: currentTierId,
          promoted: false,
          demoted: false,
          profile: latestProfile,
          stats: summary.stats,
        };
      });
    };

    let savedName = 'Jogador';
    try {
      savedName = localStorage.getItem('bw_player_name') || 'Jogador';
    } catch {}
    fetch(`/api/ranking?clientId=${encodeURIComponent(engine.network.getClientId())}&name=${encodeURIComponent(savedName)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (Array.isArray(data.entries)) setLeaderboardEntries(data.entries);
        if (typeof data.totalPlayers === 'number') setLeaderboardTotalPlayers(data.totalPlayers);
        if (data.selfPosition !== undefined) setLeaderboardSelfPosition(data.selfPosition);
        if (data.selfProfile) setRankProfile(data.selfProfile);
      })
      .catch(() => {});

    engine.network.callbacks.onAntiCheatBan = (reason, vl) => {
      document.exitPointerLock?.();
      setQueueStatus({ inQueue: false });
      setBanReason(reason);
      setBanVL(vl);
      setBanModalOpen(true);
      engine.enterLobby();
    };

    engine.network.callbacks.onAntiCheatKick = (reason) => {
      document.exitPointerLock?.();
      setQueueStatus({ inQueue: false });
      setBanReason(reason);
      setBanVL(5.0);
      setBanModalOpen(true);
      engine.enterLobby();
    };

    let fsTimerA: number | undefined;
    let fsTimerB: number | undefined;
    const handleResize = () => {
      engine.handleResize();
      requestAnimationFrame(() => engine.handleResize());
    };
    const handleFullscreenResize = () => {
      handleResize();
      window.clearTimeout(fsTimerA);
      window.clearTimeout(fsTimerB);
      fsTimerA = window.setTimeout(() => engine.handleResize(), 120);
      fsTimerB = window.setTimeout(() => engine.handleResize(), 320);
    };
    const resizeTarget = canvasRef.current?.parentElement || document.documentElement;
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => engine.handleResize())
      : null;
    resizeObserver?.observe(resizeTarget);

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleFullscreenResize);
    document.addEventListener('fullscreenchange', handleFullscreenResize);
    document.addEventListener('webkitfullscreenchange', handleFullscreenResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    engine.handleResize();

    engine.startMenu();
    setGameState('menu');
    setHotbar([...engine.hotbar]);

    return () => {
      window.clearTimeout(fsTimerA);
      window.clearTimeout(fsTimerB);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', checkTouchDevice);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleFullscreenResize);
      document.removeEventListener('fullscreenchange', handleFullscreenResize);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  return {
    gameState,
    setGameState,
    health,
    resources,
    matchInfo,
    hotbar,
    setHotbar,
    selectedSlot,
    setSelectedSlot,
    inQueue: queueStatus.inQueue,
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
    syncUI,
  };
}
