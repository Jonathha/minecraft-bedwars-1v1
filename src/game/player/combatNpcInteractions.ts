import * as THREE from 'three';
import { sounds } from '../audio/soundManager';
import { InteractionContext } from './interactionHandler';
import { isRayBlockedByVoxels } from '../anticheat/espManager';

const CLIENT_ATTACK_COOLDOWN_MS = 320;
let lastMeleeAttackAt = 0;

export function isMeleeAttackOnCooldown(now: number = performance.now()): boolean {
  return lastMeleeAttackAt > 0 && now - lastMeleeAttackAt < CLIENT_ATTACK_COOLDOWN_MS;
}

export function handleNpcAndCombatInteractions(
  ctx: InteractionContext,
  raycaster: THREE.Raycaster,
  options?: { isHoldTick?: boolean }
): boolean {
  const state = ctx.getState();
  const isFreeCam = state === 'match' && ctx.player.isFreeCamEnabled;

  // 1. NPC interaction check (only on direct tap/click, never during hold ticks)
  if (!options?.isHoldTick) {
    const npcHit = ctx.npcs.checkInteraction(raycaster);
    if (npcHit === 'bedwars_1v1' && state === 'lobby') {
      sounds.playClick();
      ctx.network.joinQueue('Jogador', 'classic');
      return true;
    }
    if (npcHit === 'flat_bedwars' && state === 'lobby') {
      sounds.playClick();
      ctx.network.joinQueue('Jogador', 'flat');
      return true;
    }
    if (npcHit === 'test_arena' && state === 'lobby') {
      sounds.playClick();
      ctx.onStartTestArena?.();
      return true;
    }
    if ((npcHit === 'item_shop' || npcHit === 'upgrade_shop') && state === 'match') {
      sounds.playClick();
      ctx.onOpenShop?.(npcHit);
      return true;
    }
  }

  // 2. PvP combat check
  const oppMesh = ctx.getOpponentMesh();
  if (state === 'match' && oppMesh) {
    const oppIntersects = raycaster.intersectObject(oppMesh, true);
    if (oppIntersects.length > 0) {
      const hitDistance = oppIntersects[0].distance;
      if (hitDistance > 3.85) {
        return false;
      }

      const hitPoint = oppIntersects[0].point;
      const eyeOffset = ctx.player.isSneaking ? 1.48 : 1.62;
      const bodyEyePos = new THREE.Vector3(
        ctx.player.position.x,
        ctx.player.position.y + eyeOffset,
        ctx.player.position.z
      );
      const botTarget = ctx.getBot();
      const targetRoot = botTarget ? botTarget.position : oppMesh.position;
      const boxHalfW = 0.42;
      const closestX = Math.max(targetRoot.x - boxHalfW, Math.min(bodyEyePos.x, targetRoot.x + boxHalfW));
      const closestY = Math.max(targetRoot.y, Math.min(bodyEyePos.y, targetRoot.y + 1.85));
      const closestZ = Math.max(targetRoot.z - boxHalfW, Math.min(bodyEyePos.z, targetRoot.z + boxHalfW));
      const bodyReachDistance = Math.hypot(
        closestX - bodyEyePos.x,
        closestY - bodyEyePos.y,
        closestZ - bodyEyePos.z
      );

      const voxelBlockHit = ctx.world.raycast(raycaster, hitDistance);
      const isBlocked = isRayBlockedByVoxels(bodyEyePos, hitPoint, ctx.world);
      const blockDist = voxelBlockHit ? voxelBlockHit.point.distanceTo(ctx.camera.position) : Infinity;

      if (blockDist < hitDistance) {
        return false;
      }

      const bodyLookDir = new THREE.Vector3(
        -Math.sin(ctx.player.yaw) * Math.cos(ctx.player.pitch),
        Math.sin(ctx.player.pitch),
        -Math.cos(ctx.player.yaw) * Math.cos(ctx.player.pitch)
      ).normalize();
      const toTargetFromBody = new THREE.Vector3().subVectors(hitPoint, bodyEyePos);
      const bodyTargetDist = toTargetFromBody.length();
      const bodyAimDot = bodyTargetDist > 0.4
        ? bodyLookDir.dot(toTargetFromBody.divideScalar(bodyTargetDist))
        : 1;
      const isBodyAngleValid = bodyAimDot >= Math.cos((38 * Math.PI) / 180);

      const combatCheck = ctx.antiCheat
        ? ctx.antiCheat.evaluateCombatAttack(bodyEyePos, hitPoint, bodyReachDistance, ctx.world, oppMesh.visible)
        : { allowed: bodyReachDistance <= 3.85 && !isBlocked };

      const isValidBodyAttack = combatCheck.allowed && bodyReachDistance <= 3.85 && !isBlocked && isBodyAngleValid;

      if (!isFreeCam && !isValidBodyAttack) {
        return false;
      }

      const now = performance.now();
      const hand = ctx.getHand?.();
      if (isMeleeAttackOnCooldown(now) || (options?.isHoldTick && hand?.isSwinging)) {
        return true;
      }

      lastMeleeAttackAt = now;
      ctx.getHand?.()?.swing();
      ctx.network?.sendSwing?.();

      if (!isFreeCam || isValidBodyAttack) {
        sounds.playHit();
      } else if (!ctx.network.isConnected) {
        const failReason = bodyReachDistance > 3.85
          ? `FreeCam Reach: ataque a ${bodyReachDistance.toFixed(2)}m do corpo real (máx 3.85m)`
          : isBlocked
            ? 'FreeCam Wall-Hit: ataque obstruído por blocos a partir do corpo real'
            : !isBodyAngleValid
              ? 'FreeCam Angle: corpo real não está olhando para o alvo'
              : (combatCheck.reason || 'Ataque bloqueado pelo Anti-Cheat');
        ctx.antiCheat?.triggerCombatViolation(failReason);
      }

      const lookDir = new THREE.Vector3();
      ctx.camera.getWorldDirection(lookDir);
      const horizDir = new THREE.Vector3(lookDir.x, 0, lookDir.z);
      if (horizDir.lengthSq() > 0.0001) horizDir.normalize();
      else horizDir.set(0, 0, -1);

      const damage = ctx.getHotbar()[ctx.getSelectedSlot()]?.damage || 4;
      const oppTeam = ctx.getMatchInfo().myTeam === 'red' ? 'blue' : 'red';
      const lookDirPayload = { x: lookDir.x, y: lookDir.y, z: lookDir.z };
      const bot = ctx.getBot();
      if (bot) {
        if (ctx.network.isConnected) {
          ctx.network.sendHit(
            oppTeam,
            damage,
            { x: horizDir.x, y: 0.2, z: horizDir.z },
            { x: bot.position.x, y: bot.position.y, z: bot.position.z },
            lookDirPayload,
            ctx.player.yaw,
            ctx.player.pitch
          );
        }
        if (!isFreeCam || isValidBodyAttack) {
          const wasAlive = bot.isAlive;
          bot.takeDamage(damage, horizDir);
          ctx.onRecordDamageDealt?.(damage);
          if (wasAlive && !bot.isAlive) ctx.onOpponentDeath();
        }
      } else {
        ctx.network.sendHit(
          oppTeam,
          damage,
          { x: horizDir.x, y: 0.2, z: horizDir.z },
          { x: hitPoint.x, y: hitPoint.y, z: hitPoint.z },
          lookDirPayload,
          ctx.player.yaw,
          ctx.player.pitch
        );
      }
      return true;
    }
  }

  return false;
}
