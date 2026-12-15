import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { sounds } from '../audio/soundManager';
import { canBreakBlock, getBlockHardness } from './blockRules';
import { InteractionContext } from './interactionHandler';
import { handleNpcAndCombatInteractions, isMeleeAttackOnCooldown } from './combatNpcInteractions';
import { handleBedBreakEvent } from './bedBreakHelper';
import { isRayBlockedByVoxels } from '../anticheat/espManager';

export class MiningManager {
  private ctx: InteractionContext;
  private raycaster = new THREE.Raycaster();
  public isMining = false;
  private isHoldActive = false;
  public miningBlockPos: THREE.Vector3 | null = null;
  public miningBlockType: BlockType | null = null;
  public miningFaceNormal = new THREE.Vector3(0, 1, 0);
  public miningProgress = 0;
  private hitSoundTimer = 0;

  constructor(ctx: InteractionContext) {
    this.ctx = ctx;
  }

  private isBlockInBodyReach(pos: THREE.Vector3): boolean {
    const eyeOffset = this.ctx.player.isSneaking ? 1.48 : 1.62;
    const ex = this.ctx.player.position.x;
    const ey = this.ctx.player.position.y + eyeOffset;
    const ez = this.ctx.player.position.z;
    const cx = Math.max(pos.x - 0.5, Math.min(ex, pos.x + 0.5));
    const cy = Math.max(pos.y - 0.5, Math.min(ey, pos.y + 0.5));
    const cz = Math.max(pos.z - 0.5, Math.min(ez, pos.z + 0.5));
    return Math.hypot(cx - ex, cy - ey, cz - ez) <= 5.5;
  }

  private tryAcquireBlock(): boolean {
    const state = this.ctx.getState();
    if (state !== 'match') return false;
    this.ctx.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.ctx.camera);
    const hit = this.ctx.world.raycast(this.raycaster, 5);
    if (!hit) return false;
    if (!this.ctx.player.isFreeCamEnabled && !this.isBlockInBodyReach(hit.blockPos)) return false;
    const myTeam = this.ctx.getMatchInfo().myTeam;
    const mapId = this.ctx.getArenaLocs()?.mapId ?? this.ctx.getMatchInfo().mapId;
    if (!canBreakBlock(state, hit.type, hit.blockPos, this.ctx.world, myTeam, mapId)) return false;

    this.isMining = true;
    this.miningBlockPos = hit.blockPos.clone();
    this.miningBlockType = hit.type;
    this.miningFaceNormal = hit.normal.clone();
    this.miningProgress = 0;
    this.hitSoundTimer = 0.2;
    this.ctx.visualizer.setStage(this.miningBlockPos.x, this.miningBlockPos.y, this.miningBlockPos.z, 0);
    sounds.playBlockHit();
    this.ctx.particles.spawnMiningHitParticles(this.miningBlockPos, this.miningFaceNormal, this.miningBlockType);
    return true;
  }

  public startBreak(hold = true): boolean {
    this.isHoldActive = hold;
    this.ctx.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.ctx.camera);
    if (handleNpcAndCombatInteractions(this.ctx, this.raycaster)) return true;
    if (this.ctx.isAimbotLockingTarget?.()) {
      const hand = this.ctx.getHand?.();
      if (hand && !hand.isSwinging) {
        hand.swing();
        this.ctx.network?.sendSwing?.();
      }
      return false;
    }
    this.tryAcquireBlock();
    const hand = this.ctx.getHand?.();
    if (hand && !hand.isSwinging) {
      hand.swing();
      this.ctx.network?.sendSwing?.();
    }
    return false;
  }

  public tryAimedCombatAttack(): boolean {
    if (this.ctx.getState() !== 'match' || this.ctx.isRespawning?.()) return false;
    this.ctx.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.ctx.camera);
    return handleNpcAndCombatInteractions(this.ctx, this.raycaster);
  }

  private resetCurrentBlock() {
    this.isMining = false;
    this.miningBlockPos = null;
    this.miningBlockType = null;
    this.miningProgress = 0;
    this.ctx.visualizer.hide();
  }

  public stopBreak() {
    this.isHoldActive = false;
    this.resetCurrentBlock();
  }

  public update(delta: number) {
    if (!this.isMining) {
      if (this.isHoldActive && this.ctx.getState() === 'match') {
        if (!isMeleeAttackOnCooldown()) {
          this.ctx.onBeforeMeleeAttack?.();
        }
        this.ctx.camera.updateMatrixWorld(true);
        this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.ctx.camera);
        if (handleNpcAndCombatInteractions(this.ctx, this.raycaster, { isHoldTick: true })) {
          return;
        }
        if (this.ctx.isAimbotLockingTarget?.()) {
          if (!isMeleeAttackOnCooldown()) {
            const hand = this.ctx.getHand?.();
            if (hand && !hand.isSwinging) {
              hand.swing();
              this.ctx.network?.sendSwing?.();
            }
          }
          return;
        }
        if (this.tryAcquireBlock()) {
          const hand = this.ctx.getHand?.();
          if (hand && !hand.isSwinging) {
            hand.swing();
            this.ctx.network?.sendSwing?.();
          }
          return;
        }
        if (!isMeleeAttackOnCooldown()) {
          const hand = this.ctx.getHand?.();
          if (hand && !hand.isSwinging) {
            hand.swing();
            this.ctx.network?.sendSwing?.();
          }
        }
      }
      return;
    }
    if (!this.miningBlockPos || this.miningBlockType === null) return;
    if (!this.ctx.player.isFreeCamEnabled && !this.isBlockInBodyReach(this.miningBlockPos)) {
      this.resetCurrentBlock();
      return;
    }
    const state = this.ctx.getState();
    const myTeam = this.ctx.getMatchInfo().myTeam;
    const mapId = this.ctx.getArenaLocs()?.mapId ?? this.ctx.getMatchInfo().mapId;
    if (!canBreakBlock(state, this.miningBlockType, this.miningBlockPos, this.ctx.world, myTeam, mapId)) {
      this.resetCurrentBlock();
      return;
    }

    this.ctx.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.ctx.camera);
    const hit = this.ctx.world.raycast(this.raycaster, 5);
    if (!hit || hit.blockPos.x !== this.miningBlockPos.x || hit.blockPos.y !== this.miningBlockPos.y || hit.blockPos.z !== this.miningBlockPos.z) {
      if (hit && canBreakBlock(state, hit.type, hit.blockPos, this.ctx.world, myTeam, mapId)) {
        this.miningBlockPos = hit.blockPos.clone();
        this.miningBlockType = hit.type;
        this.miningFaceNormal = hit.normal.clone();
        this.miningProgress = 0;
        this.ctx.visualizer.setStage(this.miningBlockPos.x, this.miningBlockPos.y, this.miningBlockPos.z, 0);
        sounds.playBlockHit();
        this.ctx.particles.spawnMiningHitParticles(this.miningBlockPos, this.miningFaceNormal, this.miningBlockType);
      } else {
        this.resetCurrentBlock();
      }
      return;
    }

    const hardness = getBlockHardness(this.miningBlockType, this.ctx.getHotbar()[this.ctx.getSelectedSlot()] ?? undefined);
    this.miningProgress += delta / hardness;

    // Keep swinging hand or pickaxe continuously while destroying block
    const hand = this.ctx.getHand?.();
    if (hand && !hand.isSwinging) {
      hand.swing();
      this.ctx.network?.sendSwing?.();
    }

    this.hitSoundTimer -= delta;
    if (this.hitSoundTimer <= 0) {
      this.hitSoundTimer = 0.18;
      sounds.playBlockHit();
      this.ctx.particles.spawnMiningHitParticles(this.miningBlockPos, this.miningFaceNormal, this.miningBlockType);
    }

    const stage = Math.min(9, Math.floor(this.miningProgress * 10));
    this.ctx.visualizer.setStage(this.miningBlockPos.x, this.miningBlockPos.y, this.miningBlockPos.z, stage);

    if (this.miningProgress >= 1.0) {
      this.finishBlockBreak();
    }
  }

  private isBodyBreakValid(bp: THREE.Vector3): { valid: boolean; reason?: string } {
    if (!this.isBlockInBodyReach(bp)) {
      return { valid: false, reason: 'FreeCam Break Reach: bloco fora do alcance do corpo real' };
    }
    const eyeOffset = this.ctx.player.isSneaking ? 1.48 : 1.62;
    const eyePos = new THREE.Vector3(
      this.ctx.player.position.x,
      this.ctx.player.position.y + eyeOffset,
      this.ctx.player.position.z
    );
    const dx = bp.x - eyePos.x;
    const dz = bp.z - eyePos.z;
    const hDist = Math.hypot(dx, dz);
    if (hDist > 1.2) {
      const lookX = -Math.sin(this.ctx.player.yaw);
      const lookZ = -Math.cos(this.ctx.player.yaw);
      const dot = lookX * (dx / hDist) + lookZ * (dz / hDist);
      if (dot < 0.25) {
        return { valid: false, reason: 'FreeCam Break Angle: corpo real não está olhando para o bloco' };
      }
    }
    const faces: [number, number, number][] = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    ];
    for (const [fx, fy, fz] of faces) {
      if (this.ctx.world.isSolid(bp.x + fx, bp.y + fy, bp.z + fz)) continue;
      const facePt = new THREE.Vector3(bp.x + fx * 0.52, bp.y + fy * 0.52, bp.z + fz * 0.52);
      if (!isRayBlockedByVoxels(eyePos, facePt, this.ctx.world)) {
        return { valid: true };
      }
    }
    return { valid: false, reason: 'FreeCam Break Wall: bloco sem linha de visão a partir do corpo real' };
  }

  private finishBlockBreak() {
    if (!this.miningBlockPos || this.miningBlockType === null) return;
    const bp = this.miningBlockPos.clone();
    const brokenType = this.miningBlockType;
    const isFreeCam = this.ctx.player.isFreeCamEnabled;

    if (isFreeCam && !this.ctx.network.isConnected) {
      const check = this.isBodyBreakValid(bp);
      if (!check.valid) {
        this.ctx.antiCheat?.triggerDirectViolation(check.reason || 'FreeCam Break rejeitado');
        this.resetCurrentBlock();
        return;
      }
    }

    if (isFreeCam && this.ctx.network.isConnected) {
      const check = this.isBodyBreakValid(bp);
      if (!check.valid && (brokenType === BlockType.BED_RED || brokenType === BlockType.BED_BLUE)) {
        const bedTeam = brokenType === BlockType.BED_RED ? 'red' : 'blue';
        this.ctx.network.sendBedBreak(bedTeam);
        this.resetCurrentBlock();
        return;
      }
    }

    sounds.playBlockBreak();
    this.ctx.particles.spawnBreakExplosion(bp, brokenType);
    this.ctx.world.removeBlock(bp.x, bp.y, bp.z);

    if (brokenType === BlockType.BED_RED || brokenType === BlockType.BED_BLUE) {
      handleBedBreakEvent(this.ctx, bp, brokenType);
    } else {
      this.ctx.network.sendBlockBreak({ x: bp.x, y: bp.y, z: bp.z });
      this.ctx.onRecordBlockBroken?.();
    }
    this.resetCurrentBlock();
  }
}
