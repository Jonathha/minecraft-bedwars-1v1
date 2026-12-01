import React from 'react';
import { Play, Pause, RotateCcw, Crosshair, Flag, ArrowLeft, Eye } from 'lucide-react';
import type { ReplayCameraMode, ReplayUiState } from '../types/replay';

interface ReplayOverlayProps {
  replayState: ReplayUiState;
  hasReported: boolean;
  onTogglePlay: () => void;
  onRestart: (fromStart: boolean) => void;
  onJumpToKill: () => void;
  onSeek: (ms: number) => void;
  onChangeSpeed: (speed: 0.5 | 1 | 2) => void;
  onChangeCamera: (mode: ReplayCameraMode) => void;
  onOpenReport: () => void;
  onExit: () => void;
}

function formatReplayTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ReplayOverlay: React.FC<ReplayOverlayProps> = ({
  replayState,
  hasReported,
  onTogglePlay,
  onRestart,
  onJumpToKill,
  onSeek,
  onChangeSpeed,
  onChangeCamera,
  onOpenReport,
  onExit,
}) => {
  const {
    isPlaying,
    playbackMs,
    durationMs,
    finalKillAtMs,
    speed,
    cameraMode,
    focusedPlayerName,
  } = replayState;

  const safeDuration = Math.max(1, durationMs);
  const showJumpToKill = finalKillAtMs > 9000;

  return (
    <div id="replay-overlay" className="fixed inset-0 z-40 pointer-events-none select-none font-sans">
      {/* Mira central para mostrar exatamente para onde o jogador mirou */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
        <div className="relative w-5 h-5">
          <span className="absolute left-1/2 top-0.5 -translate-x-1/2 w-[2px] h-4 bg-white/90 shadow-[0_0_2px_rgba(0,0,0,0.95)]" />
          <span className="absolute top-1/2 left-0.5 -translate-y-1/2 h-[2px] w-4 bg-white/90 shadow-[0_0_2px_rgba(0,0,0,0.95)]" />
        </div>
      </div>

      {/* Barra superior */}
      <div className="fixed top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
        <button
          id="btn-replay-exit"
          type="button"
          onClick={onExit}
          className="pointer-events-auto min-h-[40px] px-3 py-2 rounded-lg bg-stone-950/85 hover:bg-stone-900 border border-white/15 text-stone-100 text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar</span>
        </button>

        <div className="pointer-events-auto px-3.5 py-2 rounded-lg bg-stone-950/85 border border-white/15 text-stone-100 flex items-center gap-3 shadow-lg max-w-[60vw]">
          <Eye className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="text-xs sm:text-sm font-semibold truncate">
            Replay · Câmera de <span className="text-amber-300">{focusedPlayerName}</span>
          </div>
          <div className="hidden sm:block text-xs text-stone-300 tabular-nums border-l border-white/15 pl-3">
            {formatReplayTime(playbackMs)} / {formatReplayTime(durationMs)}
          </div>
        </div>

        <button
          id="btn-replay-camera-toggle"
          type="button"
          onClick={() => onChangeCamera(cameraMode === 'killer' ? 'victim' : 'killer')}
          className="pointer-events-auto min-h-[40px] px-3 py-2 rounded-lg bg-stone-950/85 hover:bg-stone-900 border border-white/15 text-stone-100 text-xs sm:text-sm font-semibold flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
        >
          <Crosshair className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="hidden sm:inline">
            {cameraMode === 'killer' ? 'Câmera do Oponente' : 'Sua Câmera'}
          </span>
          <span className="sm:hidden">
            {cameraMode === 'killer' ? 'Oponente' : 'Você'}
          </span>
        </button>
      </div>

      {/* Barra inferior de controle */}
      <div className="fixed bottom-3 inset-x-3 flex justify-center pointer-events-none">
        <div className="pointer-events-auto w-full max-w-2xl bg-stone-950/88 backdrop-blur-md border border-white/15 rounded-xl p-3 shadow-2xl flex flex-col gap-2.5">
          <div className="flex items-center gap-3">
            <span className="text-[11px] sm:text-xs text-stone-300 tabular-nums w-11 text-right shrink-0">
              {formatReplayTime(playbackMs)}
            </span>
            <input
              id="replay-scrubber"
              type="range"
              min={0}
              max={safeDuration}
              step={50}
              value={Math.min(playbackMs, safeDuration)}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Linha do tempo do replay"
              className="w-full accent-amber-400 cursor-pointer h-2"
            />
            <span className="text-[11px] sm:text-xs text-stone-400 tabular-nums w-11 shrink-0">
              {formatReplayTime(durationMs)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                id="btn-replay-play-pause"
                type="button"
                onClick={onTogglePlay}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? 'Pausar' : 'Reproduzir'}</span>
              </button>

              <button
                id="btn-replay-restart"
                type="button"
                onClick={() => onRestart(true)}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Rever</span>
              </button>

              {showJumpToKill && (
                <button
                  id="btn-replay-jump-kill"
                  type="button"
                  onClick={onJumpToKill}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-amber-300 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Abate
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="flex items-center bg-stone-900 border border-stone-700 rounded-lg p-0.5">
                {([0.5, 1, 2] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => onChangeSpeed(spd)}
                    className={`min-h-[34px] px-2.5 rounded-md text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                      speed === spd
                        ? 'bg-stone-700 text-white'
                        : 'text-stone-400 hover:text-stone-200'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              <button
                id="btn-replay-report"
                type="button"
                disabled={hasReported}
                onClick={onOpenReport}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  hasReported
                    ? 'bg-stone-700/70 text-stone-400 border border-stone-600/60 cursor-not-allowed opacity-75'
                    : 'bg-red-600 hover:bg-red-500 text-white cursor-pointer'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{hasReported ? 'Denúncia Enviada' : 'Denunciar'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
