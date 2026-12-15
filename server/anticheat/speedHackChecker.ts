import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { getSafeSetbackPos } from './setbackHelper';
import { buildRichViolation } from './violationDetailsHelper';

// Base player speed is 6.2 m/s. Sustained window average above 7.4 m/s catches 1.5x (9.3 m/s) while ignoring normal movement & lag bursts.
const LEGIT_SUSTAINED_SPEED = 7.4;
const SPEED_WINDOW_MS = 1200;

export function checkSpeedHack(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  _speed: number,
  dXZ: number,
  rawDelta: number,
  isKnockbackActive: boolean,
  isBurstPacket: boolean,
  isLagSpike: boolean,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): CheckResult | null {
  if (player.speedViolationScore === undefined) player.speedViolationScore = 0;
  if (player.speedAbusePoints === undefined) player.speedAbusePoints = 0;

  if (isKnockbackActive) {
    player.speedSamples = [];
    player.speedViolationScore = Math.max(0, player.speedViolationScore - 1.0);
    return null;
  }

  if (!player.speedSamples) player.speedSamples = [];
  const sampleDt = Math.max(0.01, Math.min(rawDelta > 0 ? rawDelta : 0.05, 0.6));
  player.speedSamples.push({ dXZ, dt: sampleDt, timestamp: now });
  player.speedSamples = player.speedSamples.filter(s => now - s.timestamp <= SPEED_WINDOW_MS);

  const totalTime = player.speedSamples.reduce((sum, s) => sum + s.dt, 0);
  const totalDist = player.speedSamples.reduce((sum, s) => sum + s.dXZ, 0);
  const avgSpeed = totalTime > 0 ? totalDist / totalTime : 0;
  const pingMargin = player.lastPing && player.lastPing > 150 ? Math.min(0.9, (player.lastPing - 150) * 0.005) : 0;
  const maxSpeedLimit = LEGIT_SUSTAINED_SPEED + pingMargin;
  const isBlatantBurst = player.speedSamples.length >= 3 && avgSpeed > maxSpeedLimit + 3.5 && totalDist > 1.6;
  if (!isBlatantBurst && (player.speedSamples.length < 5 || totalTime < 0.4)) {
    return null;
  }

  const isRecentLag = (now - (player.lastLagTime || 0)) < 1500;
  const isLagOrStutter = isLagSpike || isBurstPacket || isRecentLag;

  if (avgSpeed > maxSpeedLimit && totalDist > 1.6) {
    if (isLagOrStutter) {
      // Do not setback or store abuse during lag spikes or catch-up bursts
      return null;
    }

    const excess = avgSpeed - maxSpeedLimit;
    const scoreGain = Math.min(2.5, 0.65 + excess * 0.35);
    const abuseGain = Math.min(2.8, 0.35 + excess * 0.22);

    player.speedViolationScore += scoreGain;
    player.speedAbusePoints += abuseGain;

    if (player.speedViolationScore >= 2.2) {
      player.speedViolationScore = 0.9;
      player.speedSamples = [];

      return {
        allowed: false,
        setbackPos: getSafeSetbackPos(player, newPos, prevPos, false, roomBlocks),
        violation: buildRichViolation(
          player,
          'SPEED',
          'Sustained Speed Excess / Movement Speed Abuse',
          2.5,
          `Velocidade sustentada acima do normal: ${avgSpeed.toFixed(1)} m/s (Max: ${maxSpeedLimit.toFixed(1)} m/s) [Abuso acumulado: ${player.speedAbusePoints.toFixed(1)}]`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/speedHackChecker.ts',
          'ERR_SPEED_HACK',
          'Deslocamento horizontal sustentado acima da velocidade normal sem compensação de lag.'
        ),
      };
    }
  } else {
    player.speedViolationScore = Math.max(0, player.speedViolationScore - 0.6);
    player.speedAbusePoints = Math.max(0, player.speedAbusePoints - 0.015);
  }
  return null;
}
