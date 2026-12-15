import React from 'react';
import { X, Eye, Flag, Trophy, ShieldAlert, ArrowUpRight, Clock, Swords, Hammer, BedDouble, Sparkles } from 'lucide-react';
import { MatchInfo } from '../types/game';
import type { QueueStatusPayload } from '../game/network/networkTypes';
import {
  evaluateMatchPerformance,
  getRankProgress,
  MatchPerformanceStats,
  MatchRankResult,
  PlayerRankProfile,
  RANK_TIERS,
  ReviewVerdict,
} from '../types/ranking';
import { RankEmblem, RankStarTrack } from './RankEmblem';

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
  rankProfile?: PlayerRankProfile;
  lastMatchResult?: MatchRankResult | null;
  fallbackStats?: MatchPerformanceStats | null;
  onCancelQueue: () => void;
  onReturnToLobby: () => void;
  onWatchReplay: () => void;
  onOpenReport: () => void;
  onOpenRanking?: (tab?: 'ranks' | 'leaderboard') => void;
}

const REPLAY_UI_ENABLED = false;

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getVerdictStyle(verdict: ReviewVerdict): string {
  switch (verdict) {
    case 'Excelente':
      return 'text-emerald-300 bg-emerald-500/15 border-emerald-400/35';
    case 'Bom':
      return 'text-sky-300 bg-sky-500/15 border-sky-400/35';
    case 'Regular':
      return 'text-amber-300 bg-amber-500/15 border-amber-400/35';
    case 'A melhorar':
      return 'text-rose-300 bg-rose-500/15 border-rose-400/35';
  }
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
  rankProfile,
  lastMatchResult,
  fallbackStats,
  onCancelQueue,
  onReturnToLobby,
  onWatchReplay,
  onOpenReport,
  onOpenRanking,
}) => {
  if (isEnded) {
    const isWinner = matchInfo.winner === matchInfo.myTeam;
    const stats: MatchPerformanceStats = lastMatchResult?.stats || fallbackStats || {
      durationSec: 1,
      kills: 0,
      deaths: 0,
      bedsBroken: 0,
      ownBedLost: matchInfo.myTeam === 'red' ? !matchInfo.redBed : !matchInfo.blueBed,
      damageDealt: 0,
      damageTaken: 0,
      blocksPlaced: 0,
      blocksBroken: 0,
      finalKill: false,
    };

    const isFlatArena = matchInfo.mapId === 'flat_stone';
    const evaluation = evaluateMatchPerformance(stats, isWinner, lastMatchResult?.reason, isFlatArena);
    const activeTotalStars = lastMatchResult?.isRanked
      ? lastMatchResult.newStars
      : (rankProfile?.totalStars ?? 0);
    const rankProgress = getRankProgress(activeTotalStars);
    const previousTier = lastMatchResult ? RANK_TIERS.find((t) => t.id === lastMatchResult.oldTierId) : null;
    const isRankedMatch = Boolean(lastMatchResult?.isRanked);
    const deltaStars = lastMatchResult?.deltaStars ?? 0;

    const reasonText = isWinner
      ? lastMatchResult?.reason === 'opponent_left' || lastMatchResult?.reason === 'disconnect' || lastMatchResult?.reason === 'timeout'
        ? `Você venceu porque ${matchInfo.opponentName} deixou a partida.`
        : `Você superou ${matchInfo.opponentName} e garantiu a eliminação final!`
      : isFlatArena
        ? `${matchInfo.opponentName} venceu o duelo na Arena Plana.`
        : `Sua cama foi destruída e ${matchInfo.opponentName} venceu o duelo.`;

    const gradeColor =
      evaluation.grade === 'S'
        ? 'text-amber-300 border-amber-400/60 bg-amber-500/15'
        : evaluation.grade === 'A'
          ? 'text-emerald-300 border-emerald-400/50 bg-emerald-500/15'
          : evaluation.grade === 'B'
            ? 'text-sky-300 border-sky-400/50 bg-sky-500/15'
            : 'text-rose-300 border-rose-400/50 bg-rose-500/15';

    return (
      <div className="fixed inset-0 bg-black/82 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 font-sans select-none">
        <div className="w-[min(96vw,560px)] max-h-[92dvh] flex flex-col overflow-hidden rounded-xl bg-[#090e1a] border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.85)] animate-victory-hero">
          {/* Hero Victory / Defeat Header */}
          <div
            className={`relative overflow-hidden px-4 py-4 sm:px-6 sm:py-5 border-b border-white/10 shrink-0 ${
              isWinner
                ? 'bg-gradient-to-br from-amber-500/20 via-emerald-950/55 to-[#090e1a]'
                : 'bg-gradient-to-br from-rose-600/20 via-stone-900/75 to-[#090e1a]'
            }`}
          >
            {isWinner && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-shimmer-sweep"
              />
            )}

            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center border shrink-0 shadow-lg ${
                    isWinner
                      ? 'bg-amber-400/15 border-amber-300/45 text-amber-300'
                      : 'bg-rose-500/15 border-rose-400/40 text-rose-400'
                  }`}
                >
                  {isWinner ? (
                    <Trophy className="w-6 h-6 sm:w-7 sm:h-7" />
                  ) : (
                    <ShieldAlert className="w-6 h-6 sm:w-7 sm:h-7" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2
                      className={`font-display font-extrabold tracking-wide uppercase leading-none drop-shadow ${
                        isWinner ? 'text-amber-300' : 'text-rose-400'
                      }`}
                      style={{ fontSize: 'clamp(1.85rem, 4.5vw, 2.55rem)' }}
                    >
                      {isWinner ? 'VITÓRIA!' : 'DERROTA'}
                    </h2>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 bg-black/35 border border-white/10 px-2 py-0.5 rounded tabular-nums">
                      <Clock className="w-3 h-3 text-slate-400" />
                      {formatDuration(stats.durationSec)}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200 mt-1 leading-snug">
                    {reasonText}
                  </p>
                </div>
              </div>

              {/* Match Grade Badge */}
              <div className={`shrink-0 flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-lg border ${gradeColor}`}>
                <span className="text-[9px] uppercase tracking-wider font-bold opacity-85">Nota</span>
                <span className="font-display text-2xl sm:text-3xl font-extrabold leading-none">
                  {evaluation.grade}
                </span>
              </div>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-4">
            {/* Ranked Star & Patente Progression Card */}
            <div className="rounded-xl bg-[#0e1628] border border-white/12 p-3.5 sm:p-4 space-y-3">
              {lastMatchResult?.promoted && previousTier && (
                <div className="relative overflow-hidden rounded-lg bg-gradient-to-r from-amber-500/25 via-emerald-500/20 to-amber-500/25 border border-amber-300/45 px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="text-xs sm:text-sm font-extrabold text-amber-200 truncate">
                      Nova Patente: {previousTier.name} → {rankProgress.tier.name}!
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-300 whitespace-nowrap shrink-0">
                    Promovido
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <RankEmblem
                    tierId={rankProgress.tier.id}
                    size="md"
                    animated={Boolean(lastMatchResult?.promoted || isWinner)}
                  />
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {isRankedMatch ? 'Progresso Ranqueado' : 'Patente Atual (Treino)'}
                    </div>
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className={`font-display text-xl sm:text-2xl font-extrabold leading-none ${rankProgress.tier.badgeTextColor}`}>
                        {rankProgress.tier.name}
                      </span>
                      <span className="text-xs text-slate-400 truncate">
                        · {rankProgress.totalStars} ★ totais
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {isRankedMatch ? (
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-extrabold tabular-nums border whitespace-nowrap ${
                        deltaStars > 0
                          ? 'bg-emerald-500/18 text-emerald-300 border-emerald-400/45'
                          : deltaStars < 0
                            ? 'bg-rose-500/18 text-rose-300 border-rose-400/45'
                            : 'bg-slate-800 text-slate-300 border-white/12'
                      }`}
                    >
                      {deltaStars > 0 ? `+${deltaStars} ★` : deltaStars < 0 ? `${deltaStars} ★` : '0 ★ (Protegido)'}
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-1 rounded-md text-[11px] font-semibold bg-white/5 text-slate-300 border border-white/10 whitespace-nowrap">
                      Sem estrelas
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <RankStarTrack
                  starsInTier={rankProgress.starsInTier}
                  starsNeededInTier={rankProgress.starsNeededInTier}
                  accentColor={rankProgress.tier.primaryColor}
                  compact
                />
                <span className="text-[11px] text-slate-300 tabular-nums">
                  {rankProgress.isMaxTier
                    ? 'Patente máxima ativa'
                    : `${rankProgress.starsInTier}/${rankProgress.starsNeededInTier} ★ para ${rankProgress.nextTier?.name}`}
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-slate-950 border border-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(rankProgress.isMaxTier ? 100 : 4, rankProgress.progressPercent)}%`,
                    backgroundColor: rankProgress.tier.primaryColor,
                  }}
                />
              </div>
            </div>

            {/* Real Match Stats Grid */}
            <div className={`grid grid-cols-2 ${isFlatArena ? 'sm:grid-cols-2' : 'sm:grid-cols-4'} gap-2`}>
              {!isFlatArena && (
                <div className="rounded-lg bg-white/[0.04] border border-white/8 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <BedDouble className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    <span>Camas</span>
                  </div>
                  <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                    {stats.bedsBroken} quebrada{stats.bedsBroken === 1 ? '' : 's'}
                  </div>
                  <div className={`text-[10px] font-semibold ${stats.ownBedLost ? 'text-rose-400' : 'text-emerald-400'}`}>
                    Sua cama: {stats.ownBedLost ? 'Perdida' : 'Intacta'}
                  </div>
                </div>
              )}

              <div className="rounded-lg bg-white/[0.04] border border-white/8 px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Swords className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Abates / Mortes</span>
                </div>
                <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                  {stats.kills} / {stats.deaths}
                </div>
                <div className="text-[10px] text-slate-400">
                  {stats.finalKill ? 'Kill final confirmada' : 'Trocas na arena'}
                </div>
              </div>

              <div className="rounded-lg bg-white/[0.04] border border-white/8 px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <Trophy className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Dano PvP</span>
                </div>
                <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                  {stats.damageDealt} causado
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  Sofrido: {stats.damageTaken}
                </div>
              </div>

              {!isFlatArena && (
                <div className="rounded-lg bg-white/[0.04] border border-white/8 px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Hammer className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Blocos</span>
                  </div>
                  <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
                    +{stats.blocksPlaced} / -{stats.blocksBroken}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Colocados / Quebrados
                  </div>
                </div>
              )}
            </div>

            {/* Revisão da Partida */}
            <div className="rounded-xl bg-[#0c1322] border border-white/10 p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                  Revisão da Partida
                </h3>
                <span className="text-[11px] text-slate-400 truncate">
                  {evaluation.headline}
                </span>
              </div>

              <div className="space-y-2">
                {evaluation.pillars.map((pillar) => (
                  <div
                    key={pillar.key}
                    className="rounded-lg bg-white/[0.03] border border-white/8 px-3 py-2 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{pillar.label}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${getVerdictStyle(pillar.verdict)}`}>
                        {pillar.verdict}
                      </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-300 leading-snug">
                      {pillar.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sticky Bottom Actions */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-t border-white/10 bg-[#0b111f] space-y-2 shrink-0">
            <div className="flex flex-col sm:flex-row gap-2">
              {onOpenRanking && (
                <button
                  id="btn-ended-ranking"
                  type="button"
                  onClick={() => onOpenRanking('leaderboard')}
                  className="flex-1 min-h-[44px] px-3.5 py-2 bg-[#162138] hover:bg-[#1e2c49] text-amber-200 border border-amber-400/35 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Ver Patentes &amp; Top</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}

              {isOnlineMatch && (
                <button
                  id="btn-ended-report"
                  type="button"
                  disabled={hasReportedMatch}
                  onClick={onOpenReport}
                  className={`flex-1 min-h-[44px] px-3.5 py-2 font-bold rounded-lg text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    hasReportedMatch
                      ? 'bg-stone-800 text-stone-400 border border-stone-700 cursor-not-allowed opacity-75'
                      : 'bg-red-600/90 hover:bg-red-500 active:scale-95 text-white cursor-pointer'
                  }`}
                >
                  <Flag className="w-4 h-4 shrink-0" />
                  <span>{hasReportedMatch ? 'Denúncia Enviada' : 'Denunciar Jogador'}</span>
                </button>
              )}

              {isOnlineMatch && REPLAY_UI_ENABLED && (
                <button
                  id="btn-watch-replay"
                  type="button"
                  disabled={replayLoading}
                  onClick={onWatchReplay}
                  className="flex-1 min-h-[44px] px-3.5 py-2 bg-amber-500 hover:bg-amber-400 disabled:bg-stone-700 text-slate-950 font-bold rounded-lg text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>{replayLoading ? 'Carregando...' : replayWatchedOnce ? 'Rever Replay' : 'Replay'}</span>
                </button>
              )}
            </div>

            {REPLAY_UI_ENABLED && replayError && (
              <div className="text-xs text-red-300 bg-red-950/50 border border-red-500/40 rounded px-3 py-2">
                {replayError}
              </div>
            )}

            <button
              id="btn-return-lobby"
              onClick={onReturnToLobby}
              className="w-full min-h-[48px] py-2.5 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 font-extrabold rounded-lg text-sm sm:text-base tracking-wider uppercase transition-all shadow-[0_10px_24px_rgba(16,185,129,0.28)] cursor-pointer"
            >
              VOLTAR AO LOBBY
            </button>
          </div>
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
