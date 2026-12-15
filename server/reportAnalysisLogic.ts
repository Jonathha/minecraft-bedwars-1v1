import type { ServerPlayerData } from './anticheat/types';
import type { ReportMetricsSnapshot, ReportReason, StoredWatchEntry } from './reportStore';

export interface ForensicInput {
  totalHits: number;
  rapidHitBursts: number;
  extremeAimSnaps: number;
  farReachHits: number;
}

export interface SuspicionAnalysisResult {
  level: 'none' | 'moderate' | 'high' | 'confirmed';
  alreadyFlaggedAsSuspect: boolean;
  strongCheatMetrics: boolean;
  score: number;
  indicators: string[];
  reasonAligned: boolean;
}

function summarizeCategories(violations: string[]): Set<string> {
  const cats = new Set<string>();
  for (const entry of violations) {
    const colonIdx = entry.indexOf(':');
    if (colonIdx > 0) cats.add(entry.slice(0, colonIdx));
  }
  return cats;
}

export function analyzeTargetSuspicion(params: {
  reason: ReportReason;
  metrics: ReportMetricsSnapshot;
  liveData?: ServerPlayerData;
  priorWatch?: StoredWatchEntry;
  recentReportsCount?: number;
  forensic?: ForensicInput;
}): SuspicionAnalysisResult {
  const { reason, metrics, liveData, priorWatch, recentReportsCount = 0, forensic } = params;

  const vl = Math.max(metrics.vl || 0, liveData?.violationLevel || 0);
  const cum = Math.max(metrics.cumulativeSuspicion || 0, liveData?.cumulativeSuspicion || 0);
  const streak = Math.max(metrics.setbackStreak || 0, liveData?.setbackStreak || 0);
  const speedAbuse = Math.max(metrics.speedAbusePoints || 0, liveData?.speedAbusePoints || 0);
  const autoClicks = Math.max(metrics.autoClickerFlags || 0, liveData?.autoClickerFlags || 0);
  const aimbots = Math.max(metrics.aimbotFlags || 0, liveData?.aimbotFlags || 0);
  const suspendedMs = liveData?.suspendedDuration || 0;

  const recentViolations = metrics.recentViolations?.length
    ? metrics.recentViolations
    : (liveData?.violations || []).slice(-10).map(v => `${v.category}:${v.rule}`);
  const categories = summarizeCategories(recentViolations);

  const snaps = forensic?.extremeAimSnaps || 0;
  const bursts = forensic?.rapidHitBursts || 0;
  const farReach = forensic?.farReachHits || 0;
  const forensicScore = snaps + bursts + farReach;

  const hasWatchHistory = Boolean(priorWatch && (priorWatch.strikes >= 1 || priorWatch.suspicionScore >= 6));
  const hasPersistentWatch = Boolean(liveData?.persistentWatchlist && liveData.persistentWatchlist.strikes >= 1);
  const alreadyFlaggedAsSuspect = hasWatchHistory || hasPersistentWatch || recentReportsCount >= 2;

  let reasonAligned = false;
  if (reason === 'AUTO_CLICKER' && (autoClicks >= 2 || bursts >= 2)) reasonAligned = true;
  if (reason === 'FLY_SPEED' && (speedAbuse >= 2.5 || streak >= 3 || categories.has('FLY') || categories.has('SPEED') || categories.has('TELEPORT'))) reasonAligned = true;
  if (reason === 'KILLAURA_REACH' && (aimbots >= 1 || snaps >= 2 || farReach >= 2 || categories.has('COMBAT'))) reasonAligned = true;
  if (reason === 'HACK' && (cum >= 8 || vl >= 6 || autoClicks >= 2 || aimbots >= 1 || speedAbuse >= 2.5)) reasonAligned = true;

  const indicators: string[] = [];
  if (hasWatchHistory || hasPersistentWatch) {
    const strikes = Math.max(priorWatch?.strikes || 0, liveData?.persistentWatchlist?.strikes || 0);
    indicators.push(`Histórico prévio de monitoramento no servidor (${strikes} registro${strikes > 1 ? 's' : ''} anterior${strikes > 1 ? 'es' : ''})`);
  }
  if (recentReportsCount >= 2) {
    indicators.push(`Múltiplas denúncias recentes registradas por diferentes jogadores (${recentReportsCount})`);
  }
  if (speedAbuse >= 2.5 || streak >= 3 || categories.has('FLY') || categories.has('SPEED') || categories.has('TELEPORT')) {
    indicators.push('Irregularidades de movimentação, velocidade ou física aérea detectadas pelo servidor');
  }
  if (aimbots >= 1 || snaps >= 2 || farReach >= 2 || categories.has('COMBAT')) {
    indicators.push('Padrões anômalos de combate, alcance ou travamento de mira identificados');
  }
  if (autoClicks >= 2 || bursts >= 2) {
    indicators.push('Cadência de cliques/ataques incompatível com entrada manual humana');
  }
  if (suspendedMs >= 1500 || categories.has('FAKE_LAG')) {
    indicators.push('Oscilações suspeitas de envio de pacotes e dessincronização artificial');
  }
  if (indicators.length === 0 && (cum >= 6 || vl >= 5)) {
    indicators.push('Acúmulo de alertas técnicos no sistema anti-cheat durante a partida');
  }

  let score =
    cum * 1.15 +
    vl * 0.65 +
    speedAbuse * 1.6 +
    streak * 1.4 +
    autoClicks * 3.0 +
    aimbots * 3.4 +
    forensicScore * 2.5 +
    (hasWatchHistory ? 6.0 + Math.min(8, (priorWatch?.strikes || 1) * 2.5) : 0) +
    (recentReportsCount >= 2 ? 4.0 : 0) +
    (reasonAligned ? 3.0 : 0) +
    (categories.size >= 2 ? 3.5 : 0);

  score = Number(score.toFixed(1));

  const isConfirmed =
    (cum >= 24.0 && vl >= 17.0) ||
    speedAbuse >= 10.5 ||
    (streak >= 6 && cum >= 20.0) ||
    autoClicks >= 6 ||
    aimbots >= 5 ||
    snaps >= 5 ||
    bursts >= 6 ||
    farReach >= 5 ||
    (hasWatchHistory && (cum >= 16.0 || speedAbuse >= 6.5 || autoClicks >= 4 || aimbots >= 3));

  const strongCheatMetrics =
    isConfirmed ||
    cum >= 11.0 ||
    vl >= 9.0 ||
    speedAbuse >= 4.0 ||
    streak >= 4 ||
    autoClicks >= 3 ||
    aimbots >= 2 ||
    forensicScore >= 3 ||
    (alreadyFlaggedAsSuspect && (cum >= 6.5 || vl >= 5.5 || speedAbuse >= 2.2 || autoClicks >= 2 || aimbots >= 1 || reasonAligned));

  let level: SuspicionAnalysisResult['level'] = 'none';
  if (isConfirmed) level = 'confirmed';
  else if (strongCheatMetrics) level = 'high';
  else if (cum >= 5.5 || vl >= 4.5 || speedAbuse >= 2.0 || autoClicks >= 1 || aimbots >= 1 || hasWatchHistory || forensicScore >= 1) level = 'moderate';

  return {
    level,
    alreadyFlaggedAsSuspect,
    strongCheatMetrics,
    score,
    indicators,
    reasonAligned,
  };
}

export function buildInitialReportMessages(params: {
  targetName: string;
  analysis: SuspicionAnalysisResult;
  isPostMatch?: boolean;
}): {
  immediateMessage: string;
  mailboxSummary: string;
} {
  const { targetName, analysis, isPostMatch } = params;
  const windowLabel = isPostMatch ? 'na revisão pós-partida' : 'em andamento (30s a 2 min)';

  if (analysis.level === 'confirmed' || analysis.level === 'high') {
    const bullets = analysis.indicators.slice(0, 4).map(item => `• ${item}`).join('\n');
    const preStatus = analysis.alreadyFlaggedAsSuspect
      ? `Nossa verificação preliminar apontou que ${targetName} já constava como suspeito no servidor e apresenta métricas fortes compatíveis com possível uso de trapaça:`
      : `Nossa verificação preliminar identificou que ${targetName} apresenta métricas elevadas compatíveis com possível uso de trapaça nesta partida:`;

    const immediateMessage =
      `Lamentamos pelo transtorno enfrentado nesta partida.\n\n` +
      `${preStatus}\n` +
      (bullets ? `${bullets}\n\n` : '\n') +
      `Sua denúncia recebeu prioridade na fila de análise conclusiva (${windowLabel}). Assim que a revisão técnica for finalizada, você receberá o resultado completo no seu Correio.`;

    const mailboxSummary =
      `Lamentamos pelo ocorrido na partida contra ${targetName}.\n\n` +
      `Pré-análise do servidor:\n` +
      `${preStatus}\n` +
      (bullets ? `${bullets}\n\n` : '\n') +
      `Status atual: Análise aprofundada em andamento (30s a 2 min) para definição da medida aplicável.`;

    return { immediateMessage, mailboxSummary };
  }

  if (analysis.level === 'moderate') {
    const bullets = analysis.indicators.slice(0, 3).map(item => `• ${item}`).join('\n');
    const immediateMessage =
      `Denúncia registrada contra ${targetName}.\n\n` +
      `O servidor identificou alguns sinais atípicos preliminares e iniciou o monitoramento detalhado (${windowLabel}):\n` +
      (bullets ? `${bullets}\n\n` : '\n') +
      `O parecer definitivo será enviado automaticamente ao seu Correio após a conclusão da análise.`;

    const mailboxSummary =
      `Denúncia em análise detalhada contra ${targetName}.\n\n` +
      `Sinais preliminares em verificação:\n` +
      (bullets ? `${bullets}\n\n` : '• Coleta de telemetria de movimentação, combate e pacotes em andamento.\n\n') +
      `Aguarde de 30s a 2 min pelo retorno final do servidor.`;

    return { immediateMessage, mailboxSummary };
  }

  const immediateMessage =
    `Denúncia registrada contra ${targetName}.\n\n` +
    `O servidor está analisando os registros de movimentação, combate e interação da partida (${windowLabel}).\n` +
    `O resultado completo será enviado ao seu Correio assim que a verificação terminar.`;

  const mailboxSummary =
    `Denúncia recebida contra ${targetName}.\n\n` +
    `O servidor está revisando a telemetria completa da partida (30s a 2 min) para verificar qualquer irregularidade.`;

  return { immediateMessage, mailboxSummary };
}

export function buildFinalVerdictSummary(params: {
  verdict: 'banned' | 'blacklisted' | 'monitoring_saved' | 'completed_clean';
  targetName: string;
  analysis: SuspicionAnalysisResult;
  remainingText?: string;
}): string {
  const { verdict, targetName, analysis, remainingText } = params;
  const bullets = (analysis.indicators.length > 0
    ? analysis.indicators
    : ['Anomalias técnicas confirmadas pelos módulos de verificação do servidor'])
    .slice(0, 4)
    .map(i => `• ${i}`)
    .join('\n');

  if (verdict === 'banned') {
    return (
      `Lamentamos pelo transtorno causado durante a partida contra ${targetName}.\n\n` +
      `Conclusão da Análise:\n` +
      `O servidor confirmou que ${targetName} realmente apresentava comportamento compatível com uso de trapaça.\n\n` +
      `Evidências identificadas:\n${bullets}\n\n` +
      `Medida aplicada:\n` +
      `Banimento permanente registrado pelo servidor e encerramento imediato da sessão do infrator. Obrigado por contribuir para partidas mais justas.`
    );
  }

  if (verdict === 'blacklisted') {
    return (
      `Lamentamos pela experiência negativa na partida contra ${targetName}.\n\n` +
      `Conclusão da Análise:\n` +
      `As métricas do servidor indicaram forte probabilidade de uso de trapaça ou vantagem indevida.\n\n` +
      `Sinais detectados:\n${bullets}\n\n` +
      `Medida aplicada:\n` +
      `Restrição aplicada na Blacklist do servidor por 6 dias (${remainingText || '6 dias'}), com escalonamento automático para banimento em caso de nova infração.`
    );
  }

  if (verdict === 'monitoring_saved') {
    return (
      `Agradecemos pela denúncia enviada contra ${targetName}.\n\n` +
      `Conclusão da Análise:\n` +
      `O servidor detectou indícios moderados de comportamento atípico, mas manteve cautela para evitar punição injusta em caso de instabilidade pontual.\n\n` +
      `Registros observados:\n${bullets}\n\n` +
      `Medida aplicada:\n` +
      `O jogador foi incluído no monitoramento prioritário do servidor. Caso volte a gerar alertas suspeitos nas próximas partidas, a punição será aplicada automaticamente.`
    );
  }

  return (
    `Análise concluída para a denúncia contra ${targetName}.\n\n` +
    `Conclusão da Análise:\n` +
    `Após verificar os registros de movimentação, combate, cliques e colocação de blocos desta partida, o servidor não identificou métricas suficientes para confirmar trapaça dentro da tolerância normal de rede.\n\n` +
    `Situação:\n` +
    `Nenhuma punição foi aplicada no momento, mas o histórico permanece registrado para referência futura.`
  );
}
