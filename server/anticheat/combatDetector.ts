import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { isServerRayBlockedByVoxels } from './serverWorldBlocks';

export interface CombatHitPayload {
  targetTeam: 'red' | 'blue';
  damage: number;
  dir: Vector3D;
  targetPos?: Vector3D;
  lookDir?: Vector3D;
  yaw?: number;
  pitch?: number;
}

/**
 * Server-side Combat, Reach & KillAura Detector
 * Detects:
 * - Wall-Hit (Attacking through solid voxel blocks / obstacles)
 * - Angle / FOV Hack (KillAura hitting outside of facing direction)
 * - Reach Hack (Attacking from > 3.9 blocks away)
 * - KillAura / Auto-Clicker (Extreme CPS attack speed)
 * - Damage Multiplier / Instant Kill Hacks (Abnormal damage values)
 */
export class CombatDetector {
  private static readonly MAX_REACH_DISTANCE = 4.5; // Distância olho -> hitbox (cobre 3.85m do cliente + defasagem de tick/knockback)
  private static readonly MAX_SINGLE_HIT_DAMAGE = 7; // Maior dano de arma do catálogo (espada de diamante)
  private static readonly SERVER_ATTACK_COOLDOWN_MS = 280; // Ligeiramente abaixo dos 320ms do cliente para absorver latência
  private static readonly TCP_JITTER_TOLERANCE_MS = 40; // Tolerância para jitter TCP sem prejudicar ataques legítimos
  private static readonly CPS_WINDOW_MS = 3000;
  private static readonly MAX_ATTACK_PACKETS_IN_3S = 22; // > 7.3 CPS sustentado por 3s (cliente limita a ~3.1 CPS / 320ms)

  public static checkHit(
    attacker: ServerPlayerData,
    attackerPos: Vector3D,
    hitData: CombatHitPayload,
    attackerTeam?: 'red' | 'blue',
    now: number = Date.now(),
    authoritativeTargetPos?: Vector3D,
    roomBlocks?: Array<{ x: number; y: number; z: number }>
  ): CheckResult {
    // Análise de chegada TCP: registra todos os pacotes de ataque numa janela de 3s para diferenciar jitter TCP de flood real
    const prevPacketTime = attacker.lastHitPacketTime || 0;
    const rawPacketDeltaMs = prevPacketTime > 0 ? now - prevPacketTime : 9999;
    attacker.lastHitPacketTime = now;

    if (!attacker.rawAttackTimestamps) attacker.rawAttackTimestamps = [];
    attacker.rawAttackTimestamps.push(now);
    attacker.rawAttackTimestamps = attacker.rawAttackTimestamps.filter(t => now - t <= this.CPS_WINDOW_MS);

    if (!attacker.rawAttackIntervals) attacker.rawAttackIntervals = [];
    const prevRawInterval = attacker.rawAttackIntervals.length > 0
      ? attacker.rawAttackIntervals[attacker.rawAttackIntervals.length - 1]
      : 9999;
    if (rawPacketDeltaMs < 650) {
      attacker.rawAttackIntervals.push(rawPacketDeltaMs);
      if (attacker.rawAttackIntervals.length > 24) attacker.rawAttackIntervals.shift();
    }

    const isTcpBunching =
      (rawPacketDeltaMs < 75 && prevRawInterval > 180) ||
      attacker.rawAttackTimestamps.length <= 20;

    // 0. Cooldown autoritativo de ataque (280ms no servidor vs 320ms no cliente, com folga para jitter TCP)
    const nextAllowed = attacker.nextAllowedAttackAt || 0;
    if (nextAllowed > 0 && now < nextAllowed - this.TCP_JITTER_TOLERANCE_MS) {
      // Só acusa Auto-Clicker se houver flood sustentado em 3s fora de rajada TCP
      if (!isTcpBunching && attacker.rawAttackTimestamps.length > this.MAX_ATTACK_PACKETS_IN_3S) {
        const count = attacker.rawAttackTimestamps.length;
        attacker.rawAttackTimestamps = [];
        attacker.autoClickerFlags = (attacker.autoClickerFlags || 0) + 1;
        return {
          allowed: false,
          violation: {
            category: 'COMBAT',
            rule: 'Auto-Clicker / Sustained CPS Flood',
            weight: 2.5,
            details: `Excesso sustentado de pacotes de ataque via TCP (${count} em 3s, > ${(this.MAX_ATTACK_PACKETS_IN_3S / 3).toFixed(1)} CPS)`,
            timestamp: now,
          },
        };
      }
      return { allowed: false };
    }

    // 1. Team check (Cannot attack own team member in 1v1 Bed Wars)
    if (attackerTeam && hitData.targetTeam === attackerTeam) {
      return {
        allowed: false,
        violation: {
          category: 'COMBAT',
          rule: 'Friendly Fire / Invalid Target',
          weight: 2.0,
          details: `Attempted to hit own team member (${attackerTeam})`,
          timestamp: now,
        },
      };
    }

    // 2. Damage Hack / Weapon Ownership & One-Hit Kill Mod Check
    const maxAllowedDamage = Math.min(this.MAX_SINGLE_HIT_DAMAGE, attacker.maxWeaponDamage || 4);
    if (hitData.damage > maxAllowedDamage || hitData.damage <= 0) {
      return {
        allowed: false,
        violation: {
          category: 'COMBAT',
          rule: 'Damage Hack / Abnormal Hit Value',
          weight: 5.0,
          details: `Sent abnormal damage value of ${hitData.damage} (max allowed for owned weapon: ${maxAllowedDamage})`,
          timestamp: now,
        },
      };
    }

    // 3. Combat Reach & Line-of-Sight Checks
    const targetPos = authoritativeTargetPos || hitData.targetPos;
    if (targetPos) {
      const attackerEyePos = {
        x: attackerPos.x,
        y: attackerPos.y + 1.62,
        z: attackerPos.z,
      };
      const dX = targetPos.x - attackerPos.x;
      const dZ = targetPos.z - attackerPos.z;

      // Mede do olho do atacante até o ponto mais próximo da hitbox 3D do alvo (não centro-a-centro dos pés)
      const boxHalfW = 0.42;
      const closestX = Math.max(targetPos.x - boxHalfW, Math.min(attackerEyePos.x, targetPos.x + boxHalfW));
      const closestY = Math.max(targetPos.y, Math.min(attackerEyePos.y, targetPos.y + 1.85));
      const closestZ = Math.max(targetPos.z - boxHalfW, Math.min(attackerEyePos.z, targetPos.z + boxHalfW));
      const reachDistance = Math.hypot(
        closestX - attackerEyePos.x,
        closestY - attackerEyePos.y,
        closestZ - attackerEyePos.z
      );

      // Reach check
      if (reachDistance > this.MAX_REACH_DISTANCE) {
        return {
          allowed: false,
          violation: {
            category: 'COMBAT',
            rule: 'Combat Reach / Far Hit',
            weight: 4.5,
            details: `Hit target from ${reachDistance.toFixed(2)} blocks away (max: ${this.MAX_REACH_DISTANCE}m)`,
            timestamp: now,
          },
        };
      }

      // Test 3 points on victim: Head, Chest, Feet
      const targetHead = { x: targetPos.x, y: targetPos.y + 1.5, z: targetPos.z };
      const targetChest = { x: targetPos.x, y: targetPos.y + 1.1, z: targetPos.z };
      const targetFeet = { x: targetPos.x, y: targetPos.y + 0.3, z: targetPos.z };

      const headBlocked = isServerRayBlockedByVoxels(attackerEyePos, targetHead, roomBlocks);
      const chestBlocked = isServerRayBlockedByVoxels(attackerEyePos, targetChest, roomBlocks);
      const feetBlocked = isServerRayBlockedByVoxels(attackerEyePos, targetFeet, roomBlocks);

      if (headBlocked && chestBlocked && feetBlocked) {
        return {
          allowed: false,
        };
      }

      // 4. Direction / Look Angle Check (KillAura / Blind attack detector)
      const distXZ = Math.hypot(dX, dZ);
      if (distXZ > 0.4) {
        // Direção vem da rotação já conhecida pelo servidor, não do `dir` enviado no golpe
        let lookX = -Math.sin(attacker.lastRot || 0);
        let lookZ = -Math.cos(attacker.lastRot || 0);
        const lookLen = Math.hypot(lookX, lookZ);

        if (lookLen > 0.01) {
          lookX /= lookLen;
          lookZ /= lookLen;
          const toTargetX = dX / distXZ;
          const toTargetZ = dZ / distXZ;
          const dot = Math.max(-1, Math.min(1, lookX * toTargetX + lookZ * toTargetZ));
          const angleDeg = Math.acos(dot) * (180 / Math.PI);

          // If the attacker is looking more than 38 degrees away from the target
          if (angleDeg > 38) {
            return {
              allowed: false,
              violation: {
                category: 'COMBAT',
                rule: 'Angle / Impossible Attack Direction (KillAura)',
                weight: 4.0,
                details: `Attack direction was ${angleDeg.toFixed(1)}° off-target (max: 38°)`,
                timestamp: now,
              },
            };
          }
        }
      }

      // 4b. 3D Pitch Look-Cone check (catches looking straight up/down or FreeCam hitting from above/below)
      if (attacker.lastPitch !== undefined && reachDistance > 0.9) {
        const yaw = attacker.lastRot || 0;
        const pitch = attacker.lastPitch;
        const cosPitch = Math.cos(pitch);
        const lx = -Math.sin(yaw) * cosPitch;
        const ly = Math.sin(pitch);
        const lz = -Math.cos(yaw) * cosPitch;

        const points = [targetHead, targetChest, targetFeet];
        let bestDot = -1;
        for (const pt of points) {
          const vx = pt.x - attackerEyePos.x;
          const vy = pt.y - attackerEyePos.y;
          const vz = pt.z - attackerEyePos.z;
          const vLen = Math.hypot(vx, vy, vz);
          if (vLen > 0.01) {
            const dot3 = (lx * vx + ly * vy + lz * vz) / vLen;
            if (dot3 > bestDot) bestDot = dot3;
          }
        }
        const angle3dDeg = Math.acos(Math.max(-1, Math.min(1, bestDot))) * (180 / Math.PI);
        if (angle3dDeg > 52) {
          return {
            allowed: false,
            violation: {
              category: 'COMBAT',
              rule: 'Angle / 3D Pitch Cone (KillAura / FreeCam)',
              weight: 4.0,
              details: `Ataque fora do cone 3D de visão (${angle3dDeg.toFixed(1)}°, máx: 52°)`,
              timestamp: now,
            },
          };
        }
      }
    }

    // 5. CPS sustentado (3s) e Macro robótico (tolerante ao cooldown de 140ms e ao jitter TCP)
    if (attacker.rawAttackTimestamps.length > this.MAX_ATTACK_PACKETS_IN_3S) {
      const count = attacker.rawAttackTimestamps.length;
      attacker.rawAttackTimestamps = [];
      attacker.autoClickerFlags = (attacker.autoClickerFlags || 0) + 1;
      return {
        allowed: false,
        violation: {
          category: 'COMBAT',
          rule: 'Auto-Clicker / Sustained CPS Flood',
          weight: 2.5,
          details: `Executou ${count} pacotes de ataque em 3s (limite: ${this.MAX_ATTACK_PACKETS_IN_3S})`,
          timestamp: now,
        },
      };
    }

    const acceptedDeltaMs = attacker.lastAttackTime > 0 ? now - attacker.lastAttackTime : 9999;
    if (acceptedDeltaMs < 450) {
      attacker.attackIntervals = attacker.attackIntervals || [];
      attacker.attackIntervals.push(acceptedDeltaMs);
      if (attacker.attackIntervals.length > 22) attacker.attackIntervals.shift();

      if (attacker.attackIntervals.length >= 16) {
        const recent = attacker.attackIntervals;
        const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
        const variance = recent.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / recent.length;
        const stdDev = Math.sqrt(variance);
        const isRoboticOutsideCooldown = (mean < 260 || mean > 345) && mean < 450 && stdDev < 1.5;

        if (isRoboticOutsideCooldown) {
          attacker.autoClickerFlags = (attacker.autoClickerFlags || 0) + 1;
          attacker.attackIntervals = [];
          return {
            allowed: false,
            violation: {
              category: 'COMBAT',
              rule: 'Auto-Clicker / Macro Intervalo Robótico',
              weight: 2.5,
              details: `Cliques com variação robótica constante em ${recent.length} ataques (média=${mean.toFixed(1)}ms, desvio=${stdDev.toFixed(2)}ms)`,
              timestamp: now,
            },
          };
        }
      }
    }

    attacker.lastAttackTime = now;
    const effectiveBase = Math.min(Math.max(now, nextAllowed), now + this.TCP_JITTER_TOLERANCE_MS);
    attacker.nextAllowedAttackAt = effectiveBase + this.SERVER_ATTACK_COOLDOWN_MS;
    return { allowed: true };
  }
}
