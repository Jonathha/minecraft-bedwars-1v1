import { ServerPlayerData, CheckResult, Vector3D } from './types';
import { CombatHitPayload } from './combatDetector';
import { ServerAimbotDetector } from './serverAimbotDetector';

export function runAimbotMovementAnalysis(player: ServerPlayerData, rot: number): CheckResult {
  const result = ServerAimbotDetector.analyze(player, rot);
  if (result.detected) {
    return {
      allowed: false,
      violation: {
        category: 'COMBAT',
        rule: 'Aimbot / Unnatural Rotation Pattern',
        weight: 2.5,
        details: `${result.reason} (Confidence: ${(result.confidence * 100).toFixed(0)}%, Buffer: ${result.suspicionScore})`,
        file: 'server/anticheat/serverAimbotDetector.ts',
        error: 'ERR_AIMBOT_ROTATION_DETECTED',
        cause: 'Análise estatística do servidor detectou rotação mecânica compatível com Aimbot.',
        timestamp: Date.now(),
      },
    };
  }
  return { allowed: true };
}

export function runAimbotCombatAnalysis(
  player: ServerPlayerData,
  hitData: CombatHitPayload,
  targetPos?: Vector3D
): CheckResult {
  const currentYaw = typeof hitData.yaw === 'number' && Number.isFinite(hitData.yaw)
    ? hitData.yaw
    : hitData.lookDir
      ? Math.atan2(-hitData.lookDir.x, -hitData.lookDir.z)
      : hitData.dir
        ? Math.atan2(-hitData.dir.x, -hitData.dir.z)
        : (player.lastRot || 0);

  const pitch = typeof hitData.pitch === 'number' && Number.isFinite(hitData.pitch)
    ? hitData.pitch
    : (player.lastPitch || 0);

  const effectiveLookDir: Vector3D = hitData.lookDir || {
    x: -Math.sin(currentYaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(currentYaw) * Math.cos(pitch),
  };

  const result = ServerAimbotDetector.analyze(
    player,
    currentYaw,
    effectiveLookDir,
    targetPos,
    true
  );

  // Does not ban immediately. Gathers statistical proof across multiple hits
  if (result.detected) {
    return {
      allowed: false,
      violation: {
        category: 'COMBAT',
        rule: 'Aimbot / Unnatural Aim Mechanics',
        weight: 2.5,
        details: `${result.reason} (Confidence: ${(result.confidence * 100).toFixed(0)}%, Buffer: ${result.suspicionScore})`,
        file: 'server/anticheat/serverAimbotDetector.ts',
        error: 'ERR_AIMBOT_PATTERN_DETECTED',
        cause: 'Análise estatística do servidor confirmou padrão mecânico de mira automatizada.',
        timestamp: Date.now(),
      },
    };
  }

  return { allowed: true };
}
