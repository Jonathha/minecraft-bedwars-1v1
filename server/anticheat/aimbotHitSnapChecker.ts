import { Vector3D } from './types';
import { ServerRotationSample } from './aimbotTypes';
import { normalizeAngleDiff } from './aimbotSampleRecorder';
import { calculateAimOffsetToTarget } from './aimbotTrackingChecker';

export interface HitSnapResult {
  isSnapOnHit: boolean;
  turnAngleDeg: number;
  accuracyOffsetRad: number;
}

export function checkSnapOnHit(
  attackerPos: Vector3D,
  currentYaw: number,
  lookDir: Vector3D,
  targetPos: Vector3D,
  samples: ServerRotationSample[] = [],
  prevYaw?: number
): HitSnapResult {
  const now = Date.now();
  let instantTurnDelta = prevYaw !== undefined ? Math.abs(normalizeAngleDiff(currentYaw - prevYaw)) : 0;
  let wasOffTargetInstantly = false;

  if (prevYaw !== undefined) {
    const prevLookDir = { x: -Math.sin(prevYaw), y: lookDir.y, z: -Math.cos(prevYaw) };
    const prevOffset = calculateAimOffsetToTarget(attackerPos, prevLookDir, targetPos);
    if (prevOffset > 0.42) {
      wasOffTargetInstantly = true;
    }
  }

  // Analisa apenas amostras imediatas (< 115ms) para diferenciar snap instantâneo de aimbot de giro humano normal
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    const age = now - s.timestamp;
    if (age >= 0 && age <= 115) {
      const delta = Math.abs(normalizeAngleDiff(currentYaw - s.yaw));
      if (delta > instantTurnDelta) instantTurnDelta = delta;

      const pastLookDir = { x: -Math.sin(s.yaw), y: lookDir.y, z: -Math.cos(s.yaw) };
      const pastOffset = calculateAimOffsetToTarget(attackerPos, pastLookDir, targetPos);
      if (pastOffset > 0.55) {
        wasOffTargetInstantly = true;
      }
    }
  }

  const offsetToTarget = calculateAimOffsetToTarget(attackerPos, lookDir, targetPos);

  // 1. Snap instantâneo (> ~39° = 0.68 rad em <=115ms) travando perto do centro (< 0.08 rad)
  const isSnapTurnToTarget = instantTurnDelta > 0.68 && offsetToTarget < 0.08;

  // 2. Estava mirando bem fora (> ~31° = 0.55 rad há <=115ms) e travou no alvo (< 0.06 rad)
  const isInstantLockOnAttack = wasOffTargetInstantly && instantTurnDelta > 0.52 && offsetToTarget < 0.06;

  // 3. Snap perfeito no centro exato do hitbox (< 0.04 rad) após giro brusco (> ~31° = 0.55 rad em <=115ms)
  const isPinpointSnap = instantTurnDelta > 0.55 && offsetToTarget < 0.04;

  const isSnapOnHit = isSnapTurnToTarget || isInstantLockOnAttack || isPinpointSnap;

  return {
    isSnapOnHit,
    turnAngleDeg: Number((instantTurnDelta * (180 / Math.PI)).toFixed(1)),
    accuracyOffsetRad: Number(offsetToTarget.toFixed(4)),
  };
}

