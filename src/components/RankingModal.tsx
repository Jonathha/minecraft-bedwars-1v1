import React, { useEffect, useState } from 'react';
import { Award, RefreshCw, Star, Trophy, X } from 'lucide-react';
import {
  getRankProgress,
  LeaderboardEntry,
  PlayerRankProfile,
  RANK_TIERS,
} from '../types/ranking';
import { RankEmblem, RankStarTrack } from './RankEmblem';
import { sounds } from '../game/audio/soundManager';

interface RankingModalProps {
  isOpen: boolean;
  initialTab?: 'ranks' | 'leaderboard';
  profile: PlayerRankProfile;
  leaderboard: LeaderboardEntry[];
  totalPlayers: number;
  selfPosition: number | null;
  onRefresh: () => void;
  onClose: () => void;
}

export const RankingModal: React.FC<RankingModalProps> = ({
  isOpen,
  initialTab = 'ranks',
  profile,
  leaderboard,
  totalPlayers,
  selfPosition,
  onRefresh,
  onClose,
}) => {
  const [tab, setTab] = useState<'ranks' | 'leaderboard'>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const progress = getRankProgress(profile.totalStars);
  const totalGames = profile.wins + profile.losses;
  const winRate = totalGames > 0 ? Math.round((profile.wins / totalGames) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 select-none font-sans"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ranking-modal-title"
    >
      <div className="w-[min(96vw,680px)] max-h-[92dvh] flex flex-col overflow-hidden rounded-xl bg-[#090e1a] border border-white/14 shadow-[0_24px_70px_rgba(0,0,0,0.8)] animate-panel-in">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#0d1424]/90">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 id="ranking-modal-title" className="text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                Modo Ranqueado &amp; Patentes
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                5 patentes progressivas • Disputa por estrelas
              </p>
            </div>
          </div>

          <button
            id="btn-close-ranking"
            type="button"
            onClick={() => {
              sounds.playClick();
              onClose();
            }}
            aria-label="Fechar janela de patentes"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-white/8 flex items-center gap-2 shrink-0 bg-[#090e1a]">
          <button
            id="tab-ranking-ranks"
            type="button"
            onClick={() => {
              sounds.playClick();
              setTab('ranks');
            }}
            className={`flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === 'ranks'
                ? 'bg-amber-400 text-slate-950 shadow-sm'
                : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>Patentes (5)</span>
          </button>

          <button
            id="tab-ranking-leaderboard"
            type="button"
            onClick={() => {
              sounds.playClick();
              setTab('leaderboard');
              onRefresh();
            }}
            className={`flex-1 sm:flex-none min-h-[44px] px-4 py-2 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === 'leaderboard'
                ? 'bg-emerald-400 text-slate-950 shadow-sm'
                : 'bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Trophy className="w-4 h-4 shrink-0" />
            <span>Top Estrelas</span>
          </button>

          <button
            id="btn-refresh-ranking"
            type="button"
            onClick={() => {
              sounds.playClick();
              onRefresh();
            }}
            title="Atualizar dados do servidor"
            aria-label="Atualizar ranking"
            className="min-w-[44px] min-h-[44px] rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 ml-auto"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-4">
          {tab === 'ranks' ? (
            <>
              {/* Current Player Rank Showcase */}
              <div
                className="relative overflow-hidden rounded-xl border border-white/14 bg-gradient-to-br from-[#121c33] via-[#0d1527] to-[#0a101f] p-4 sm:p-5"
                style={{ boxShadow: `0 12px 32px -12px ${progress.tier.glowRgba}` }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <RankEmblem tierId={progress.tier.id} size="lg" animated />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Sua Patente Atual
                      </div>
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className={`font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-none ${progress.tier.badgeTextColor}`}>
                          {progress.tier.name}
                        </span>
                        <span className="text-xs font-medium text-slate-300 truncate">
                          {progress.tier.title}
                        </span>
                      </div>
                      <div className="mt-2">
                        <RankStarTrack
                          starsInTier={progress.starsInTier}
                          starsNeededInTier={progress.starsNeededInTier}
                          accentColor={progress.tier.primaryColor}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Total Stars & Quick Stats */}
                  <div className="grid grid-cols-3 sm:grid-cols-1 gap-2 sm:text-right shrink-0 border-t sm:border-t-0 sm:border-l border-white/10 pt-3 sm:pt-0 sm:pl-4">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">Total</div>
                      <div className="text-sm sm:text-base font-extrabold text-amber-300 tabular-nums">
                        {profile.totalStars} ★
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">V / D</div>
                      <div className="text-sm font-bold text-white tabular-nums">
                        {profile.wins} / {profile.losses}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">Taxa</div>
                      <div className="text-sm font-bold text-emerald-300 tabular-nums">
                        {winRate}%
                      </div>
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-4">
                  <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1.5 gap-2">
                    <span className="truncate">
                      {progress.isMaxTier
                        ? 'Patente máxima alcançada — continue somando estrelas'
                        : `Faltam ${progress.starsRemainingToPromote} estrela${progress.starsRemainingToPromote === 1 ? '' : 's'} para ${progress.nextTier?.name}`}
                    </span>
                    <span className="font-mono tabular-nums font-bold text-white shrink-0">
                      {progress.isMaxTier
                        ? `${profile.totalStars} ★`
                        : `${progress.starsInTier}/${progress.starsNeededInTier} ★`}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-950/90 border border-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(progress.isMaxTier ? 100 : 4, progress.progressPercent)}%`,
                        backgroundColor: progress.tier.primaryColor,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* 5 Patentes Ladder */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Progressão das 5 Patentes
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    Vitória 1v1: +1 ★ · Derrota: -1 ★
                  </span>
                </div>

                <div className="space-y-2">
                  {RANK_TIERS.map((tier) => {
                    const isCurrent = tier.id === progress.tier.id;
                    const isUnlocked = tier.id < progress.tier.id;
                    const statusLabel = isCurrent
                      ? 'Atual'
                      : isUnlocked
                        ? 'Concluída'
                        : `Aos ${tier.minTotalStars} ★`;

                    return (
                      <div
                        key={tier.id}
                        className={`grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-lg px-3.5 py-3 border transition-colors ${
                          isCurrent
                            ? 'bg-white/[0.08] border-amber-400/50'
                            : isUnlocked
                              ? 'bg-emerald-950/20 border-emerald-500/25'
                              : 'bg-white/[0.03] border-white/8 opacity-85'
                        }`}
                      >
                        <RankEmblem tierId={tier.id} size="md" animated={isCurrent} />

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[11px] font-mono font-bold text-slate-400 tabular-nums shrink-0">
                              #{tier.id}
                            </span>
                            <span className={`text-sm sm:text-base font-extrabold truncate ${tier.badgeTextColor}`}>
                              {tier.name}
                            </span>
                            <span className="hidden sm:inline text-xs text-slate-400 truncate">
                              · {tier.title}
                            </span>
                          </div>
                          <div className="text-[11px] sm:text-xs text-slate-300 mt-0.5 leading-snug">
                            {tier.starsRequired !== null
                              ? `Precisa de ${tier.starsRequired} estrelas para subir (${tier.minTotalStars} → ${tier.nextTotalStars} ★ totais)`
                              : `Patente máxima (a partir de ${tier.minTotalStars} ★ totais)`}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`text-xs font-extrabold tabular-nums whitespace-nowrap ${
                              isCurrent
                                ? 'text-amber-300'
                                : isUnlocked
                                  ? 'text-emerald-400'
                                  : 'text-slate-400'
                            }`}
                          >
                            {statusLabel}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5 whitespace-nowrap">
                            {tier.starsRequired !== null ? `${tier.starsRequired} ★` : '∞ ★'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Self Placement Summary */}
              <div className="rounded-lg bg-[#10182b] border border-white/12 px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <RankEmblem tierId={progress.tier.id} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      {profile.name} <span className="text-slate-400 font-normal">(Você)</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {progress.tier.name} · {profile.wins} vitórias · {profile.bedsBroken} camas
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-extrabold text-amber-300 tabular-nums whitespace-nowrap">
                    {profile.totalStars} ★
                  </div>
                  <div className="text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                    {selfPosition ? `Posição #${selfPosition}${totalPlayers ? ` de ${totalPlayers}` : ''}` : 'Sem colocação'}
                  </div>
                </div>
              </div>

              {/* Leaderboard List */}
              {leaderboard.length === 0 ? (
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-6 text-center text-xs sm:text-sm text-slate-400">
                  Nenhum jogador registrou estrelas ainda. Jogue no modo <strong className="text-slate-200">1v1</strong> para aparecer no topo!
                </div>
              ) : (
                <div className="space-y-1.5">
                  {leaderboard.map((entry) => {
                    const isSelf = entry.clientId === profile.clientId;
                    const rankPosColor =
                      entry.position === 1
                        ? 'text-amber-300'
                        : entry.position === 2
                          ? 'text-slate-200'
                          : entry.position === 3
                            ? 'text-amber-500'
                            : 'text-slate-400';

                    return (
                      <div
                        key={entry.clientId}
                        className={`grid grid-cols-[2.2rem_auto_1fr_auto] items-center gap-2.5 sm:gap-3 rounded-lg px-3 py-2.5 border ${
                          isSelf
                            ? 'bg-emerald-950/35 border-emerald-400/45'
                            : entry.position <= 3
                              ? 'bg-white/[0.06] border-white/14'
                              : 'bg-white/[0.025] border-white/8'
                        }`}
                      >
                        <div className={`font-display text-base sm:text-lg font-extrabold tabular-nums text-center ${rankPosColor}`}>
                          #{entry.position}
                        </div>

                        <RankEmblem tierId={entry.tierId} size="sm" animated={entry.position === 1} />

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs sm:text-sm font-bold text-white truncate">
                              {entry.name}
                            </span>
                            {isSelf && (
                              <span className="text-[10px] font-bold text-emerald-300 shrink-0">
                                (Você)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate tabular-nums">
                            {entry.tierName} · {entry.wins}V / {entry.losses}D · {entry.bedsBroken} camas
                          </div>
                        </div>

                        <div className="flex items-center gap-1 font-extrabold text-xs sm:text-sm text-amber-300 tabular-nums whitespace-nowrap shrink-0">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                          <span>{entry.totalStars}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
