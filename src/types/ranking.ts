export type RankTierId = 1 | 2 | 3 | 4 | 5;

export interface RankTierConfig {
  id: RankTierId;
  key: 'iron' | 'bronze' | 'gold' | 'diamond' | 'emerald';
  name: string;
  title: string;
  description: string;
  starsRequired: number | null; // null on max rank (infinite stars)
  minTotalStars: number;
  nextTotalStars: number | null;
  primaryColor: string;
  secondaryColor: string;
  glowRgba: string;
  badgeTextColor: string;
}

export const RANK_TIERS: RankTierConfig[] = [
  {
    id: 1,
    key: 'iron',
    name: 'Ferro',
    title: 'Recruta de Ilha',
    description: 'Conquiste 5 estrelas para avançar para Bronze.',
    starsRequired: 5,
    minTotalStars: 0,
    nextTotalStars: 5,
    primaryColor: '#cbd5e1',
    secondaryColor: '#64748b',
    glowRgba: 'rgba(148, 163, 184, 0.28)',
    badgeTextColor: 'text-slate-200',
  },
  {
    id: 2,
    key: 'bronze',
    name: 'Bronze',
    title: 'Construtor de Ponte',
    description: 'Conquiste 6 estrelas para avançar para Ouro.',
    starsRequired: 6,
    minTotalStars: 5,
    nextTotalStars: 11,
    primaryColor: '#f59e0b',
    secondaryColor: '#b45309',
    glowRgba: 'rgba(245, 158, 11, 0.30)',
    badgeTextColor: 'text-amber-300',
  },
  {
    id: 3,
    key: 'gold',
    name: 'Ouro',
    title: 'Guardião da Cama',
    description: 'Conquiste 7 estrelas para avançar para Diamante.',
    starsRequired: 7,
    minTotalStars: 11,
    nextTotalStars: 18,
    primaryColor: '#fde047',
    secondaryColor: '#ca8a04',
    glowRgba: 'rgba(250, 204, 21, 0.34)',
    badgeTextColor: 'text-yellow-300',
  },
  {
    id: 4,
    key: 'diamond',
    name: 'Diamante',
    title: 'Mestre da Arena',
    description: 'Conquiste 8 estrelas para alcançar Esmeralda.',
    starsRequired: 8,
    minTotalStars: 18,
    nextTotalStars: 26,
    primaryColor: '#67e8f9',
    secondaryColor: '#0891b2',
    glowRgba: 'rgba(34, 211, 238, 0.36)',
    badgeTextColor: 'text-cyan-300',
  },
  {
    id: 5,
    key: 'emerald',
    name: 'Esmeralda',
    title: 'Lenda BedWars',
    description: 'Patente máxima! Acumule estrelas infinitas para liderar o ranking.',
    starsRequired: null,
    minTotalStars: 26,
    nextTotalStars: null,
    primaryColor: '#6ee7b7',
    secondaryColor: '#059669',
    glowRgba: 'rgba(16, 185, 129, 0.40)',
    badgeTextColor: 'text-emerald-300',
  },
];

export interface RankProgress {
  tier: RankTierConfig;
  nextTier: RankTierConfig | null;
  totalStars: number;
  starsInTier: number;
  starsNeededInTier: number | null;
  starsRemainingToPromote: number;
  progressPercent: number;
  isMaxTier: boolean;
}

export function getRankTierByTotalStars(totalStars: number): RankTierConfig {
  const safeStars = Math.max(0, Math.floor(totalStars));
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (safeStars >= RANK_TIERS[i].minTotalStars) {
      return RANK_TIERS[i];
    }
  }
  return RANK_TIERS[0];
}

export function getRankProgress(totalStars: number): RankProgress {
  const safeStars = Math.max(0, Math.floor(totalStars));
  const tier = getRankTierByTotalStars(safeStars);
  const nextTier = RANK_TIERS.find((t) => t.id === tier.id + 1) || null;
  const starsInTier = Math.max(0, safeStars - tier.minTotalStars);

  if (tier.starsRequired === null) {
    return {
      tier,
      nextTier: null,
      totalStars: safeStars,
      starsInTier,
      starsNeededInTier: null,
      starsRemainingToPromote: 0,
      progressPercent: 100,
      isMaxTier: true,
    };
  }

  const clampedInTier = Math.min(tier.starsRequired, starsInTier);
  return {
    tier,
    nextTier,
    totalStars: safeStars,
    starsInTier: clampedInTier,
    starsNeededInTier: tier.starsRequired,
    starsRemainingToPromote: Math.max(0, tier.starsRequired - clampedInTier),
    progressPercent: Math.round((clampedInTier / tier.starsRequired) * 100),
    isMaxTier: false,
  };
}

export interface PlayerRankProfile {
  clientId: string;
  name: string;
  totalStars: number;
  wins: number;
  losses: number;
  bedsBroken: number;
  kills: number;
  deaths: number;
  currentStreak: number;
  bestStreak: number;
  updatedAt: number;
}

export interface LeaderboardEntry extends PlayerRankProfile {
  position: number;
  tierId: RankTierId;
  tierName: string;
}

export interface MatchPerformanceStats {
  durationSec: number;
  kills: number;
  deaths: number;
  bedsBroken: number;
  ownBedLost: boolean;
  damageDealt: number;
  damageTaken: number;
  blocksPlaced: number;
  blocksBroken: number;
  finalKill: boolean;
}

export interface MatchRankResult {
  roomId: string;
  isRanked: boolean;
  won: boolean;
  reason?: string;
  oldStars: number;
  newStars: number;
  deltaStars: number;
  oldTierId: RankTierId;
  newTierId: RankTierId;
  promoted: boolean;
  demoted: boolean;
  profile: PlayerRankProfile;
  stats: MatchPerformanceStats;
}

export type ReviewVerdict = 'Excelente' | 'Bom' | 'Regular' | 'A melhorar';

export interface PerformancePillarReview {
  key: 'objective' | 'combat' | 'map';
  label: string;
  verdict: ReviewVerdict;
  summary: string;
}

export interface MatchPerformanceEvaluation {
  grade: 'S' | 'A' | 'B' | 'C';
  headline: string;
  pillars: PerformancePillarReview[];
}

export function evaluateMatchPerformance(
  stats: MatchPerformanceStats,
  won: boolean,
  reason?: string,
  isFlatArena = false
): MatchPerformanceEvaluation {
  const safeKills = Math.max(0, Math.round(stats.kills));
  const safeDeaths = Math.max(0, Math.round(stats.deaths));
  const safeBeds = Math.max(0, Math.round(stats.bedsBroken));
  const safeDmgDealt = Math.max(0, Math.round(stats.damageDealt));
  const safeDmgTaken = Math.max(0, Math.round(stats.damageTaken));
  const safeBlocksPlaced = Math.max(0, Math.round(stats.blocksPlaced));
  const safeBlocksBroken = Math.max(0, Math.round(stats.blocksBroken));
  const isForfeitWin = won && (reason === 'opponent_left' || reason === 'disconnect' || reason === 'timeout');

  // 1. Objective pillar
  let objectiveVerdict: ReviewVerdict;
  let objectiveSummary: string;
  if (isFlatArena) {
    if (won && !isForfeitWin) {
      objectiveVerdict = 'Excelente';
      objectiveSummary = 'Venceu o duelo direto na Arena Plana sem sofrer eliminação.';
    } else if (isForfeitWin) {
      objectiveVerdict = 'Regular';
      objectiveSummary = 'Duelo encerrado antes da conclusão por saída do oponente.';
    } else if (safeDmgDealt >= 16) {
      objectiveVerdict = 'Regular';
      objectiveSummary = 'Levou o duelo até uma troca intensa, mas sofreu a eliminação final.';
    } else {
      objectiveVerdict = 'A melhorar';
      objectiveSummary = 'Pressione mais nas trocas iniciais para controlar o duelo 1v1.';
    }
  } else if (safeBeds > 0 && !stats.ownBedLost) {
    objectiveVerdict = 'Excelente';
    objectiveSummary = 'Destruiu a cama inimiga e manteve sua própria cama intacta.';
  } else if (safeBeds > 0) {
    objectiveVerdict = 'Bom';
    objectiveSummary = 'Cumpriu o objetivo principal ao quebrar a cama adversária.';
  } else if (isForfeitWin) {
    objectiveVerdict = 'Regular';
    objectiveSummary = 'Partida encerrada antes de finalizar a disputa pela cama.';
  } else if (won) {
    objectiveVerdict = 'Bom';
    objectiveSummary = 'Segurou o ritmo até garantir a eliminação decisiva.';
  } else {
    objectiveVerdict = 'A melhorar';
    objectiveSummary = 'Avance até a cama rival e reforce a defesa da sua antes do rush.';
  }

  // 2. Combat pillar (Kills, deaths & damage)
  let combatVerdict: ReviewVerdict;
  let combatSummary: string;
  if (safeKills > safeDeaths && (safeDmgDealt >= 20 || stats.finalKill)) {
    combatVerdict = 'Excelente';
    combatSummary = `${safeKills} abate${safeKills === 1 ? '' : 's'} para ${safeDeaths} morte${safeDeaths === 1 ? '' : 's'}, causando ${safeDmgDealt} de dano.`;
  } else if (safeKills >= 1 && safeKills >= safeDeaths) {
    combatVerdict = 'Bom';
    combatSummary = `Trocas equilibradas (${safeKills} abate${safeKills === 1 ? '' : 's'}, ${safeDmgDealt} de dano causado).`;
  } else if (safeDmgDealt >= 12 || safeKills >= 1) {
    combatVerdict = 'Regular';
    combatSummary = `Causou ${safeDmgDealt} de dano, mas sofreu ${safeDeaths} eliminação${safeDeaths === 1 ? '' : 'ões'}.`;
  } else {
    combatVerdict = isForfeitWin ? 'Regular' : 'A melhorar';
    combatSummary = isForfeitWin
      ? 'Poucos confrontos diretos antes da saída do adversário.'
      : isFlatArena
        ? 'Pouca pressão em PvP; trabalhe o timing dos golpes, strafe e alcance no duelo.'
        : 'Pouca pressão em PvP; equipe espada e armadura melhor antes do duelo.';
  }

  // 3. Map control & building (or Duel efficiency on Flat Arena)
  const totalBlockActions = safeBlocksPlaced + safeBlocksBroken;
  let mapVerdict: ReviewVerdict;
  let mapSummary: string;
  if (isFlatArena) {
    const damageDiff = safeDmgDealt - safeDmgTaken;
    if (won && damageDiff >= 6) {
      mapVerdict = 'Excelente';
      mapSummary = `Saldo positivo de +${damageDiff} de dano em ${stats.durationSec}s na Arena Plana.`;
    } else if (safeDmgDealt >= safeDmgTaken && safeDmgDealt >= 10) {
      mapVerdict = 'Bom';
      mapSummary = `Boa troca de espaço e dano (${safeDmgDealt} causado vs ${safeDmgTaken} sofrido).`;
    } else if (safeDmgDealt >= 8 || isForfeitWin) {
      mapVerdict = 'Regular';
      mapSummary = `Trocas equilibradas em ${stats.durationSec}s; ajuste o espaçamento para reduzir dano sofrido.`;
    } else {
      mapVerdict = 'A melhorar';
      mapSummary = `Sofreu ${safeDmgTaken} de dano sem resposta suficiente nas trocas de espada.`;
    }
  } else if (safeBlocksPlaced >= 14 && safeBlocksBroken >= 2) {
    mapVerdict = 'Excelente';
    mapSummary = `${safeBlocksPlaced} blocos colocados e ${safeBlocksBroken} quebrados com ótimo controle de ponte.`;
  } else if (totalBlockActions >= 8) {
    mapVerdict = 'Bom';
    mapSummary = `${safeBlocksPlaced} blocos usados em pontes/defesa e ${safeBlocksBroken} removidos.`;
  } else if (totalBlockActions >= 3 || isForfeitWin) {
    mapVerdict = 'Regular';
    mapSummary = `${safeBlocksPlaced} bloco${safeBlocksPlaced === 1 ? '' : 's'} colocado${safeBlocksPlaced === 1 ? '' : 's'}; explore mais rotas e defesa.`;
  } else {
    mapVerdict = 'A melhorar';
    mapSummary = 'Quase nenhuma construção usada para pontes ou proteção da cama.';
  }

  // Overall Grade derived purely from the three verdicts + victory outcome
  const scoreMap: Record<ReviewVerdict, number> = {
    Excelente: 3,
    Bom: 2,
    Regular: 1,
    'A melhorar': 0,
  };
  const totalScore =
    scoreMap[objectiveVerdict] +
    scoreMap[combatVerdict] +
    scoreMap[mapVerdict] +
    (won ? 2 : 0);

  let grade: 'S' | 'A' | 'B' | 'C' = 'C';
  let headline = 'Partida concluída — há espaço claro para evoluir.';
  if (won && totalScore >= 10) {
    grade = 'S';
    headline = isFlatArena
      ? 'Atuação dominante: ritmo, espaçamento e combate sob controle.'
      : 'Atuação dominante: objetivo, combate e mapa sob controle.';
  } else if (totalScore >= 7) {
    grade = 'A';
    headline = won
      ? 'Ótima vitória com execução sólida na arena.'
      : 'Bom desempenho individual, mesmo sem confirmar a vitória.';
  } else if (totalScore >= 4) {
    grade = 'B';
    headline = won
      ? isFlatArena
        ? 'Vitória garantida, mas com margem para melhorar nas trocas de PvP.'
        : 'Vitória garantida, mas com margem para melhorar em trocas e mapa.'
      : isFlatArena
        ? 'Duelo competitivo — ajuste o strafe e o tempo dos hits para virar.'
        : 'Partida competitiva — ajuste o rush e a defesa para virar.';
  }

  return {
    grade,
    headline,
    pillars: [
      { key: 'objective', label: isFlatArena ? 'Duelo 1v1' : 'Objetivo & Cama', verdict: objectiveVerdict, summary: objectiveSummary },
      { key: 'combat', label: 'Combate PvP', verdict: combatVerdict, summary: combatSummary },
      { key: 'map', label: isFlatArena ? 'Posicionamento & Ritmo' : 'Construção & Controle', verdict: mapVerdict, summary: mapSummary },
    ],
  };
}
