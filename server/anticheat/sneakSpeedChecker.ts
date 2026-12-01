import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { getSafeSetbackPos } from './setbackHelper';
import { buildRichViolation } from './violationDetailsHelper';

export function checkSneakSpeed(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  speed: number,
  dXZ: number,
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

  if (isLagSpike || isBurstPacket) {
    return null;
  }

  const pingMargin = player.lastPing && player.lastPing > 120 ? Math.min(2.0, (player.lastPing - 120) * 0.01) : 0;
  const sneakLimit = 5.2 + pingMargin;

  if (isSneaking && !isKnockbackActive && speed > sneakLimit && dXZ > 0.6) {
    const excess = speed - sneakLimit;
    player.sneakViolationScore += (player.lastPing && player.lastPing > 180) ? Math.min(excess / 3.0, 0.9) : Math.min(excess / 2.0, 1.4);

    if (player.sneakViolationScore > 3.4) {
      player.sneakViolationScore = 2.0;

      return {
        allowed: false,
        setbackPos: getSafeSetbackPos(player, newPos, prevPos, false, roomBlocks),
        violation: buildRichViolation(
          player,
          'SPEED',
          'Sneak Speed Hack / Shift Speed Exceeded',
          4.5,
          `Velocidade excessiva no Sneak: ${speed.toFixed(1)} m/s (Máximo permitido: ${sneakLimit.toFixed(1)} m/s) [Score: ${player.sneakViolationScore.toFixed(1)}]`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/sneakSpeedChecker.ts',
          'ERR_SNEAK_SPEED',
          'Velocidade horizontal com shift/agachamento ativo acima do limite físico.'
        ),
      };
    }
  } else {
    player.sneakViolationScore = Math.max(0, player.sneakViolationScore - 0.7);
  }
  return null;
}

