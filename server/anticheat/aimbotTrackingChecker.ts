import { Vector3D } from './types';
import type { AimbotTrackingSample } from './aimbotTypes';
import { normalizeAngleDiff } from './aimbotSampleRecorder';

export function calculateAimOffsetToTarget(
  attackerPos: Vector3D,
  lookDir: Vector3D,
  targetPos: Vector3D
): number {
  const dX = targetPos.x - attackerPos.x;
  const dY = (targetPos.y + 1.1) - (attackerPos.y + 1.62);
  const dZ = targetPos.z - attackerPos.z;
  const dist = Math.hypot(dX, dY, dZ);
  if (dist < 0.1) return 0;

  const toX = dX / dist;
  const toY = dY / dist;
  const toZ = dZ / dist;

  const lookLen = Math.hypot(lookDir.x, lookDir.y, lookDir.z);
  if (lookLen < 0.001) return 0;

  const lX = lookDir.x / lookLen;
  const lY = lookDir.y / lookLen;
  const lZ = lookDir.z / lookLen;

  const dot = Math.max(-1, Math.min(1, lX * toX + lY * toY + lZ * toZ));
  return Math.acos(dot);
}

export function checkTrackingConsistency(
  offsets: number[],
  trackingSamples?: AimbotTrackingSample[]
): { suspicious: boolean; stdDev: number } {
  if (trackingSamples && trackingSamples.length > 0) {
    if (trackingSamples.length < 8) return { suspicious: false, stdDev: 0 };

    let targetDisp = 0;
    let attackerDisp = 0;
    let totalYawMove = 0;
    const first = trackingSamples[0];
    for (let i = 1; i < trackingSamples.length; i++) {
      const prev = trackingSamples[i - 1];
      const cur = trackingSamples[i];
      const tDist = Math.hypot(
        cur.targetPos.x - first.targetPos.x,
        cur.targetPos.y - first.targetPos.y,
        cur.targetPos.z - first.targetPos.z
      );
      if (tDist > targetDisp) targetDisp = tDist;
      const aDist = Math.hypot(
        cur.attackerPos.x - first.attackerPos.x,
        cur.attackerPos.y - first.attackerPos.y,
        cur.attackerPos.z - first.attackerPos.z
      );
      if (aDist > attackerDisp) attackerDisp = aDist;
      totalYawMove += Math.abs(normalizeAngleDiff(cur.yaw - prev.yaw));
    }

    // Hitting a stationary/frozen target while standing still is not aimbot tracking
    const hasRelativeMotion = targetDisp >= 0.5 || attackerDisp >= 0.5 || totalYawMove >= 0.25;
    if (!hasRelativeMotion) {
      return { suspicious: false, stdDev: 0 };
    }

    const vals = trackingSamples.map(s => s.offset);
    const mean = vals.reduce((acc, v) => acc + v, 0) / vals.length;
    const variance = vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / vals.length;
    const stdDev = Math.sqrt(variance);
    const isCenterLocked = mean < 0.075 && stdDev < 0.012;
    return {
      suspicious: isCenterLocked,
      stdDev: Number(stdDev.toFixed(4)),
    };
  }

  if (offsets.length < 8) return { suspicious: false, stdDev: 0 };

  const mean = offsets.reduce((acc, v) => acc + v, 0) / offsets.length;
  const variance = offsets.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / offsets.length;
  const stdDev = Math.sqrt(variance);

  const isCenterLocked = mean < 0.075 && stdDev < 0.012;
  return {
    suspicious: isCenterLocked,
    stdDev: Number(stdDev.toFixed(4)),
  };
}
