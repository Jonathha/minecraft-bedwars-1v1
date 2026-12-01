import * as THREE from 'three';
import { CharacterMesh } from '../graphics/characterModel';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType } from '../../types/game';
import { resolvePlayerMovement } from '../player/voxelCollision';
import { evaluateBotVision } from './botVision';
import { computeBotNavigation } from './botNavigation';

export type BotControlMode = 'idle' | 'follow' | 'patrol' | 'behind_wall' | 'bridge';

export class BotOpponent {
  public model: CharacterMesh;
  public position = new THREE.Vector3(0, 10.5, -21);
  public velocity = new THREE.Vector3(0, 0, 0);
  public isGrounded = false;
  public health = 20;
  public isAlive = true;
  public isTestBot = false;
  public mode: BotControlMode = 'bridge';
  public attackEnabled = true;

  private patrolBase = new THREE.Vector3(0, 10.5, -21);
  private lastKnownPlayerPos = new THREE.Vector3(0, 10.5, 21);
  private hasMemoryOfPlayer = false;
  private memoryTimer = 0;
  private investigateBaseTimer = 0;
  private blueBedWasAlive = true;
  private searchWaypointIdx = 0;

  private attackTimer = 0;
  private bridgeCooldown = 0;
  private bridgeLookTimer = 0;
  private jumpCooldown = 0;
  private strafeTimer = 0;
  private strafeDir = 1;
  private hurtTimer = 0;
  private invulnTimer = 0;
  private swingTimer = 0;
  private bedBreakTimer = 0;
  private wallBreakTimer = 0;
  private stuckTimer = 0;
  private lastProgressPos = new THREE.Vector3(0, 10.5, -21);
  private currentYaw = 0;
  private voidDeathReported = false;
  private spawnShieldUntil = 0;

  private readonly HURT_DURATION = 0.42;
  private readonly SWING_DURATION = 0.26;

  constructor(model: CharacterMesh, isTestBot = false) {
    this.model = model;
    this.isTestBot = isTestBot;
    if (isTestBot) {
      this.mode = 'behind_wall';
      this.attackEnabled = false;
      this.position.set(4, 10.5, -24);
    }
    this.model.position.copy(this.position);
    this.model.setHeldItem?.({ id: 'sword_wood', type: 'weapon' }, 'blue');
    this.patrolBase.copy(this.position);
    this.lastProgressPos.copy(this.position);
  }

  public setMode(mode: BotControlMode) {
    this.mode = mode;
    this.velocity.set(0, 0, 0);
    this.hasMemoryOfPlayer = false;
    this.memoryTimer = 0;
    this.bridgeLookTimer = 0;
    this.stuckTimer = 0;
    if (mode === 'behind_wall') {
      this.position.set(4, 10.5, -24);
      this.model.position.copy(this.position);
      this.currentYaw = 0;
    } else if (mode === 'patrol') {
      this.patrolBase.copy(this.position);
    }
    this.lastProgressPos.copy(this.position);
  }

  public toggleAttack(enabled?: boolean) {
    this.attackEnabled = enabled !== undefined ? enabled : !this.attackEnabled;
  }

  public teleport(pos: THREE.Vector3) {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.model.position.copy(pos);
    this.patrolBase.copy(pos);
    this.lastProgressPos.copy(pos);
    this.hasMemoryOfPlayer = false;
    this.memoryTimer = 0;
    this.stuckTimer = 0;
  }

  public update(
    delta: number,
    time: number,
    playerPos: THREE.Vector3,
    world: VoxelWorld,
    playerAlive = true,
    onHitPlayer?: (damage: number) => void,
    onBreakRedBed?: () => void,
    onVoidDeath?: () => void,
    onPlaceBlock?: (x: number, y: number, z: number, type: BlockType) => void,
    onBreakBlock?: (x: number, y: number, z: number) => void
  ) {
    if (!this.isAlive) {
      this.model.visible = false;
      return;
    }

    const dt = Math.min(delta, 0.05);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (this.bridgeCooldown > 0) this.bridgeCooldown = Math.max(0, this.bridgeCooldown - dt);
    if (this.bridgeLookTimer > 0) this.bridgeLookTimer = Math.max(0, this.bridgeLookTimer - dt);
    if (this.jumpCooldown > 0) this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    if (this.investigateBaseTimer > 0) this.investigateBaseTimer = Math.max(0, this.investigateBaseTimer - dt);

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 0.8 + Math.random() * 0.9;
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    this.attackTimer += dt;

    const visionState = {
      hasMemoryOfPlayer: this.hasMemoryOfPlayer,
      memoryTimer: this.memoryTimer,
      lastKnownPlayerPos: this.lastKnownPlayerPos,
    };
    const {
      seesPlayer,
      knownPlayerPos,
      horizDistToPlayer,
      distToPlayer,
      facingX,
      facingZ,
    } = evaluateBotVision(this.position, this.currentYaw, playerPos, playerAlive, visionState, dt, world);
    this.hasMemoryOfPlayer = visionState.hasMemoryOfPlayer;
    this.memoryTimer = visionState.memoryTimer;

    let wishVx = 0;
    let wishVz = 0;
    let lookTargetX = this.position.x + facingX;
    let lookTargetZ = this.position.z + facingZ;
    let lookDown = this.bridgeLookTimer > 0;
    let preventFallEdge = false;

    if (this.mode === 'behind_wall' || this.mode === 'idle') {
      wishVx = 0;
      wishVz = 0;
      if (seesPlayer) {
        lookTargetX = playerPos.x;
        lookTargetZ = playerPos.z;
      }
    } else if (this.mode === 'patrol') {
      const targetX = this.patrolBase.x + Math.sin(time * 2) * 3;
      const dx = targetX - this.position.x;
      if (Math.abs(dx) > 0.1) {
        wishVx = Math.sign(dx) * 3.8;
        lookTargetX = targetX;
        lookTargetZ = this.position.z;
      }
      preventFallEdge = true;
    } else if (this.mode === 'follow' || this.mode === 'bridge') {
      const navState = {
        mode: this.mode,
        position: this.position,
        velocity: this.velocity,
        isGrounded: this.isGrounded,
        investigateBaseTimer: this.investigateBaseTimer,
        blueBedWasAlive: this.blueBedWasAlive,
        searchWaypointIdx: this.searchWaypointIdx,
        bridgeCooldown: this.bridgeCooldown,
        bridgeLookTimer: this.bridgeLookTimer,
        jumpCooldown: this.jumpCooldown,
        strafeDir: this.strafeDir,
        swingTimer: this.swingTimer,
        bedBreakTimer: this.bedBreakTimer,
        wallBreakTimer: this.wallBreakTimer,
        stuckTimer: this.stuckTimer,
        lastProgressPos: this.lastProgressPos,
        swingDuration: this.SWING_DURATION,
      };
      const nav = computeBotNavigation(
        navState,
        dt,
        world,
        playerAlive,
        seesPlayer,
        knownPlayerPos,
        horizDistToPlayer,
        lookTargetX,
        lookTargetZ,
        lookDown,
        onBreakRedBed,
        onPlaceBlock,
        onBreakBlock
      );
      this.isGrounded = navState.isGrounded;
      this.investigateBaseTimer = navState.investigateBaseTimer;
      this.blueBedWasAlive = navState.blueBedWasAlive;
      this.searchWaypointIdx = navState.searchWaypointIdx;
      this.bridgeCooldown = navState.bridgeCooldown;
      this.bridgeLookTimer = navState.bridgeLookTimer;
      this.jumpCooldown = navState.jumpCooldown;
      this.strafeDir = navState.strafeDir;
      this.swingTimer = navState.swingTimer;
      this.bedBreakTimer = navState.bedBreakTimer;
      this.wallBreakTimer = navState.wallBreakTimer;
      this.stuckTimer = navState.stuckTimer;
      wishVx = nav.wishVx;
      wishVz = nav.wishVz;
      lookTargetX = nav.lookTargetX;
      lookTargetZ = nav.lookTargetZ;
      lookDown = nav.lookDown;
      preventFallEdge = nav.preventFallEdge;
    }

    const isKnockbackStun = this.hurtTimer > this.HURT_DURATION * 0.55;
    if (!isKnockbackStun) {
      const accel = this.isGrounded ? 14 : 6;
      const blend = Math.min(1, accel * dt);
      this.velocity.x += (wishVx - this.velocity.x) * blend;
      this.velocity.z += (wishVz - this.velocity.z) * blend;
    }

    this.velocity.y -= 22.0 * dt;
    if (this.velocity.y < -32) this.velocity.y = -32;

    const collision = resolvePlayerMovement(
      this.position,
      this.velocity,
      dt,
      0.28,
      1.7,
      world,
      preventFallEdge && this.hurtTimer <= 0,
      this.isGrounded
    );
    this.isGrounded = collision.isGrounded;

    if (this.position.y < -8) {
      this.isAlive = false;
      this.model.visible = false;
      this.model.position.set(0, -9999, 0);
      if (!this.voidDeathReported) {
        this.voidDeathReported = true;
        onVoidDeath?.();
      }
      return;
    }

    const targetAngle = Math.atan2(lookTargetX - this.position.x, lookTargetZ - this.position.z);
    let angleDiff = targetAngle - this.currentYaw;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    this.currentYaw += angleDiff * Math.min(1, dt * 14);

    this.model.visible = true;
    this.model.rotation.y = this.currentYaw;
    this.model.head.rotation.x = lookDown ? 0.55 : 0;
    this.model.position.copy(this.position);

    if (this.attackEnabled && seesPlayer && distToPlayer <= 2.95 && this.attackTimer >= 0.62) {
      this.attackTimer = 0;
      this.swingTimer = this.SWING_DURATION;
      onHitPlayer?.(4);
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const isMoving = horizSpeed > 0.6;
    const swingProgress = this.swingTimer > 0 ? 1 - this.swingTimer / this.SWING_DURATION : 0;
    const hurtProgress = this.hurtTimer > 0 ? 1 - this.hurtTimer / this.HURT_DURATION : 0;

    this.model.updateAnimation(time, isMoving, Math.min(12, Math.max(6, horizSpeed * 1.6)), {
      swingProgress,
      hurtProgress,
      headPitch: lookDown ? 0.55 : 0,
      shieldActive: performance.now() < this.spawnShieldUntil,
    });
  }

  public takeDamage(amount: number, knockbackDir: THREE.Vector3) {
    if (!this.isAlive || this.invulnTimer > 0 || performance.now() < this.spawnShieldUntil) return;
    this.health -= amount;
    this.hurtTimer = this.HURT_DURATION;
    this.invulnTimer = 0.28;

    const hLen = Math.hypot(knockbackDir.x, knockbackDir.z);
    const nx = hLen > 0.001 ? knockbackDir.x / hLen : 0;
    const nz = hLen > 0.001 ? knockbackDir.z / hLen : 0;

    if (hLen > 0.001) {
      this.lastKnownPlayerPos.set(
        this.position.x - nx * 2.5,
        this.position.y,
        this.position.z - nz * 2.5
      );
      this.hasMemoryOfPlayer = true;
      this.memoryTimer = 3.5;
    }

    this.velocity.x = this.velocity.x * 0.25 + nx * 7.6;
    this.velocity.z = this.velocity.z * 0.25 + nz * 7.6;
    this.velocity.y = Math.max(this.velocity.y, 4.9);
    this.isGrounded = false;
    this.strafeDir = -this.strafeDir;

    if (this.health <= 0) {
      this.health = 0;
      this.isAlive = false;
      this.model.visible = false;
      this.model.position.set(0, -9999, 0);
    }
  }

  public respawn(spawnPos: THREE.Vector3) {
    this.isAlive = true;
    this.voidDeathReported = false;
    this.health = 20;
    this.hurtTimer = 0;
    this.invulnTimer = 0;
    this.swingTimer = 0;
    this.bedBreakTimer = 0;
    this.wallBreakTimer = 0;
    this.bridgeLookTimer = 0;
    this.stuckTimer = 0;
    this.hasMemoryOfPlayer = false;
    this.memoryTimer = 0;
    this.investigateBaseTimer = 0;
    this.spawnShieldUntil = performance.now() + 500;
    this.currentYaw = spawnPos.z < 0 ? 0 : Math.PI;
    this.velocity.set(0, 0, 0);
    this.position.copy(spawnPos);
    this.lastProgressPos.copy(spawnPos);
    this.model.position.copy(spawnPos);
    this.model.setHeldItem?.({ id: 'sword_wood', type: 'weapon' }, 'blue');
    this.model.visible = true;
    this.model.updateAnimation(0, false, 8, { swingProgress: 0, hurtProgress: 0, shieldActive: true });
  }
}
