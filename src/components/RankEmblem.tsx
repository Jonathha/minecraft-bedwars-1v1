import React from 'react';
import { RankTierId } from '../types/ranking';

interface RankEmblemProps {
  tierId: RankTierId;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  animated?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<RankEmblemProps['size']>, string> = {
  xs: 'w-5 h-5',
  sm: 'w-7 h-7',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
  xl: 'w-20 h-20',
};

export const RankEmblem: React.FC<RankEmblemProps> = ({
  tierId,
  size = 'md',
  animated = false,
  className = '',
}) => {
  const sizeCls = SIZE_CLASSES[size];
  const animCls = animated ? 'animate-rank-float' : '';

  if (tierId === 1) {
    // Ferro — Escudo Voxel Forjado com Núcleo Prateado
    return (
      <svg
        viewBox="0 0 48 48"
        className={`${sizeCls} ${animCls} shrink-0 drop-shadow-[0_4px_10px_rgba(148,163,184,0.28)] ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rank-iron-body" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e2e8f0" />
            <stop offset="55%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id="rank-iron-inner" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#334155" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
        </defs>
        <path
          d="M10 8H38V24C38 33 24 42 24 42C24 42 10 33 10 24V8Z"
          fill="url(#rank-iron-body)"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M14 12H34V23.5C34 30.2 24 37.2 24 37.2C24 37.2 14 30.2 14 23.5V12Z"
          fill="url(#rank-iron-inner)"
        />
        <path d="M24 14.5L26.8 20.4L33 21.2L28.4 25.5L29.6 31.8L24 28.7L18.4 31.8L19.6 25.5L15 21.2L21.2 20.4Z" fill="#cbd5e1" />
        <path d="M12 10H36" stroke="#f8fafc" strokeOpacity="0.45" strokeWidth="1.5" />
      </svg>
    );
  }

  if (tierId === 2) {
    // Bronze — Escudo Alado com Espada Cruzada
    return (
      <svg
        viewBox="0 0 48 48"
        className={`${sizeCls} ${animCls} shrink-0 drop-shadow-[0_4px_12px_rgba(245,158,11,0.34)] ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rank-bronze-body" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fcd34d" />
            <stop offset="45%" stopColor="#d97706" />
            <stop offset="100%" stopColor="#78350f" />
          </linearGradient>
          <linearGradient id="rank-bronze-core" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#451a03" />
            <stop offset="100%" stopColor="#1c1917" />
          </linearGradient>
        </defs>
        {/* Side wings */}
        <path d="M4 13L11 16V24L5 20Z" fill="#b45309" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M44 13L37 16V24L43 20Z" fill="#b45309" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
        {/* Shield */}
        <path
          d="M11 8H37V24.5C37 33.5 24 42 24 42C24 42 11 33.5 11 24.5V8Z"
          fill="url(#rank-bronze-body)"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M15 12H33V23.8C33 30.3 24 36.8 24 36.8C24 36.8 15 30.3 15 23.8V12Z"
          fill="url(#rank-bronze-core)"
        />
        {/* Blade */}
        <path d="M24 12L26.5 16V26.5H21.5V16L24 12Z" fill="#fde68a" />
        <rect x="19" y="25.5" width="10" height="2.4" rx="1" fill="#f59e0b" />
        <rect x="22.8" y="27.8" width="2.4" height="4.5" rx="0.8" fill="#d97706" />
      </svg>
    );
  }

  if (tierId === 3) {
    // Ouro — Bastião Coroado com Rubi Central
    return (
      <svg
        viewBox="0 0 48 48"
        className={`${sizeCls} ${animCls} shrink-0 drop-shadow-[0_4px_14px_rgba(250,204,21,0.38)] ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rank-gold-body" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="50%" stopColor="#eab308" />
            <stop offset="100%" stopColor="#854d0e" />
          </linearGradient>
          <linearGradient id="rank-gold-inner" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#422006" />
            <stop offset="100%" stopColor="#1c1917" />
          </linearGradient>
        </defs>
        {/* Top crown spikes */}
        <path
          d="M12 11L16 4L21 9L24 3L27 9L32 4L36 11Z"
          fill="#fde047"
          stroke="#0f172a"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* Shield */}
        <path
          d="M10 11H38V25C38 34 24 43 24 43C24 43 10 34 10 25V11Z"
          fill="url(#rank-gold-body)"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M14.5 15H33.5V24.5C33.5 31 24 37.8 24 37.8C24 37.8 14.5 31 14.5 24.5V15Z"
          fill="url(#rank-gold-inner)"
        />
        {/* Ruby gem */}
        <path d="M24 17.5L30 24.5L24 32.5L18 24.5Z" fill="#ef4444" stroke="#fca5a5" strokeWidth="1.2" />
        <path d="M24 17.5L27.2 24.5L24 32.5" fill="#dc2626" fillOpacity="0.6" />
      </svg>
    );
  }

  if (tierId === 4) {
    // Diamante — Brasão Octogonal Prismático
    return (
      <svg
        viewBox="0 0 48 48"
        className={`${sizeCls} ${animCls} shrink-0 drop-shadow-[0_4px_16px_rgba(34,211,238,0.42)] ${className}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rank-diamond-body" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#cffafe" />
            <stop offset="48%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#0e7490" />
          </linearGradient>
          <linearGradient id="rank-diamond-core" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#083344" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
        </defs>
        {/* Crossed prism blades behind */}
        <path d="M7 10L13 6L21 15L16 20Z" fill="#67e8f9" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M41 10L35 6L27 15L32 20Z" fill="#67e8f9" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
        {/* Octagonal crest */}
        <path
          d="M15 7H33L40 16V27L24 43L8 27V16L15 7Z"
          fill="url(#rank-diamond-body)"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path
          d="M17.5 11.5H30.5L35.5 18V26L24 37.5L12.5 26V18L17.5 11.5Z"
          fill="url(#rank-diamond-core)"
        />
        {/* Faceted crystal */}
        <path d="M24 14L31.5 22L24 33L16.5 22Z" fill="#22d3ee" stroke="#ecfeff" strokeWidth="1.2" />
        <path d="M24 14L24 33M16.5 22H31.5" stroke="#cffafe" strokeOpacity="0.85" strokeWidth="1.1" />
      </svg>
    );
  }

  // Esmeralda (Tier 5) — Relíquia Imperial Coroada
  return (
    <svg
      viewBox="0 0 48 48"
      className={`${sizeCls} ${animCls} shrink-0 drop-shadow-[0_4px_18px_rgba(16,185,129,0.48)] ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rank-emerald-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="55%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
        <linearGradient id="rank-emerald-gem" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#a7f3d0" />
          <stop offset="50%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
      </defs>
      {/* Winged imperial flare */}
      <path d="M3 16L10 12V27L4 23Z" fill="#10b981" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M45 16L38 12V27L44 23Z" fill="#10b981" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="round" />
      {/* Crown */}
      <path
        d="M12 11L16 3L21.5 8.5L24 2L26.5 8.5L32 3L36 11Z"
        fill="url(#rank-emerald-gold)"
        stroke="#0f172a"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Outer golden frame */}
      <path
        d="M11 10.5H37L40 20L24 44L8 20L11 10.5Z"
        fill="url(#rank-emerald-gold)"
        stroke="#0f172a"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Dark interior */}
      <path d="M14 14H34L36 20.5L24 38.5L12 20.5L14 14Z" fill="#022c22" />
      {/* Cut emerald core */}
      <path
        d="M19 16.5H29L32 22.5L24 34L16 22.5L19 16.5Z"
        fill="url(#rank-emerald-gem)"
        stroke="#d1fae5"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M21 19.5H27L28.5 22.5L24 29.5L19.5 22.5Z" fill="#6ee7b7" fillOpacity="0.65" />
    </svg>
  );
};

interface RankStarTrackProps {
  starsInTier: number;
  starsNeededInTier: number | null;
  accentColor: string;
  compact?: boolean;
}

export const RankStarTrack: React.FC<RankStarTrackProps> = ({
  starsInTier,
  starsNeededInTier,
  accentColor,
  compact = false,
}) => {
  if (starsNeededInTier === null) {
    return (
      <div className="inline-flex items-center gap-1.5 text-emerald-300 font-bold tabular-nums text-xs sm:text-sm">
        <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 fill-emerald-400 shrink-0" aria-hidden="true">
          <path d="M12 2L14.9 8.6L22 9.3L16.6 14L18.2 21L12 17.3L5.8 21L7.4 14L2 9.3L9.1 8.6Z" />
        </svg>
        <span>+{starsInTier} na Lenda</span>
      </div>
    );
  }

  const slots = Array.from({ length: starsNeededInTier }, (_, i) => i < starsInTier);
  const iconSize = compact
    ? starsNeededInTier >= 7
      ? 'w-3.5 h-3.5 sm:w-4 sm:h-4'
      : 'w-4 h-4'
    : starsNeededInTier >= 7
      ? 'w-4 h-4 sm:w-5 sm:h-5'
      : 'w-4.5 h-4.5 sm:w-5 sm:h-5';

  return (
    <div className="flex items-center flex-nowrap gap-1 sm:gap-1.5" aria-label={`${starsInTier} de ${starsNeededInTier} estrelas`}>
      {slots.map((filled, idx) => (
        <svg
          key={idx}
          viewBox="0 0 24 24"
          className={`${iconSize} shrink-0 transition-transform duration-200 ${
            filled ? 'animate-star-pop' : 'opacity-35'
          }`}
          style={{
            animationDelay: filled ? `${idx * 45}ms` : undefined,
            fill: filled ? accentColor : 'transparent',
            stroke: filled ? accentColor : '#64748b',
            strokeWidth: 1.8,
          }}
          aria-hidden="true"
        >
          <path d="M12 2.5L14.8 8.7L21.5 9.4L16.4 13.9L18 20.6L12 17L6 20.6L7.6 13.9L2.5 9.4L9.2 8.7Z" />
        </svg>
      ))}
    </div>
  );
};
