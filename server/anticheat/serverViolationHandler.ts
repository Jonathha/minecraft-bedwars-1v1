import { WebSocket } from 'ws';
import { ServerPlayerData, ServerViolation } from './types';
import { ClientSocket, matches } from '../matchmaking';
import { captureWatchedPlayerMetrics } from '../reportAnalyzer';
import { BLACKLIST_DURATION_MS, recordBan, recordBlacklist, recordSuspicionWatch } from '../reportStore';

export function handleServerViolation(
  ws: WebSocket,
  player: ServerPlayerData,
  violation: ServerViolation,
  kickThreshold: number
): void {
  const now = Date.now();
  const isPlacementError = violation.category === 'PLACEMENT';
  // Cada VL possui seu tempo separado (salvo por 3 segundos a mais: 5s + 3s = 8s); erros de bloco não acumulam punição
  if (!isPlacementError) {
    violation.expiresAt = now + 8000;
    player.violations.push(violation);
    if (player.violations.length > 50) player.violations.shift();
  }

  // Recalcula o nível de violação com base nas infrações não expiradas
  player.violationLevel = player.violations
    .filter(v => (v.expiresAt || (v.timestamp + 8000)) > now)
    .reduce((sum, v) => sum + v.weight, 0);

  const isMovementCategory =
    violation.category === 'FLY' ||
    violation.category === 'SPEED' ||
    violation.category === 'FAKE_LAG' ||
    violation.category === 'TELEPORT';

  if (!isPlacementError) {
    player.cumulativeSuspicion = (player.cumulativeSuspicion || 0) + violation.weight;
    if (isMovementCategory) {
      player.setbackStreak = (player.setbackStreak || 0) + 1;
    }
  }

  // Em produção o cliente não recebe regra, limites nem arquivos (ANTICHEAT_DEBUG=1 reativa para testes)
  const hideDetails = process.env.NODE_ENV === 'production' && process.env.ANTICHEAT_DEBUG !== '1';

  if (ws.readyState === WebSocket.OPEN && hideDetails) {
    ws.send(JSON.stringify({
      type: 'anticheat:flag',
      rule: violation.category,
      details: '',
      vl: player.violationLevel,
      category: violation.category,
      error: 'ERR_ANTICHEAT',
      file: '',
      cause: '',
      timestamp: violation.timestamp || now
    }));
  } else if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'anticheat:flag',
      rule: violation.rule,
      details: violation.details,
      vl: player.violationLevel,
      category: violation.category,
      error: violation.error || 'ERR_ILLEGAL_MOVEMENT',
      file: violation.file || 'server/anticheat/flyDetector.ts',
      cause: violation.cause || 'Movimento rejeitado pelas regras de física do servidor.',
      playerPos: violation.playerPos,
      blockSupport: violation.blockSupport,
      ping: violation.ping !== undefined ? violation.ping : player.lastPing,
      fps: violation.fps !== undefined ? violation.fps : player.lastFps,
      rttInfo: violation.rttInfo || (player.lastPing !== undefined ? `Latência Data Center (us-east1): ${player.lastPing}ms` : undefined),
      timestamp: violation.timestamp || now
    }));
  }

  // Erros de colocação de bloco apenas rejeitam o bloco e notificam, sem gerar kick/ban ou acionar denúncia
  if (isPlacementError) return;

  // Atualiza métricas de pico para análise pendente (sem punição instantânea — o servidor finaliza após 30s a 2 min)
  if (player.underReportWatch) {
    captureWatchedPlayerMetrics(player);
  }

  // Só bane ou expulsa por abuso prolongado acumulado no servidor ou setbacks persistentes repetidos (nunca por lag ou velocidade fixa isolada)
  const speedAbuse = player.speedAbusePoints || 0;
  const streak = player.setbackStreak || 0;
  const cumSuspicion = player.cumulativeSuspicion || 0;
  const autoClickerFlags = player.autoClickerFlags || 0;
  const aimbotFlags = player.aimbotFlags || 0;

  // Se o jogador já tinha suspeita salva de partidas anteriores e voltou a trapacear nesta partida, escala para kick/blacklist/ban
  if (player.persistentWatchlist) {
    const heavyRepeat =
      cumSuspicion >= 17.0 ||
      speedAbuse >= 7.5 ||
      autoClickerFlags >= 5 ||
      aimbotFlags >= 4;
    const moderateRepeat =
      cumSuspicion >= 10.0 ||
      speedAbuse >= 4.0 ||
      autoClickerFlags >= 3 ||
      aimbotFlags >= 2;

    if (heavyRepeat) {
      const cws = ws as ClientSocket;
      const banReason = hideDetails
        ? 'Banned by Anti-Cheat'
        : `Banido por reincidência em monitoramento (${violation.rule})`;
      recordBan(cws.sessionId, cws.name || 'Jogador', banReason, player.persistentWatchlist.lastReportId, cws.clientId);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'anticheat:ban',
          reason: banReason,
          vl: player.violationLevel,
          details: hideDetails ? '' : violation.details
        }));
        ws.close(4002, 'Banned by Anti-Cheat');
      }
      return;
    }

    if (moderateRepeat) {
      const cws = ws as ClientSocket;
      if (player.persistentWatchlist.strikes >= 2) {
        const blReason = `Você está na Blacklist por 6 dias por reincidência suspeita (${violation.rule}).`;
        recordBlacklist(cws.sessionId, cws.clientId, cws.name || 'Jogador', blReason, BLACKLIST_DURATION_MS, player.persistentWatchlist.lastReportId);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'anticheat:ban',
            reason: blReason,
            vl: player.violationLevel,
            details: hideDetails ? '' : violation.details
          }));
          ws.close(4002, 'Blacklisted');
        }
        return;
      }

      recordSuspicionWatch({
        sessionId: cws.sessionId,
        clientId: cws.clientId,
        name: cws.name || 'Jogador',
        suspicionDelta: cumSuspicion,
        reason: violation.rule,
        reportId: player.persistentWatchlist.lastReportId,
      });
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'anticheat:kick',
          reason: hideDetails
            ? 'Kicked by Anti-Cheat'
            : `Expulso por comportamento suspeito monitorado: ${violation.rule}`,
          details: hideDetails ? '' : violation.details
        }));
        ws.close(4001, 'Kicked by Anti-Cheat');
      }
      return;
    }
  }

  const shouldBanForMovement =
    (streak >= 6 && cumSuspicion >= 20.0) ||
    (cumSuspicion >= 28.0 && player.violationLevel >= 22.0);
  const shouldBanForSpeedAbuse = speedAbuse >= 13.0;
  const shouldBanForAutoClicker = autoClickerFlags >= 8;

  if (shouldBanForMovement || shouldBanForSpeedAbuse || shouldBanForAutoClicker) {
    const cws = ws as ClientSocket;
    const banReason = hideDetails ? 'Banned by Anti-Cheat' : `Banido por Abuso Contínuo: ${violation.rule}`;
    recordBan(cws.sessionId, cws.name || 'Jogador', banReason, undefined, cws.clientId);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'anticheat:ban',
        reason: banReason,
        vl: player.violationLevel,
        details: hideDetails ? '' : violation.details
      }));
      ws.close(4002, 'Banned by Anti-Cheat');
    }
    return;
  }

  const shouldKickForMovement =
    (streak >= 4 && cumSuspicion >= 12.0) ||
    (cumSuspicion >= 18.0 && player.violationLevel >= 14.0);
  const shouldKickForSpeedAbuse = speedAbuse >= 7.0;
  const shouldKickForAutoClicker = autoClickerFlags >= 5;

  if (shouldKickForMovement || shouldKickForSpeedAbuse || shouldKickForAutoClicker) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'anticheat:kick',
        reason: hideDetails ? 'Kicked by Anti-Cheat' : `Expulso por Abuso Persistente: ${violation.rule}`,
        details: hideDetails ? '' : violation.details
      }));
      ws.close(4001, 'Kicked by Anti-Cheat');
    }
    return;
  }
}
