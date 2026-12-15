import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { getSafeSetbackPos } from './setbackHelper';
import { buildRichViolation } from './violationDetailsHelper';

// Real client sneak speed in playerMovementMath.ts is 6.2 * 0.38 = 2.356 m/s.
const SNEAK_INSTANT_LIMIT = 3.05;
const SNEAK_SUSTAINED_LIMIT = 2.85;
const SNEAK_ENTRY_GRACE_MS = 220;
const SNEAK_WINDOW_MS = 380;

export function checkSneakSpeed(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  speed: number,
  dXZ: number,
  rawDelta: number,
  isSneaking: boolean,
  isKnockbackActive: boolean,
  isLagSpike: boolean,
  isBurstPacket: boolean,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): CheckResult | null {
  if (player.sneakViolationScore === undefined) {
    player.sneakViolationScore = 0;
  }
  if (!player.sneakSamples) {
    player.sneakSamples = [];
  }

  if (!isSneaking) {
    if (!player.lastUnsneakTime) {
      player.lastUnsneakTime = now;
    }
    if (now - player.lastUnsneakTime > 600) {
      player.sneakStartTime = undefined;
    }
    player.sneakSamples = player.sneakSamples.filter(s => now - s.timestamp <= SNEAK_WINDOW_MS);
    player.sneakViolationScore = Math.max(0, player.sneakViolationScore - 0.25);
    return null;
  }
  player.lastUnsneakTime = undefined;

  if (!player.sneakStartTime) {
    player.sneakStartTime = now;
  }

  if (isKnockbackActive || now - player.sneakStartTime < SNEAK_ENTRY_GRACE_MS) {
    return null;
  }

  const dt = Math.max(0.02, Math.min(rawDelta > 0 ? rawDelta : 0.05, 0.25));
  if (!isLagSpike) {
    player.sneakSamples.push({ dXZ, dt, timestamp: now });
  }
  player.sneakSamples = player.sneakSamples.filter(s => now - s.timestamp <= SNEAK_WINDOW_MS);

  const pingMargin = player.lastPing && player.lastPing > 120 ? Math.min(0.65, (player.lastPing - 120) * 0.004) : 0;
  const instantLimit = SNEAK_INSTANT_LIMIT + pingMargin;
  const sustainedLimit = SNEAK_SUSTAINED_LIMIT + Math.min(0.45, pingMargin * 0.6);

  const instantExceeded = !isLagSpike && !isBurstPacket && dXZ > 0.08 && speed > instantLimit;

  let windowDt = 0;
  let windowDXZ = 0;
  for (const s of player.sneakSamples) {
    windowDt += s.dt;
    windowDXZ += s.dXZ;
  }
  const windowSpeed = windowDt >= 0.22 ? windowDXZ / windowDt : 0;
  const sustainedExceeded = windowDt >= 0.22 && windowSpeed > sustainedLimit;

  if (instantExceeded || sustainedExceeded) {
    const measuredSpeed = Math.max(instantExceeded ? speed : 0, sustainedExceeded ? windowSpeed : 0);
    const activeLimit = sustainedExceeded && windowSpeed - sustainedLimit >= (instantExceeded ? speed - instantLimit : 0)
      ? sustainedLimit
      : instantLimit;
    const excess = Math.max(0.15, measuredSpeed - activeLimit);
    const gain = (player.lastPing && player.lastPing > 180)
      ? Math.min(1.0, 0.45 + excess * 0.45)
      : Math.min(1.4, 0.65 + excess * 0.65);

    player.sneakViolationScore += gain;

    if (player.sneakViolationScore >= 2.2) {
      player.sneakViolationScore = 1.2;
      player.speedAbusePoints = (player.speedAbusePoints || 0) + 1;

      return {
        allowed: false,
        setbackPos: getSafeSetbackPos(player, newPos, prevPos, false, roomBlocks),
        violation: buildRichViolation(
          player,
          'SPEED',
          'Sneak Speed Hack / Shift Speed Exceeded',
          4.5,
          `Velocidade excessiva no Sneak: ${measuredSpeed.toFixed(2)} m/s (Máximo permitido: ${activeLimit.toFixed(2)} m/s) [Score: ${player.sneakViolationScore.toFixed(1)}]`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/sneakSpeedChecker.ts',
          'ERR_SNEAK_SPEED',
          'Velocidade horizontal com shift/agachamento ativo acima do limite físico.'
        ),
      };
    }
  } else if (!isLagSpike) {
    player.sneakViolationScore = Math.max(0, player.sneakViolationScore - 0.35);
  }

  return null;
}
