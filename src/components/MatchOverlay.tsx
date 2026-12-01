import React from 'react';
import { X, Eye, Flag } from 'lucide-react';
import { MatchInfo } from '../types/game';
import type { QueueStatusPayload } from '../game/network/networkTypes';

interface MatchOverlayProps {
  inQueue: boolean;
  queueStatus: QueueStatusPayload;
  matchInfo: MatchInfo;
  isEnded: boolean;
  isRespawning: boolean;
  respawnRemainingMs: number;
  isOnlineMatch: boolean;
  replayWatchedOnce: boolean;
  replayLoading: boolean;
  replayError: string | null;
  hasReportedMatch: boolean;
  onCancelQueue: () => void;
  onReturnToLobby: () => void;
  onWatchReplay: () => void;
  onOpenReport: () => void;
}

export const MatchOverlay: React.FC<MatchOverlayProps> = ({
  inQueue,
  queueStatus,
  matchInfo,
  isEnded,
  isRespawning,
  respawnRemainingMs,
  isOnlineMatch,
  replayWatchedOnce,
  replayLoading,
  replayError,
  hasReportedMatch,
  onCancelQueue,
  onReturnToLobby,
  onWatchReplay,
  onOpenReport,
}) => {
  if (isEnded) {
    const isWinner = matchInfo.winner === matchInfo.myTeam;
    return (
      <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
        <div className="bg-stone-900 border-4 border-stone-700 rounded-lg p-7 sm:p-8 max-w-md w-full text-center flex flex-col items-center gap-4 shadow-2xl animate-fade-in">
          <h2
            className={`text-4xl md:text-5xl font-black tracking-wider uppercase drop-shadow-md ${
              isWinner ? 'text-amber-400' : 'text-red-500'
            }`}
          >
            {isWinner ? 'VITÓRIA!' : 'DERROTA!'}
          </h2>

          <div className="text-stone-300 text-sm">
            {isWinner
              ? 'Você eliminou seu adversário e venceu a partida!'
              : 'Sua cama foi destruída e você foi eliminado.'}
          </div>

          <div className="bg-stone-800/80 p-3 rounded border border-stone-700 w-full text-xs text-stone-300 flex justify-around">
            <div>
              Cama Vermelha:{' '}
              <strong className={matchInfo.redBed ? 'text-emerald-400' : 'text-red-400'}>
                {matchInfo.redBed ? 'Intacta' : 'Destruída'}
              </strong>
            </div>
            <div>
              Cama Azul:{' '}
              <strong className={matchInfo.blueBed ? 'text-emerald-400' : 'text-red-400'}>
                {matchInfo.blueBed ? 'Intacta' : 'Destruída'}
              </strong>
            </div>
          </div>

          {isOnlineMatch && (
            <div className="w-full flex flex-col gap-2.5">
              <button
                id="btn-watch-replay"
                type="button"
                disabled={replayLoading}
                onClick={onWatchReplay}
                className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-400 disabled:bg-stone-700 disabled:text-stone-400 active:scale-95 text-stone-950 font-bold rounded-md text-sm tracking-wide uppercase transition-all shadow cursor-pointer flex items-center justify-center gap-2"
              >
                <Eye className="w-4 h-4" />
                <span>
                  {replayLoading
                    ? 'Carregando Replay...'
                    : replayWatchedOnce
                      ? 'Rever Replay'
                      : 'Assistir Replay'}
                </span>
              </button>

              <button
                id="btn-ended-report"
                type="button"
                disabled={hasReportedMatch}
                onClick={onOpenReport}
                className={`w-full py-2.5 px-4 font-bold rounded-md text-sm tracking-wide uppercase transition-all flex items-center justify-center gap-2 ${
                  hasReportedMatch
                    ? 'bg-stone-700/70 text-stone-400 border border-stone-600/60 cursor-not-allowed opacity-75'
                    : 'bg-red-600 hover:bg-red-500 active:scale-95 text-white cursor-pointer shadow'
                }`}
              >
                <Flag className="w-4 h-4" />
                <span>{hasReportedMatch ? 'Denúncia Enviada' : 'Denunciar Jogador'}</span>
              </button>

              {replayError && (
                <div className="text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded px-3 py-2">
                  {replayError}
                </div>
              )}
            </div>
          )}

          <button
            id="btn-return-lobby"
            onClick={onReturnToLobby}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold rounded-md text-base tracking-widest uppercase transition-all shadow-lg cursor-pointer"
          >
            VOLTAR AO LOBBY
          </button>
        </div>
      </div>
    );
  }

  if (isRespawning) {
    const secs = Math.max(1, Math.min(3, Math.ceil(respawnRemainingMs / 1000)));
    return (
      <div
        id="death-respawn-overlay"
        className="fixed top-3 left-1/2 -translate-x-1/2 z-50 pointer-events-none select-none"
      >
        <div className="bg-stone-950/85 border border-red-500/50 rounded-md px-4 py-1.5 shadow-lg flex items-center gap-2.5">
          <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-red-400">
            Renascendo em
          </span>
          <span className="font-display font-extrabold text-base sm:text-lg text-white tabular-nums leading-none">
            {secs}s
          </span>
        </div>
      </div>
    );
  }

  if (inQueue) {
    const isStarting = queueStatus.phase === 'starting';

    const titleText = isStarting
      ? queueStatus.opponentFound
        ? `Partida encontrada: ${queueStatus.opponentName || 'Jogador'}`
        : 'Iniciando contra Alex (Bot)'
      : 'Procurando jogador...';

    const subtitleText = isStarting
      ? 'Preparando arena...'
      : 'A partida inicia quando um oponente entrar';

    return (
      <div
        id="queue-top-modal"
        className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,360px)] pointer-events-auto select-none"
      >
        <div className="bg-stone-950/92 backdrop-blur-md border border-stone-700/85 rounded-lg shadow-[0_12px_32px_rgba(0,0,0,0.55)] overflow-hidden">
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-4 h-4 rounded-full border-2 border-t-transparent animate-spin shrink-0 ${
                  isStarting ? 'border-emerald-400' : 'border-amber-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs sm:text-[13px] font-semibold text-white truncate leading-tight">
                  {titleText}
                </div>
                <div className="text-[11px] text-stone-400 leading-tight mt-0.5">
                  {subtitleText}
                </div>
              </div>
            </div>

            <button
              id="btn-cancel-queue"
              type="button"
              onClick={onCancelQueue}
              aria-label="Cancelar partida"
              title="Cancelar"
              className="w-8 h-8 rounded-md flex items-center justify-center text-stone-400 hover:text-white hover:bg-white/10 active:scale-95 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
