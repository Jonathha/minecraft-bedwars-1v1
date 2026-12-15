import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  ChevronRight,
  Compass,
  Gamepad2,
  RotateCcw,
  SlidersHorizontal,
  Swords,
  Trophy,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameEngine } from '../game/gameEngine';
import type { RenderQuality } from '../game/graphics/textures';
import { sounds } from '../game/audio/soundManager';
import { MailboxButton } from './MailboxButton';
import { getRankProgress, PlayerRankProfile } from '../types/ranking';
import { RankEmblem, RankStarTrack } from './RankEmblem';

interface MainMenuProps {
  engine: GameEngine | null;
  onEnter: () => void;
  onPlay1v1: (playerName: string) => void;
  onPlayBot: () => void;
  mailboxUnreadCount?: number;
  mailboxAnalyzingCount?: number;
  onOpenMailbox?: () => void;
  rankProfile?: PlayerRankProfile;
  selfRankPosition?: number | null;
  onOpenRanking?: (tab?: 'ranks' | 'leaderboard') => void;
}

type MenuView = 'home' | 'options' | 'controls';

const BedEmblem: React.FC = () => (
  <svg
    viewBox="0 0 36 36"
    className="w-10 h-10 shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
    aria-hidden="true"
  >
    {/* Voxel Bed + Crossed Blade Crest */}
    <rect x="3" y="19" width="30" height="9" rx="1" fill="#78350f" />
    <rect x="4" y="14" width="9" height="7" rx="1" fill="#f8fafc" />
    <rect x="13" y="14" width="19" height="7" rx="1" fill="#dc2626" />
    <rect x="13" y="14" width="19" height="2.5" fill="#f87171" />
    <rect x="4" y="28" width="4" height="4" fill="#451a03" />
    <rect x="28" y="28" width="4" height="4" fill="#451a03" />
    {/* Diamond blade */}
    <path d="M24 3L31 3L31 10L21 20L16 15Z" fill="#38bdf8" stroke="#090d16" strokeWidth="1.4" />
    <path d="M14 17L19 22" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="square" />
  </svg>
);

const KeyCap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded bg-stone-800/95 border border-stone-600/80 text-stone-100 font-mono text-[11px] font-semibold shadow-[inset_0_-2px_0_rgba(0,0,0,0.45)] whitespace-nowrap">
    {children}
  </kbd>
);

export const MainMenu: React.FC<MainMenuProps> = ({
  engine,
  onEnter,
  onPlay1v1,
  onPlayBot,
  mailboxUnreadCount = 0,
  mailboxAnalyzingCount = 0,
  onOpenMailbox,
  rankProfile,
  selfRankPosition,
  onOpenRanking,
}) => {
  const [view, setView] = useState<MenuView>('home');
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('bw_player_name') || 'Jogador';
    } catch {
      return 'Jogador';
    }
  });

  const [fov, setFov] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('bw_fov'));
      return Number.isFinite(v) && v >= 60 && v <= 110 ? v : 75;
    } catch {
      return 75;
    }
  });

  const [sensitivity, setSensitivity] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('bw_sensitivity'));
      return Number.isFinite(v) && v >= 0.3 && v <= 3.0 ? v : 1.0;
    } catch {
      return 1.0;
    }
  });

  const [quality, setQuality] = useState<RenderQuality>(() => {
    try {
      const saved = localStorage.getItem('bw_quality');
      return saved === 'balanced' || saved === 'medium' || saved === 'high' ? saved : 'high';
    } catch {
      return 'high';
    }
  });

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => sounds.isEnabled());

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && view !== 'home') {
        sounds.playClick();
        setView('home');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [view]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!engine || window.innerWidth === 0 || window.innerHeight === 0) return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      engine.setMenuPointer(nx, ny);
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [engine]);

  const resolvedName = playerName.trim() || 'Jogador';

  const handleNameChange = (val: string) => {
    const next = val.slice(0, 20);
    setPlayerName(next);
    try {
      localStorage.setItem('bw_player_name', next.trim() || 'Jogador');
    } catch {}
  };

  const handleFovChange = (nextFov: number) => {
    setFov(nextFov);
    engine?.setFov(nextFov);
  };

  const handleSensChange = (nextSens: number) => {
    setSensitivity(nextSens);
    engine?.setSensitivity(nextSens);
  };

  const handleQualityChange = (nextQuality: RenderQuality) => {
    sounds.playClick();
    setQuality(nextQuality);
    engine?.setQuality(nextQuality);
  };

  const handleToggleSound = () => {
    const next = sounds.toggleMute();
    setSoundEnabled(next);
    try {
      localStorage.setItem('bw_sound', next ? 'on' : 'off');
    } catch {}
    if (next) sounds.playClick();
  };

  const handleResetDefaults = () => {
    setFov(75);
    setSensitivity(1.0);
    setQuality('high');
    engine?.setFov(75);
    engine?.setSensitivity(1.0);
    engine?.setQuality('high');
    if (!sounds.isEnabled()) {
      sounds.toggleMute();
      setSoundEnabled(true);
    }
    try {
      localStorage.setItem('bw_sound', 'on');
    } catch {}
    sounds.playClick();
  };

  const switchView = (next: MenuView) => {
    sounds.playClick();
    setView(next);
  };

  return (
    <div className="absolute inset-0 z-10 pointer-events-none select-none font-sans overflow-y-auto overflow-x-hidden">
      {/* Directional twilight scrim leaving the 3D BedWars island duel clear on the right */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none bg-gradient-to-b from-[#060913]/65 via-[#060913]/58 to-[#060913]/88 md:bg-gradient-to-r md:from-[#060913]/92 md:via-[#060913]/55 md:to-transparent"
      />

      <div className="relative min-h-full w-full flex flex-col justify-between px-4 py-5 pb-20 sm:px-10 sm:py-8 md:px-14 md:py-10">
        {/* Top breathing margin */}
        <div className="h-2 sm:h-2" />

        {/* Left Open Command Stack */}
        <div className="w-full max-w-[420px] mx-auto md:mx-0 pointer-events-auto animate-menu-reveal">
          {/* Monumental Title Block */}
          <div className="mb-7">
            <div className="flex items-center gap-3.5 mb-2.5">
              <BedEmblem />
              <h1
                className="font-display font-extrabold tracking-tight text-white leading-none drop-shadow-[0_4px_14px_rgba(0,0,0,0.85)]"
                style={{ fontSize: 'clamp(2.85rem, 5vw, 4.1rem)', textWrap: 'balance' }}
              >
                BEDWARS <span className="text-amber-400">1v1</span>
              </h1>
            </div>
            <div className="h-[2px] w-20 bg-gradient-to-r from-amber-400 to-transparent mb-3" />
            <p className="text-sm text-slate-300 leading-relaxed max-w-[36ch] drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
              Construa pontes no vazio, defenda sua cama e conquiste os geradores da ilha central.
            </p>
          </div>

          {view === 'home' && (
            <div className="space-y-3.5 animate-panel-in">
              {/* Nickname Profile Bar */}
              <div className="relative flex items-center bg-[#090e1a]/75 backdrop-blur-sm border border-white/12 border-b-2 border-b-white/20 focus-within:border-amber-400/80 rounded-md transition-colors duration-150">
                <User className="w-4 h-4 text-slate-400 ml-3.5 shrink-0 pointer-events-none" />
                <label htmlFor="input-player-name" className="sr-only">
                  Apelido na partida
                </label>
                <input
                  id="input-player-name"
                  type="text"
                  value={playerName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      sounds.playClick();
                      onPlay1v1(resolvedName);
                    }
                  }}
                  placeholder="Seu apelido"
                  maxLength={20}
                  className="w-full min-h-[44px] px-3 bg-transparent text-sm font-semibold text-white placeholder:text-slate-500 focus:outline-none"
                />
                <span className="pr-3.5 text-[11px] font-medium text-slate-400 whitespace-nowrap shrink-0">
                  Apelido
                </span>
              </div>

              {/* Primary Tactile Voxel-Bevel CTA */}
              <button
                id="btn-play-1v1"
                onClick={() => {
                  sounds.playClick();
                  onPlay1v1(resolvedName);
                }}
                className="group w-full min-h-[56px] px-5 py-3 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 border-t border-emerald-200/70 border-b-4 border-b-emerald-800 active:border-b-0 active:translate-y-[3px] shadow-[0_14px_34px_rgba(16,185,129,0.28)] transition-all duration-150 cursor-pointer flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Swords className="w-5 h-5 shrink-0 text-slate-950 transition-transform duration-150 group-hover:scale-110" />
                  <span className="flex flex-col items-start text-left min-w-0">
                    <span className="text-[16px] font-extrabold tracking-tight leading-tight whitespace-nowrap">
                      Jogar 1v1
                    </span>
                    <span className="text-xs text-emerald-950/85 font-semibold truncate max-w-full">
                      Duelo competitivo ou Bot automático
                    </span>
                  </span>
                </span>
                <ChevronRight className="w-5 h-5 shrink-0 text-slate-950 transition-transform duration-150 group-hover:translate-x-0.5" />
              </button>

              {/* Secondary Beveled Mode Row */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  id="btn-play-bot"
                  onClick={() => {
                    sounds.playClick();
                    onPlayBot();
                  }}
                  className="min-h-[46px] px-3.5 py-2.5 rounded-md bg-[#0d1424]/85 hover:bg-[#141f36]/95 text-slate-100 border border-white/12 border-b-[3px] border-b-black/90 active:border-b active:translate-y-[2px] transition-all duration-150 cursor-pointer flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <Bot className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Treino vs Bot</span>
                </button>

                <button
                  id="btn-enter-lobby"
                  onClick={() => {
                    sounds.playClick();
                    onEnter();
                  }}
                  className="min-h-[46px] px-3.5 py-2.5 rounded-md bg-[#0d1424]/85 hover:bg-[#141f36]/95 text-slate-100 border border-white/12 border-b-[3px] border-b-black/90 active:border-b active:translate-y-[2px] transition-all duration-150 cursor-pointer flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  <Compass className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>Explorar Lobby</span>
                </button>
              </div>

              {/* Rank Preview Strip (opens 5-Patentes & Top Leaderboard) */}
              {onOpenRanking && (() => {
                const progress = getRankProgress(rankProfile?.totalStars ?? 0);
                return (
                  <button
                    id="btn-open-ranking-card"
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      onOpenRanking('ranks');
                    }}
                    className="w-full text-left rounded-lg bg-[#090e1a]/82 hover:bg-[#10192e]/90 border border-white/12 hover:border-amber-400/45 px-3.5 py-2.5 transition-all duration-150 cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <RankEmblem tierId={progress.tier.id} size="md" animated />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-display text-base sm:text-lg font-extrabold tracking-tight leading-none ${progress.tier.badgeTextColor}`}>
                            {progress.tier.name}
                          </span>
                          <span className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                            {progress.totalStars} ★{selfRankPosition ? ` · #${selfRankPosition}` : ''}
                          </span>
                        </div>
                        <div className="mt-1">
                          <RankStarTrack
                            starsInTier={progress.starsInTier}
                            starsNeededInTier={progress.starsNeededInTier}
                            accentColor={progress.tier.primaryColor}
                            compact
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 whitespace-nowrap shrink-0">
                      <span>Patentes</span>
                      <ChevronRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </div>
                  </button>
                );
              })()}

              {/* Clean Unboxed Utility Links */}
              <div className="pt-1 flex items-center flex-wrap gap-x-5 gap-y-1">
                {onOpenRanking && (
                  <button
                    id="btn-top-players"
                    onClick={() => {
                      sounds.playClick();
                      onOpenRanking('leaderboard');
                    }}
                    className="min-h-[40px] inline-flex items-center gap-2 text-[13px] font-semibold text-amber-300 hover:text-amber-200 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded px-1"
                  >
                    <Trophy className="w-4 h-4 text-amber-400" />
                    <span className="hover:underline underline-offset-4">Top Estrelas</span>
                  </button>
                )}

                <button
                  id="btn-options"
                  onClick={() => switchView('options')}
                  className="min-h-[40px] inline-flex items-center gap-2 text-[13px] font-semibold text-slate-300 hover:text-white transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded px-1"
                >
                  <SlidersHorizontal className="w-4 h-4 text-slate-400" />
                  <span className="hover:underline underline-offset-4">Opções</span>
                </button>

                <button
                  id="btn-controls"
                  onClick={() => switchView('controls')}
                  className="min-h-[40px] inline-flex items-center gap-2 text-[13px] font-semibold text-slate-300 hover:text-white transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded px-1"
                >
                  <Gamepad2 className="w-4 h-4 text-slate-400" />
                  <span className="hover:underline underline-offset-4">Controles</span>
                </button>
              </div>
            </div>
          )}

          {view === 'options' && (
            <div className="rounded-lg bg-[#080d1a]/90 backdrop-blur-md border border-white/12 shadow-[0_24px_60px_rgba(0,0,0,0.65)] p-5 space-y-4 animate-panel-in">
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <button
                  id="btn-options-back"
                  onClick={() => switchView('home')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer min-h-[36px] px-2 -ml-2 rounded hover:bg-white/6"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar</span>
                </button>
                <h2 className="text-sm font-bold text-white">Opções de Jogo</h2>
                <button
                  id="btn-options-reset"
                  onClick={handleResetDefaults}
                  title="Restaurar padrões"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors cursor-pointer min-h-[36px] px-2 -mr-2 rounded hover:bg-white/6"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Padrão</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-100">Áudio e Efeitos</div>
                  <div className="text-xs text-slate-400">Sons de clique, blocos e combate</div>
                </div>
                <button
                  id="btn-toggle-sound"
                  onClick={handleToggleSound}
                  className={`min-h-[40px] px-3.5 rounded-md border text-xs font-semibold transition-all duration-150 cursor-pointer inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                    soundEnabled
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-slate-900 border-white/12 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  <span>{soundEnabled ? 'Ativado' : 'Silenciado'}</span>
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <label htmlFor="slider-fov" className="font-medium text-slate-100">
                    Campo de Visão (FOV)
                  </label>
                  <span className="font-mono tabular-nums text-xs font-semibold text-amber-400">
                    {fov}°
                  </span>
                </div>
                <input
                  id="slider-fov"
                  type="range"
                  min={65}
                  max={105}
                  step={1}
                  value={fov}
                  onChange={(e) => handleFovChange(Number(e.target.value))}
                  className="w-full bw-slider"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-sm mb-1.5">
                  <label htmlFor="slider-sensitivity" className="font-medium text-slate-100">
                    Sensibilidade do Mouse
                  </label>
                  <span className="font-mono tabular-nums text-xs font-semibold text-amber-400">
                    {sensitivity.toFixed(1)}x
                  </span>
                </div>
                <input
                  id="slider-sensitivity"
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.1}
                  value={sensitivity}
                  onChange={(e) => handleSensChange(Number(e.target.value))}
                  className="w-full bw-slider"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 pt-1">
                <div>
                  <div className="text-sm font-medium text-slate-100">Qualidade Gráfica</div>
                  <div className="text-xs text-slate-400">Normal (leve), Médio (PC/celular nítido) ou Full (sombras e realismo)</div>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-md border border-white/10 shrink-0 self-start sm:self-auto">
                  <button
                    id="btn-quality-balanced"
                    onClick={() => handleQualityChange('balanced')}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      quality === 'balanced'
                        ? 'bg-slate-700 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Normal
                  </button>
                  <button
                    id="btn-quality-medium"
                    onClick={() => handleQualityChange('medium')}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      quality === 'medium'
                        ? 'bg-sky-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Médio
                  </button>
                  <button
                    id="btn-quality-high"
                    onClick={() => handleQualityChange('high')}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      quality === 'high'
                        ? 'bg-emerald-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Full
                  </button>
                </div>
              </div>
            </div>
          )}

          {view === 'controls' && (
            <div className="rounded-lg bg-[#080d1a]/90 backdrop-blur-md border border-white/12 shadow-[0_24px_60px_rgba(0,0,0,0.65)] p-5 space-y-3.5 animate-panel-in">
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <button
                  id="btn-controls-back"
                  onClick={() => switchView('home')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer min-h-[36px] px-2 -ml-2 rounded hover:bg-white/6"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar</span>
                </button>
                <h2 className="text-sm font-bold text-white">Controles e Objetivo</h2>
                <span className="w-12" aria-hidden="true" />
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-300">Movimentação</span>
                  <div className="flex items-center gap-1">
                    <KeyCap>W</KeyCap>
                    <KeyCap>A</KeyCap>
                    <KeyCap>S</KeyCap>
                    <KeyCap>D</KeyCap>
                  </div>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-white/6">
                  <span className="text-slate-300">Pular / Agachar na borda</span>
                  <div className="flex items-center gap-1.5">
                    <KeyCap>Espaço</KeyCap>
                    <KeyCap>Shift</KeyCap>
                  </div>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-white/6">
                  <span className="text-slate-300">Atacar e quebrar blocos</span>
                  <KeyCap>Clique Esq.</KeyCap>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-white/6">
                  <span className="text-slate-300">Colocar blocos / Usar item</span>
                  <div className="flex items-center gap-1.5">
                    <KeyCap>Clique Dir.</KeyCap>
                    <KeyCap>E</KeyCap>
                  </div>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-white/6">
                  <span className="text-slate-300">Selecionar item na hotbar</span>
                  <div className="flex items-center gap-1.5">
                    <KeyCap>1–9</KeyCap>
                    <KeyCap>Scroll</KeyCap>
                  </div>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-white/6">
                  <span className="text-slate-300">Câmera Livre (FreeCam)</span>
                  <KeyCap>V</KeyCap>
                </div>
              </div>

              <p className="pt-2 border-t border-white/10 text-xs text-slate-400 leading-relaxed">
                No 1v1, colete ferro, ouro, diamante e esmeralda nos geradores, compre melhorias nos NPCs da base e destrua a cama adversária antes de eliminar o oponente.
              </p>
            </div>
          )}
        </div>

        {/* Quiet Bottom Controls Bar */}
        <div className="hidden md:flex items-center gap-3 text-xs text-slate-300/80 pointer-events-none">
          <span>WASD Mover</span>
          <span aria-hidden="true">·</span>
          <span>Espaço Pular</span>
          <span aria-hidden="true">·</span>
          <span>Shift Agachar</span>
          <span aria-hidden="true">·</span>
          <span>Clique Esq Quebrar / Atacar</span>
          <span aria-hidden="true">·</span>
          <span>Clique Dir Construir</span>
        </div>
      </div>

      {onOpenMailbox && (
        <MailboxButton
          placement="menu"
          unreadCount={mailboxUnreadCount}
          analyzingCount={mailboxAnalyzingCount}
          onClick={() => {
            sounds.playClick();
            onOpenMailbox();
          }}
        />
      )}
    </div>
  );
};
