import * as THREE from 'three';
import { CharacterMesh } from '../graphics/characterModel';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType, MapId } from '../../types/game';
import { canPlaceBlocksOnMap, getMapSpec, hasBedsOnMap, hasShopsOnMap, isItemAllowedOnMap } from '../../shared/arenaMaps';
import { resolvePlayerMovement } from '../player/voxelCollision';
import { evaluateBotVision } from './botVision';
import { computeBotNavigation } from './botNavigation';
import {
  BotBridgeState,
  createInitialBridgeState,
  tryBridgeClutch,
} from './botBridging';
import { BotWaypoint } from './botPathfinder';

export type BotControlMode = 'idle' | 'follow' | 'patrol' | 'behind_wall' | 'bridge';

export interface BotUpdateOptions {
  playerRespawning?: boolean;
}

export class BotOpponent {
  public model: CharacterMesh;
  public position = new THREE.Vector3(0, 10.5, -21);
  public velocity = new THREE.Vector3(0, 0, 0);
  public isGrounded = false;
  public health = 20;
  public isAlive = true;
  public isTestBot = false;
  public mapId: MapId = 'classic';
  public mode: BotControlMode = 'bridge';
  public attackEnabled = true;

  private patrolBase = new THREE.Vector3(0, 10.5, -21);
  private lastKnownPlayerPos = new THREE.Vector3(0, 10.5, 21);
  private lastKnownPlayerVel = new THREE.Vector3(0, 0, 0);
  private prevObservedPlayerPos: THREE.Vector3 | undefined;
  private hasMemoryOfPlayer = false;
  private memoryTimer = 0;
  private investigateBaseTimer = 0;
  private blueBedWasAlive = true;
  private redBedWasAlive = true;
  private redBedBrokenTimer = 0;
  private searchWaypointIdx = 0;

  private attackTimer = 0;
  private nextAttackInterval = 0.5;
  private wTapPauseTimer = 0;
  private jumpCooldown = 0;
  private strafeTimer = 0;
  private strafeDir = 1;
  private hurtTimer = 0;
  private invulnTimer = 0;
  private swingTimer = 0;
  private bedBreakTimer = 0;
  private wallBreakTimer = 0;
  private defenseBuildTimer = 0;
  private defenseBlocksPlaced = 0;
  private clutchCooldown = 0;
  private stuckTimer = 0;
  private lastProgressPos = new THREE.Vector3(0, 10.5, -21);
  private currentYaw = 0;
  private currentPitch = 0;
  private voidDeathReported = false;
  private spawnShieldUntil = 0;
  private prevPlayerAlive = true;

  // Realistic BedWars economy & gear state
  private iron = 0;
  private gold = 0;
  private emerald = 0;
  private genTickTimer = 0;
  private armorTier = 0; // 0: none, 1: chain (20%), 2: iron (40%), 3: diamond (60%)
  private swordId: 'sword_wood' | 'sword_stone' | 'sword_iron' | 'sword_diamond' = 'sword_wood';
  private swordDamage = 4;
  private goldenApples = 0;
  private enderPearls = 0;
  private eatingGappleTimer = 0;
  private pearlCooldown = 0;
  private currentHeldVisual = 'sword_wood';

  private bridgeState: BotBridgeState = createInitialBridgeState();
  private navPath: BotWaypoint[] = [];
  private navPathIndex = 0;
  private navPathGoalPos = new THREE.Vector3(0, -999, 0);
  private repathTimer = 0;

  private readonly HURT_DURATION = 0.42;
  private readonly SWING_DURATION = 0.26;

  constructor(model: CharacterMesh, isTestBot = false, mapId: MapId = 'classic') {
    this.model = model;
    this.isTestBot = isTestBot;
    this.mapId = mapId;
    const spec = getMapSpec(mapId);
    if (isTestBot) {
      this.mode = 'behind_wall';
      this.attackEnabled = false;
      this.position.set(4, 10.5, -24);
    } else {
      this.position.set(spec.blueSpawn.x, spec.blueSpawn.y, spec.blueSpawn.z);
    }
    this.lastKnownPlayerPos.set(spec.redSpawn.x, spec.redSpawn.y, spec.redSpawn.z);
    this.model.position.copy(this.position);
    if (!hasBedsOnMap(mapId)) {
      this.blueBedWasAlive = false;
      this.redBedWasAlive = false;
    }
    if (mapId === 'flat_stone') {
      this.armorTier = 3;
      this.swordId = 'sword_diamond';
      this.swordDamage = 7;
      this.currentHeldVisual = 'sword_diamond';
      this.model.setHeldItem?.({ id: 'sword_diamond', type: 'weapon' }, 'blue');
      this.model.setArmorTier?.(3);
    } else {
      this.model.setHeldItem?.({ id: 'sword_wood', type: 'weapon' }, 'blue');
      this.model.setArmorTier?.(0);
    }
    this.patrolBase.copy(this.position);
    this.lastProgressPos.copy(this.position);
  }

  public setMode(mode: BotControlMode) {
    this.mode = mode;
    this.velocity.set(0, 0, 0);
    this.hasMemoryOfPlayer = false;
    this.memoryTimer = 0;
    this.bridgeState.bridgeLookTimer = 0;
    this.stuckTimer = 0;
    this.navPath = [];
    this.navPathIndex = 0;
    this.repathTimer = 0;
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
    this.navPath = [];
    this.navPathIndex = 0;
    this.repathTimer = 0;
  }

  private syncHeldVisual(wantId: string) {
    if (this.currentHeldVisual === wantId) return;
    this.currentHeldVisual = wantId;
    if (wantId === 'golden_apple') {
      this.model.setHeldItem?.({ id: 'golden_apple', type: 'utility' }, 'blue');
    } else if (wantId === 'wool') {
      this.model.setHeldItem?.({ id: 'wool', type: 'block', blockType: BlockType.BLUE_WOOL }, 'blue');
    } else {
      this.model.setHeldItem?.({ id: this.swordId, type: 'weapon' }, 'blue');
    }
  }

  private hasAffordableUpgrade(): boolean {
    if (this.swordId === 'sword_wood' && this.iron >= 10) return true;
    if (this.armorTier < 1 && this.iron >= 40) return true;
    if (this.goldenApples < 2 && this.gold >= 3) return true;
    if (this.swordDamage < 6 && this.gold >= 7) return true;
    if (this.armorTier < 2 && this.gold >= 12) return true;
    if (this.swordDamage < 7 && this.emerald >= 4) return true;
    if (this.armorTier < 3 && this.emerald >= 6) return true;
    if (isItemAllowedOnMap('ender_pearl', this.mapId) && this.enderPearls < 1 && this.emerald >= 3) return true;
    return false;
  }

  private performShopPurchases() {
    if (this.swordId === 'sword_wood' && this.iron >= 10) {
      this.iron -= 10;
      this.swordId = 'sword_stone';
      this.swordDamage = 5;
    }
    if (this.swordDamage < 6 && this.gold >= 7) {
      this.gold -= 7;
      this.swordId = 'sword_iron';
      this.swordDamage = 6;
    }
    if (this.swordDamage < 7 && this.emerald >= 4) {
      this.emerald -= 4;
      this.swordId = 'sword_diamond';
      this.swordDamage = 7;
    }
    if (this.armorTier < 1 && this.iron >= 40) {
      this.iron -= 40;
      this.armorTier = 1;
      this.model.setArmorTier?.(1);
    }
    if (this.armorTier < 2 && this.gold >= 12) {
      this.gold -= 12;
      this.armorTier = 2;
      this.model.setArmorTier?.(2);
    }
    if (this.armorTier < 3 && this.emerald >= 6) {
      this.emerald -= 6;
      this.armorTier = 3;
      this.model.setArmorTier?.(3);
    }
    while (this.goldenApples < 2 && this.gold >= 3) {
      this.gold -= 3;
      this.goldenApples++;
    }
    if (isItemAllowedOnMap('ender_pearl', this.mapId) && this.enderPearls < 1 && this.emerald >= 3) {
      this.emerald -= 3;
      this.enderPearls++;
    }
  }

  private tryVoidEnderPearlClutch(world: VoxelWorld): boolean {
    if (!isItemAllowedOnMap('ender_pearl', this.mapId)) return false;
    if (this.enderPearls <= 0 || this.pearlCooldown > 0) return false;
    if (this.isGrounded || this.position.y >= 5.5 || this.position.y <= -5 || this.velocity.y > -6) {
      return false;
    }

    // Find closest solid top surface in arena to pearl onto
    let bestSpot: THREE.Vector3 | null = null;
    let bestDistSq = Infinity;
    const cx = Math.round(this.position.x);
    const cz = Math.round(this.position.z);

    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -14; dz <= 14; dz++) {
        const x = cx + dx;
        const z = cz + dz;
        for (let y = 14; y >= 9; y--) {
          if (world.isSolid(x, y, z) && !world.isSolid(x, y + 1, z) && !world.isSolid(x, y + 2, z)) {
            const dSq = (x - this.position.x) ** 2 + (z - this.position.z) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestSpot = new THREE.Vector3(x, y + 0.55, z);
            }
            break;
          }
        }
      }
    }

    if (!bestSpot) {
      const sp = getMapSpec(this.mapId).blueSpawn;
      bestSpot = new THREE.Vector3(sp.x, sp.y + 0.1, sp.z);
    }

    this.enderPearls--;
    this.pearlCooldown = 8.0;
    this.position.copy(bestSpot);
    this.velocity.set(0, 0, 0);
    this.isGrounded = true;
    this.hurtTimer = 0.25;
    this.health = Math.max(1, this.health - 2);
    return true;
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
    onBreakBlock?: (x: number, y: number, z: number) => void,
    options?: BotUpdateOptions
  ) {
    if (!this.isAlive) {
      this.model.visible = false;
      return;
    }

    const dt = Math.min(delta, 0.05);
    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (this.jumpCooldown > 0) this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    if (this.investigateBaseTimer > 0) this.investigateBaseTimer = Math.max(0, this.investigateBaseTimer - dt);
    if (this.wTapPauseTimer > 0) this.wTapPauseTimer = Math.max(0, this.wTapPauseTimer - dt);
    if (this.clutchCooldown > 0) this.clutchCooldown = Math.max(0, this.clutchCooldown - dt);
    if (this.pearlCooldown > 0) this.pearlCooldown = Math.max(0, this.pearlCooldown - dt);

    // Economy accumulation & shop logic in full BedWars match
    if (!this.isTestBot && hasShopsOnMap(this.mapId)) {
      if (this.prevPlayerAlive && !playerAlive) {
        // Reward kill resources when defeating player
        this.iron += 12;
        this.gold += 3;
      }
      this.prevPlayerAlive = playerAlive;

      const spec = getMapSpec(this.mapId);
      this.genTickTimer += dt;
      if (this.genTickTimer >= 1.0) {
        this.genTickTimer -= 1.0;
        const nearBlueGen = Math.hypot(this.position.x - spec.blueGenPos.x, this.position.z - spec.blueGenPos.z) <= 5.5;
        this.iron += nearBlueGen ? 2.2 : 0.7;
        this.gold += nearBlueGen ? 0.55 : 0.16;
        const nearEmerald = spec.emeraldGens.some(
          eg => Math.hypot(this.position.x - eg.x, this.position.z - eg.z) <= 4.5
        );
        this.emerald += nearEmerald ? 0.35 : 0.06;
      }

      // Opportunistic upgrade whenever passing Blue Island & safe
      const distToBlueShop = Math.hypot(this.position.x - spec.blueShopPos.x, this.position.z - spec.blueShopPos.z);
      if (distToBlueShop <= 4.0 && this.hasAffordableUpgrade()) {
        this.performShopPurchases();
      }
    }

    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeTimer = 0.65 + Math.random() * 0.85;
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    this.attackTimer += dt;

    const visionState = {
      hasMemoryOfPlayer: this.hasMemoryOfPlayer,
      memoryTimer: this.memoryTimer,
      lastKnownPlayerPos: this.lastKnownPlayerPos,
      lastKnownPlayerVel: this.lastKnownPlayerVel,
      prevObservedPos: this.prevObservedPlayerPos,
    };
    const {
      seesPlayer,
      heardPlayer,
      knownPlayerPos,
      horizDistToPlayer,
      distToPlayer,
      facingX,
      facingZ,
    } = evaluateBotVision(this.position, this.currentYaw, playerPos, playerAlive, visionState, dt, world);
    this.hasMemoryOfPlayer = visionState.hasMemoryOfPlayer;
    this.memoryTimer = visionState.memoryTimer;
    this.prevObservedPlayerPos = visionState.prevObservedPos;

    // Golden Apple healing decision
    if (!this.isTestBot && hasShopsOnMap(this.mapId)) {
      if (this.eatingGappleTimer > 0) {
        this.eatingGappleTimer = Math.max(0, this.eatingGappleTimer - dt);
        if (this.eatingGappleTimer === 0 && this.goldenApples > 0) {
          this.goldenApples--;
          this.health = Math.min(20, this.health + 8);
        }
      } else if (
        this.health <= 10.5 &&
        this.goldenApples > 0 &&
        (!seesPlayer || distToPlayer > 3.6)
      ) {
        this.eatingGappleTimer = 1.05;
      }
    }

    const isEatingGapple = this.eatingGappleTimer > 0;

    let wishVx = 0;
    let wishVz = 0;
    let lookTargetX = this.position.x + facingX;
    let lookTargetZ = this.position.z + facingZ;
    let lookDown = this.bridgeState.bridgeLookTimer > 0;
    let isSneaking = false;
    let preventFallEdge = false;
    let isActivelyBridging = false;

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
        isTestBot: this.isTestBot,
        mapId: this.mapId,
        position: this.position,
        velocity: this.velocity,
        isGrounded: this.isGrounded,
        investigateBaseTimer: this.investigateBaseTimer,
        blueBedWasAlive: this.blueBedWasAlive,
        redBedWasAlive: this.redBedWasAlive,
        redBedBrokenTimer: this.redBedBrokenTimer,
        searchWaypointIdx: this.searchWaypointIdx,
        jumpCooldown: this.jumpCooldown,
        strafeDir: this.strafeDir,
        swingTimer: this.swingTimer,
        bedBreakTimer: this.bedBreakTimer,
        wallBreakTimer: this.wallBreakTimer,
        defenseBuildTimer: this.defenseBuildTimer,
        defenseBlocksPlaced: this.defenseBlocksPlaced,
        stuckTimer: this.stuckTimer,
        lastProgressPos: this.lastProgressPos,
        swingDuration: this.SWING_DURATION,
        bridge: this.bridgeState,
        path: this.navPath,
        pathIndex: this.navPathIndex,
        pathGoalPos: this.navPathGoalPos,
        repathTimer: this.repathTimer,
      };
      const nav = computeBotNavigation(
        navState,
        {
          playerRespawning: Boolean(options?.playerRespawning),
          isEatingGapple,
          wantShopVisit: !this.isTestBot && hasShopsOnMap(this.mapId) && this.hasAffordableUpgrade(),
          wTapPauseTimer: this.wTapPauseTimer,
          lastKnownPlayerVel: this.lastKnownPlayerVel,
        },
        dt,
        world,
        playerAlive,
        seesPlayer,
        heardPlayer,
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
      this.redBedWasAlive = navState.redBedWasAlive;
      this.redBedBrokenTimer = navState.redBedBrokenTimer;
      this.searchWaypointIdx = navState.searchWaypointIdx;
      this.jumpCooldown = navState.jumpCooldown;
      this.strafeDir = navState.strafeDir;
      this.swingTimer = navState.swingTimer;
      this.bedBreakTimer = navState.bedBreakTimer;
      this.wallBreakTimer = navState.wallBreakTimer;
      this.defenseBuildTimer = navState.defenseBuildTimer;
      this.defenseBlocksPlaced = navState.defenseBlocksPlaced;
      this.stuckTimer = navState.stuckTimer;
      this.navPath = navState.path;
      this.navPathIndex = navState.pathIndex;
      this.repathTimer = navState.repathTimer;

      if (nav.reachedShop && !this.isTestBot && hasShopsOnMap(this.mapId)) {
        this.performShopPurchases();
      }

      wishVx = nav.wishVx;
      wishVz = nav.wishVz;
      lookTargetX = nav.lookTargetX;
      lookTargetZ = nav.lookTargetZ;
      lookDown = nav.lookDown;
      isSneaking = nav.isSneaking;
      preventFallEdge = nav.preventFallEdge;
      isActivelyBridging = nav.isActivelyBridging;
    }

    const isKnockbackStun = this.hurtTimer > this.HURT_DURATION * 0.55;
    if (!isKnockbackStun) {
      const accel = this.isGrounded ? 15 : 6.5;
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
      (preventFallEdge || isSneaking) && this.hurtTimer <= 0,
      this.isGrounded
    );
    this.isGrounded = collision.isGrounded;

    // Edge clutch / Ender Pearl recovery ONLY when genuinely falling below island level into empty void
    if (!this.isTestBot && canPlaceBlocksOnMap(this.mapId) && !this.isGrounded && this.velocity.y < -3.5 && this.position.y < 9.6) {
      if (this.clutchCooldown <= 0 && this.hurtTimer <= 0.18) {
        if (tryBridgeClutch(this.position, this.velocity.y, world, onPlaceBlock, this.mapId)) {
          this.clutchCooldown = 0.3;
          this.swingTimer = this.SWING_DURATION;
          lookDown = true;
        }
      }
      this.tryVoidEnderPearlClutch(world);
    }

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
    this.currentYaw += angleDiff * Math.min(1, dt * 15);

    let targetPitch = 0;
    if (lookDown) {
      targetPitch = 0.62;
    } else if (seesPlayer && horizDistToPlayer > 0.2) {
      const dy = (playerPos.y + 1.45) - (this.position.y + 1.55);
      targetPitch = THREE.MathUtils.clamp(-Math.atan2(dy, horizDistToPlayer), -0.55, 0.55);
    }
    this.currentPitch += (targetPitch - this.currentPitch) * Math.min(1, dt * 12);

    // Sync held item visually (apple when eating, wool strictly while bridging, sword in combat)
    if (isEatingGapple) {
      this.syncHeldVisual('golden_apple');
    } else if (isActivelyBridging && (!seesPlayer || distToPlayer > 4.2)) {
      this.syncHeldVisual('wool');
    } else {
      this.syncHeldVisual(this.swordId);
    }

    this.model.visible = true;
    this.model.rotation.y = this.currentYaw;
    this.model.head.rotation.x = this.currentPitch;
    this.model.position.copy(this.position);

    // Skilled PvP melee attack (crit + W-tap sprint reset + human cadence)
    if (
      this.attackEnabled &&
      !isEatingGapple &&
      (seesPlayer || heardPlayer) &&
      distToPlayer <= 3.05 &&
      this.attackTimer >= this.nextAttackInterval
    ) {
      this.attackTimer = 0;
      this.nextAttackInterval = 0.44 + Math.random() * 0.14;
      this.swingTimer = this.SWING_DURATION;
      this.wTapPauseTimer = 0.09;
      const isCrit = !this.isGrounded && this.velocity.y < -0.5;
      const hitDamage = this.swordDamage + (isCrit ? 1 : 0);
      onHitPlayer?.(hitDamage);
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const isMoving = horizSpeed > 0.6;
    const swingProgress = this.swingTimer > 0 ? 1 - this.swingTimer / this.SWING_DURATION : 0;
    const hurtProgress = this.hurtTimer > 0 ? 1 - this.hurtTimer / this.HURT_DURATION : 0;

    this.model.updateAnimation(time, isMoving, Math.min(12, Math.max(6, horizSpeed * 1.6)), {
      swingProgress,
      hurtProgress,
      isSneaking,
      headPitch: this.currentPitch,
      shieldActive: performance.now() < this.spawnShieldUntil,
    });
  }

  public takeDamage(amount: number, knockbackDir: THREE.Vector3) {
    if (!this.isAlive || this.invulnTimer > 0 || performance.now() < this.spawnShieldUntil) return;
    const reduction = this.armorTier === 3 ? 0.6 : this.armorTier === 2 ? 0.4 : this.armorTier === 1 ? 0.2 : 0;
    const finalDamage = Math.max(1, Math.round(amount * (1 - reduction)));
    this.health -= finalDamage;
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
      this.memoryTimer = 4.5;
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
    this.eatingGappleTimer = 0;
    this.wTapPauseTimer = 0;
    this.bridgeState = createInitialBridgeState();
    this.navPath = [];
    this.navPathIndex = 0;
    this.repathTimer = 0;
    this.stuckTimer = 0;
    this.hasMemoryOfPlayer = false;
    this.memoryTimer = 0;
    this.investigateBaseTimer = 0;
    this.spawnShieldUntil = performance.now() + 500;
    this.currentYaw = spawnPos.z < 0 ? 0 : Math.PI;
    this.currentPitch = 0;
    this.velocity.set(0, 0, 0);
    this.position.copy(spawnPos);
    this.lastProgressPos.copy(spawnPos);
    this.model.position.copy(spawnPos);

    // Authentic BedWars death penalty: armor stays permanent, sword drops to wood (flat arena keeps diamond gear)
    if (this.mapId === 'flat_stone') {
      this.armorTier = 3;
      this.swordId = 'sword_diamond';
      this.swordDamage = 7;
      this.currentHeldVisual = 'sword_diamond';
      this.model.setHeldItem?.({ id: 'sword_diamond', type: 'weapon' }, 'blue');
      this.model.setArmorTier?.(3);
    } else {
      this.swordId = 'sword_wood';
      this.swordDamage = 4;
      this.currentHeldVisual = 'sword_wood';
      this.model.setHeldItem?.({ id: 'sword_wood', type: 'weapon' }, 'blue');
      this.model.setArmorTier?.(this.armorTier);
    }
    this.model.visible = true;
    this.model.updateAnimation(0, false, 8, { swingProgress: 0, hurtProgress: 0, shieldActive: true });
  }
}
