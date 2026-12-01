import { ServerRotationSample } from './aimbotTypes';

export function checkInstantSnap(samples: ServerRotationSample[]): { suspicious: boolean; snapRatio: number } {
  if (samples.length < 4) return { suspicious: false, snapRatio: 0 };

  const len = samples.length;
  const current = samples[len - 1];
  const previous = samples[len - 2];
  const beforePrev = samples[len - 3];

  const currentDelta = Math.abs(current.deltaYaw);
  const prevDelta = Math.abs(previous.deltaYaw);
  const beforeDelta = Math.abs(beforePrev.deltaYaw);

  // Detect: Calm/Slow rotation -> Instant huge robotic snap (>0.95 rad / ~54 deg in 50ms) -> Immediate dead stop (<0.015 rad)
  const isSuddenSnap = prevDelta > 0.95 && beforeDelta < 0.12;
  const isInstantDeadStop = currentDelta < 0.015;

  if (isSuddenSnap && isInstantDeadStop) {
    const snapRatio = prevDelta / Math.max(0.001, currentDelta);
    return {
      suspicious: true,
      snapRatio: Number(snapRatio.toFixed(2)),
    };
  }

  // Detect extreme 1-packet rotation jump (> 88° in 50ms followed by dead stop)
  if (prevDelta > 1.55 && currentDelta < 0.02) {
    return {
      suspicious: true,
      snapRatio: Number((prevDelta / Math.max(0.001, currentDelta)).toFixed(2)),
    };
  }

  // Angular jerk check: extreme acceleration followed by dead stop
  const accel1 = Math.abs(previous.accelYaw);
  const accel2 = Math.abs(current.accelYaw);
  if (accel1 > 1.2 && accel2 > 1.2 && currentDelta < 0.01) {
    return {
      suspicious: true,
      snapRatio: Number((accel1 + accel2).toFixed(2)),
    };
  }

  return { suspicious: false, snapRatio: 0 };
}
