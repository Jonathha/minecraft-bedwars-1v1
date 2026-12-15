import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType, MapId } from '../../types/game';
import { canPlaceBlocksOnMap, getMapSpec, hasBedsOnMap, hasShopsOnMap } from '../../shared/arenaMaps';
import {
  BotBridgeState,
  chooseBridgeStyleAndRoute,
  executeWaypointBridgeStep,
  hasBlockSupport,
  placeBotWoolBlock,
} from './botBridging';
import {
  BotWaypoint,
  findBotPath,
  isStandableFloor,
} from './botPathfinder';

const _goalVec = new THREE.Vector3();

// Aggressive hunting waypoints once enemy bed is destroyed (never retreats to Blue Bed to camp)
const CLASSIC_HUNT_WAYPOINTS = [
  new THREE.Vector3(0, 10.5, 21),
  new THREE.Vector3(5, 11.5, 22),
  new THREE.Vector3(-5, 11.5, 22),
  new THREE.Vector3(0, 10.5, 8),
  new THREE.Vector3(0, 10.5, 0),
  new THREE.Vector3(-5, 10.5, -6),
  new THREE.Vector3(5, 10.5, -6),
];

const FLAT_STONE_HUNT_WAYPOINTS = [
  new THREE.Vector3(0, 10.5, 25),
  new THREE.Vector3(8, 10.5, 24),
  new THREE.Vector3(-8, 10.5, 24),
  new THREE.Vector3(14, 10.5, 2),
  new THREE.Vector3(-14, 10.5, 2),
  new THREE.Vector3(0, 10.5, 4),
  new THREE.Vector3(0, 10.5, -16),
];

function getBlueBedDefenseSpots(blueFrontZ: number): [number, number, number][] {
  return [
    [0, 11, blueFrontZ + 1],
    [-1, 11, blueFrontZ],
    [1, 11, blueFrontZ],
    [0, 12, blueFrontZ],
  ];
}

function getRedBedCoverSpots(redFrontZ: number, redBackZ: number): [number, number, number][] {
  return [
    [0, 11, redFrontZ - 1],
    [-1, 11, redFrontZ],
    [1, 11, redFrontZ],
    [0, 12, redFrontZ],
    [0, 11, redBackZ + 1],
    [-1, 11, redBackZ],
    [1, 11, redBackZ],
    [0, 12, redBackZ],
  ];
}

export interface BotNavState {
  mode: 'follow' | 'bridge';
  isTestBot: boolean;
  mapId?: MapId;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  isGrounded: boolean;
  investigateBaseTimer: number;
  blueBedWasAlive: boolean;
  redBedWasAlive: boolean;
  redBedBrokenTimer: number;
  searchWaypointIdx: number;
  jumpCooldown: number;
  strafeDir: number;
  swingTimer: number;
  bedBreakTimer: number;
  wallBreakTimer: number;
  defenseBuildTimer: number;
  defenseBlocksPlaced: number;
  stuckTimer: number;
  lastProgressPos: THREE.Vector3;
  swingDuration: number;
  bridge: BotBridgeState;
  path: BotWaypoint[];
  pathIndex: number;
  pathGoalPos: THREE.Vector3;
  repathTimer: number;
}

export interface BotNavContext {
  playerRespawning: boolean;
  isEatingGapple: boolean;
  wantShopVisit: boolean;
  wTapPauseTimer: number;
  lastKnownPlayerVel?: THREE.Vector3;
}

export interface BotNavOutput {
  wishVx: number;
  wishVz: number;
  lookTargetX: number;
  lookTargetZ: number;
  lookDown: boolean;
  isSneaking: boolean;
  preventFallEdge: boolean;
  reachedShop: boolean;
  isActivelyBridging: boolean;
}

export function hasSolidColumnAt(world: VoxelWorld, x: number, baseY: number, z: number): boolean {
  const rx = Math.round(x);
  const rz = Math.round(z);
  const footY = Math.round(baseY - 0.5);
  return (
    world.isSolid(rx, footY, rz) ||
    world.isSolid(rx, footY - 1, rz) ||
    world.isSolid(rx, footY - 2, rz)
  );
}

function hasWideSafeGroundAround(world: VoxelWorld, pos: THREE.Vector3): boolean {
  const bx = Math.round(pos.x);
  const bz = Math.round(pos.z);
  const fy = Math.round(pos.y - 0.5);
  return (
    world.isSolid(bx + 1, fy, bz) &&
    world.isSolid(bx - 1, fy, bz) &&
    world.isSolid(bx, fy, bz + 1) &&
    world.isSolid(bx, fy, bz - 1)
  );
}

function getBlockBreakTime(type: BlockType): number {
  if (type === BlockType.OBSIDIAN) return 1.5;
  if (type === BlockType.BRICKS || type === BlockType.STONE) return 0.72;
  if (type === BlockType.WOOD) return 0.55;
  return 0.36;
}

function findBlockingRedBedDefense(
  world: VoxelWorld,
  botPos: THREE.Vector3,
  redBedCoverSpots: [number, number, number][]
): { x: number; y: number; z: number; breakTime: number } | null {
  let best: { x: number; y: number; z: number; breakTime: number; distSq: number } | null = null;
  for (const [bx, by, bz] of redBedCoverSpots) {
    if (!world.isPlayerPlaced(bx, by, bz)) continue;
    const dSq = (bx - botPos.x) ** 2 + (by - (botPos.y + 1)) ** 2 + (bz - botPos.z) ** 2;
    if (dSq <= 18 && (!best || dSq < best.distSq)) {
      best = {
        x: bx,
        y: by,
        z: bz,
        breakTime: getBlockBreakTime(world.getBlock(bx, by, bz)),
        distSq: dSq,
      };
    }
  }
  return best ? { x: best.x, y: best.y, z: best.z, breakTime: best.breakTime } : null;
}

function hasClearWalkSegment(
  world: VoxelWorld,
  fromPos: THREE.Vector3,
  toWp: BotWaypoint,
  groundY: number
): boolean {
  const dx = toWp.x - fromPos.x;
  const dz = toWp.z - fromPos.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.ceil(dist * 2.5);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = Math.round(fromPos.x + dx * t);
    const sz = Math.round(fromPos.z + dz * t);
    if (!isStandableFloor(world, sx, groundY, sz)) return false;
  }
  return true;
}

export function computeBotNavigation(
  state: BotNavState,
  ctx: BotNavContext,
  dt: number,
  world: VoxelWorld,
  playerAlive: boolean,
  seesPlayer: boolean,
  heardPlayer: boolean,
  knownPlayerPos: THREE.Vector3 | null,
  horizDistToPlayer: number,
  initialLookTargetX: number,
  initialLookTargetZ: number,
  initialLookDown: boolean,
  onBreakRedBed?: () => void,
  onPlaceBlock?: (x: number, y: number, z: number, type: BlockType) => void,
  onBreakBlock?: (x: number, y: number, z: number) => void
): BotNavOutput {
  let wishVx = 0;
  let wishVz = 0;
  let lookTargetX = initialLookTargetX;
  let lookTargetZ = initialLookTargetZ;
  let lookDown = initialLookDown;
  let isSneaking = false;
  let preventFallEdge = false;
  let reachedShop = false;
  let isActivelyBridging = false;

  if (state.bridge.bridgeCooldown > 0) state.bridge.bridgeCooldown = Math.max(0, state.bridge.bridgeCooldown - dt);
  if (state.bridge.bridgeLookTimer > 0) state.bridge.bridgeLookTimer = Math.max(0, state.bridge.bridgeLookTimer - dt);
  if (state.bridge.styleTimer > 0) state.bridge.styleTimer = Math.max(0, state.bridge.styleTimer - dt);
  if (state.redBedBrokenTimer > 0) state.redBedBrokenTimer = Math.max(0, state.redBedBrokenTimer - dt);
  if (state.defenseBuildTimer > 0) state.defenseBuildTimer = Math.max(0, state.defenseBuildTimer - dt);
  if (state.repathTimer > 0) state.repathTimer = Math.max(0, state.repathTimer - dt);

  const mapId = state.mapId;
  const spec = getMapSpec(mapId);
  const redBedFront = spec.redBedCells[0];
  const redBedBack = spec.redBedCells[1];
  const blueBedFront = spec.blueBedCells[0];
  const redBedCoverSpots = getRedBedCoverSpots(redBedFront.z, redBedBack.z);
  const blueBedDefenseSpots = getBlueBedDefenseSpots(blueBedFront.z);
  const huntWaypoints = mapId === 'flat_stone' ? FLAT_STONE_HUNT_WAYPOINTS : CLASSIC_HUNT_WAYPOINTS;
  const blueShopStandX = spec.blueShopPos.x + 0.9;
  const blueShopStandZ = spec.blueShopPos.z;
  const ownBaseZCutoff = mapId === 'flat_stone' ? -16 : -13;
  const ownDefenseApproachZ = mapId === 'flat_stone' ? -26.5 : -22.5;
  const ownBedInvestigateZ = blueBedFront.z + 1;
  const redBedApproachZ = redBedFront.z - 1;
  const redSpawnWatchZ = spec.redSpawn.z - 1.8;

  const mapHasBeds = hasBedsOnMap(mapId);
  const mapHasShops = hasShopsOnMap(mapId);
  const mapCanPlace = canPlaceBlocksOnMap(mapId);
  const redBedAlive = mapHasBeds && spec.redBedCells.some(c => world.getBlock(c.x, c.y, c.z) === BlockType.BED_RED);
  const blueBedAlive = mapHasBeds && spec.blueBedCells.some(c => world.getBlock(c.x, c.y, c.z) === BlockType.BED_BLUE);

  if (state.redBedWasAlive && !redBedAlive) {
    state.redBedBrokenTimer = 8.5;
    state.investigateBaseTimer = 0;
    state.searchWaypointIdx = 0;
    state.repathTimer = 0;
  }
  state.redBedWasAlive = redBedAlive;

  if (state.blueBedWasAlive && !blueBedAlive) {
    if (state.position.z < -4 || redBedAlive) {
      state.investigateBaseTimer = 5.0;
    }
  }
  state.blueBedWasAlive = blueBedAlive;

  let hasGoal = false;
  let pursuingBed = false;
  let pursuingKnownPlayer = false;
  let watchingRedSpawn = false;
  let visitingShop = false;

  const distToRedBed = Math.hypot(state.position.x - redBedFront.x, state.position.z - redBedFront.z);

  if (state.mode === 'follow') {
    if (playerAlive && knownPlayerPos) {
      _goalVec.copy(knownPlayerPos);
      hasGoal = true;
      pursuingKnownPlayer = true;
    }
  } else {
    const knownHorizDist = knownPlayerPos
      ? Math.hypot(knownPlayerPos.x - state.position.x, knownPlayerPos.z - state.position.z)
      : Infinity;
    const playerThreateningOwnBed =
      playerAlive && knownPlayerPos !== null && blueBedAlive && knownPlayerPos.z < -7;
    const playerClose =
      playerAlive &&
      knownPlayerPos !== null &&
      knownHorizDist < 10.5 &&
      Math.abs(knownPlayerPos.y - state.position.y) < 6.0;
    const finishingRedBed = redBedAlive && distToRedBed < 4.5 && (!playerAlive || knownHorizDist > 3.2);

    // Quick initial bed defense when safe at Blue Island (non-test matches)
    const shouldDefendBlueBed =
      !state.isTestBot &&
      mapHasBeds &&
      mapCanPlace &&
      blueBedAlive &&
      state.defenseBlocksPlaced < 3 &&
      state.position.z < ownBaseZCutoff &&
      (!knownPlayerPos || knownHorizDist > 13);

    let defendingBlueBedNow = false;
    if (shouldDefendBlueBed) {
      for (const [dx, dy, dz] of blueBedDefenseSpots) {
        if (world.isSolid(dx, dy, dz)) continue;
        const dToSpot = Math.hypot(dx - state.position.x, dz - state.position.z);
        if (dToSpot <= 4.3) {
          defendingBlueBedNow = true;
          if (state.defenseBuildTimer <= 0) {
            if (placeBotWoolBlock(world, dx, dy, dz, onPlaceBlock, mapId)) {
              state.defenseBlocksPlaced++;
              state.defenseBuildTimer = 0.2;
              state.swingTimer = state.swingDuration;
              lookTargetX = dx;
              lookTargetZ = dz;
              lookDown = true;
            } else {
              state.defenseBlocksPlaced++;
            }
          }
          break;
        } else {
          _goalVec.set(0, 10.5, ownDefenseApproachZ);
          hasGoal = true;
          defendingBlueBedNow = true;
          break;
        }
      }
      if (!defendingBlueBedNow) {
        state.defenseBlocksPlaced = 3;
      }
    }

    if (!hasGoal && !defendingBlueBedNow) {
      if (!playerAlive && redBedAlive) {
        _goalVec.set(0, 10.5, redBedApproachZ);
        hasGoal = true;
        pursuingBed = true;
      } else if ((playerThreateningOwnBed || playerClose) && !finishingRedBed) {
        _goalVec.copy(knownPlayerPos!);
        if (ctx.lastKnownPlayerVel && knownHorizDist > 3.5 && !seesPlayer) {
          _goalVec.x += THREE.MathUtils.clamp(ctx.lastKnownPlayerVel.x * 0.4, -2.0, 2.0);
          _goalVec.z += THREE.MathUtils.clamp(ctx.lastKnownPlayerVel.z * 0.4, -2.0, 2.0);
        }
        hasGoal = true;
        pursuingKnownPlayer = true;
      } else if (
        !state.isTestBot &&
        mapHasShops &&
        ctx.wantShopVisit &&
        state.position.z < ownBaseZCutoff &&
        (!knownPlayerPos || knownHorizDist > 12.5)
      ) {
        _goalVec.set(blueShopStandX, 10.5, blueShopStandZ);
        hasGoal = true;
        visitingShop = true;
        if (Math.hypot(blueShopStandX - state.position.x, blueShopStandZ - state.position.z) < 2.2) {
          reachedShop = true;
        }
      } else if (state.investigateBaseTimer > 0 && redBedAlive) {
        _goalVec.set(0, 10.5, ownBedInvestigateZ);
        hasGoal = true;
        if (Math.hypot(-state.position.x, ownBedInvestigateZ - state.position.z) < 2.0) {
          state.investigateBaseTimer = 0;
        }
      } else if (redBedAlive) {
        _goalVec.set(0, 10.5, redBedApproachZ);
        hasGoal = true;
        pursuingBed = true;
      } else if (!playerAlive && (ctx.playerRespawning || state.redBedBrokenTimer > 0)) {
        _goalVec.set(0, 10.5, redSpawnWatchZ);
        hasGoal = true;
        watchingRedSpawn = true;
      } else if (playerAlive && knownPlayerPos) {
        _goalVec.copy(knownPlayerPos);
        if (ctx.lastKnownPlayerVel && knownHorizDist > 3.5 && !seesPlayer) {
          _goalVec.x += THREE.MathUtils.clamp(ctx.lastKnownPlayerVel.x * 0.4, -2.0, 2.0);
          _goalVec.z += THREE.MathUtils.clamp(ctx.lastKnownPlayerVel.z * 0.4, -2.0, 2.0);
        }
        hasGoal = true;
        pursuingKnownPlayer = true;
      } else {
        hasGoal = true;
        const wp = huntWaypoints[state.searchWaypointIdx % huntWaypoints.length];
        if (Math.hypot(wp.x - state.position.x, wp.z - state.position.z) < 2.2) {
          state.searchWaypointIdx = (state.searchWaypointIdx + 1) % huntWaypoints.length;
        }
        _goalVec.copy(huntWaypoints[state.searchWaypointIdx]);
      }
    }

    if (pursuingBed) {
      chooseBridgeStyleAndRoute(
        state.bridge,
        state.position,
        _goalVec,
        seesPlayer,
        knownPlayerPos,
        world
      );
    }
  }

  if (hasGoal) {
    const toGoalX = _goalVec.x - state.position.x;
    const toGoalZ = _goalVec.z - state.position.z;
    const goalDistXZ = Math.hypot(toGoalX, toGoalZ);

    lookTargetX = watchingRedSpawn ? 0 : _goalVec.x;
    lookTargetZ = watchingRedSpawn ? spec.redSpawn.z : _goalVec.z;

    if ((seesPlayer || heardPlayer) && pursuingKnownPlayer && knownPlayerPos) {
      lookTargetX = knownPlayerPos.x;
      lookTargetZ = knownPlayerPos.z;
    }

    // Check if Red Bed defense needs mining before hitting the bed
    const blockingDefense =
      pursuingBed && redBedAlive && distToRedBed <= 4.6
        ? findBlockingRedBedDefense(world, state.position, redBedCoverSpots)
        : null;

    if (blockingDefense && Math.abs(state.position.y - 10.5) < 4.5) {
      wishVx = 0;
      wishVz = 0;
      lookTargetX = blockingDefense.x;
      lookTargetZ = blockingDefense.z;
      lookDown = blockingDefense.y <= state.position.y + 0.6;
      state.stuckTimer = 0;
      state.bedBreakTimer = 0;
      if (state.swingTimer <= 0) state.swingTimer = state.swingDuration;
      state.wallBreakTimer += dt;
      if (state.wallBreakTimer >= blockingDefense.breakTime) {
        state.wallBreakTimer = 0;
        world.removeBlock(blockingDefense.x, blockingDefense.y, blockingDefense.z);
        onBreakBlock?.(blockingDefense.x, blockingDefense.y, blockingDefense.z);
        state.repathTimer = 0;
      }
    } else if (pursuingBed && redBedAlive && distToRedBed <= 3.6 && Math.abs(state.position.y - 10.5) < 4.0) {
      wishVx = 0;
      wishVz = 0;
      lookTargetX = redBedFront.x;
      lookTargetZ = redBedFront.z;
      lookDown = true;
      state.stuckTimer = 0;
      state.wallBreakTimer = 0;
      if (state.swingTimer <= 0) state.swingTimer = state.swingDuration;
      state.bedBreakTimer += dt;
      if (state.bedBreakTimer >= 0.7) {
        state.bedBreakTimer = 0;
        for (const c of spec.redBedCells) {
          world.removeBlock(c.x, c.y, c.z);
        }
        onBreakRedBed?.();
        state.repathTimer = 0;
      }
    } else {
      state.bedBreakTimer = 0;
      const stopDist = watchingRedSpawn
        ? 1.35
        : visitingShop
          ? 1.4
          : pursuingKnownPlayer
            ? (ctx.isEatingGapple ? 4.4 : 2.1)
            : 1.25;

      if (goalDistXZ > stopDist) {
        // Track movement progress for recovery if snagged
        if (Math.hypot(state.position.x - state.lastProgressPos.x, state.position.z - state.lastProgressPos.z) > 0.16) {
          state.lastProgressPos.copy(state.position);
          state.stuckTimer = 0;
        } else {
          state.stuckTimer += dt;
          if (state.stuckTimer > 0.85) {
            state.repathTimer = 0; // force path recomputation around obstacle
            state.stuckTimer = 0.2;
          }
        }

        // Only allow bridging when in bridge mode AND not right in melee combat on the same surface
        const inCloseMelee =
          pursuingKnownPlayer &&
          horizDistToPlayer <= 5.0 &&
          knownPlayerPos !== null &&
          Math.abs(knownPlayerPos.y - state.position.y) < 3.0;
        const allowBridging = state.mode === 'bridge' && mapCanPlace && !inCloseMelee;

        const goalMoved = _goalVec.distanceTo(state.pathGoalPos) > 2.2;
        const currentWp = state.pathIndex < state.path.length ? state.path[state.pathIndex] : null;
        const completingStairStep =
          currentWp !== null &&
          currentWp.action === 'stair_bridge' &&
          !goalMoved &&
          (Math.abs((currentWp.y + 0.5) - state.position.y) > 0.25 ||
            !world.isSolid(currentWp.x, currentWp.y, currentWp.z));

        if (
          !completingStairStep &&
          (state.repathTimer <= 0 ||
            goalMoved ||
            state.pathIndex >= state.path.length)
        ) {
          state.path = findBotPath(world, state.position, _goalVec, {
            allowBridging,
            bridgeStyle: state.bridge.style,
            routeLane: state.bridge.routeLane,
            stopDistanceToGoal: pursuingBed ? 1.5 : 1.15,
          });
          state.pathIndex = 0;
          state.pathGoalPos.copy(_goalVec);
          state.repathTimer = 0.28;
        }

        // Advance reached waypoints
        while (state.pathIndex < state.path.length) {
          const wp = state.path[state.pathIndex];
          const wpDistXZ = Math.hypot(wp.x - state.position.x, wp.z - state.position.z);
          const wpDy = Math.abs((wp.y + 0.5) - state.position.y);
          if (wp.action === 'bridge' || wp.action === 'stair_bridge') {
            if (world.isSolid(wp.x, wp.y, wp.z) && wpDistXZ <= 0.42 && wpDy <= 1.15) {
              state.pathIndex++;
              continue;
            }
          } else if (wp.action === 'break') {
            if (!wp.breakPos || !world.isSolid(wp.breakPos.x, wp.breakPos.y, wp.breakPos.z)) {
              state.pathIndex++;
              continue;
            }
          } else {
            if (wpDistXZ <= 0.48 && wpDy <= 1.15) {
              state.pathIndex++;
              continue;
            }
          }
          break;
        }

        const activeWp = state.pathIndex < state.path.length ? state.path[state.pathIndex] : null;

        if (activeWp && (activeWp.action === 'bridge' || activeWp.action === 'stair_bridge')) {
          // Verify target still has valid adjacent support if unplaced, otherwise replan
          if (
            !world.isSolid(activeWp.x, activeWp.y, activeWp.z) &&
            activeWp.action === 'bridge' &&
            !hasBlockSupport(world, activeWp.x, activeWp.y, activeWp.z)
          ) {
            state.repathTimer = 0;
            preventFallEdge = true;
            isSneaking = true;
          } else {
            const bridgeStep = executeWaypointBridgeStep(
              state.bridge,
              state.position,
              state.isGrounded,
              activeWp.x,
              activeWp.y,
              activeWp.z,
              activeWp.action === 'stair_bridge',
              world,
              onPlaceBlock,
              mapId
            );
            wishVx = bridgeStep.wishVx;
            wishVz = bridgeStep.wishVz;
            lookTargetX = bridgeStep.lookTargetX;
            lookTargetZ = bridgeStep.lookTargetZ;
            lookDown = bridgeStep.lookDown;
            isSneaking = bridgeStep.isSneaking;
            preventFallEdge = bridgeStep.preventFallEdge;
            isActivelyBridging = true;

            if (bridgeStep.placedBlock) {
              state.swingTimer = state.swingDuration;
            }
            if (bridgeStep.jumpRequested && state.isGrounded && state.jumpCooldown <= 0) {
              state.velocity.y = 8.6;
              state.isGrounded = false;
              state.jumpCooldown = 0.42;
            }
          }
        } else if (activeWp && activeWp.action === 'break' && activeWp.breakPos) {
          const bp = activeWp.breakPos;
          const distToBlock = Math.hypot(bp.x - state.position.x, bp.z - state.position.z);
          if (distToBlock <= 3.0) {
            wishVx = 0;
            wishVz = 0;
            lookTargetX = bp.x;
            lookTargetZ = bp.z;
            lookDown = bp.y <= state.position.y + 0.6;
            if (state.swingTimer <= 0) state.swingTimer = state.swingDuration;
            state.wallBreakTimer += dt;
            const reqTime = getBlockBreakTime(world.getBlock(bp.x, bp.y, bp.z));
            if (state.wallBreakTimer >= reqTime) {
              state.wallBreakTimer = 0;
              world.removeBlock(bp.x, bp.y, bp.z);
              onBreakBlock?.(bp.x, bp.y, bp.z);
              state.repathTimer = 0;
            }
          } else {
            const dX = bp.x - state.position.x;
            const dZ = bp.z - state.position.z;
            const len = Math.hypot(dX, dZ) || 1;
            wishVx = (dX / len) * 5.0;
            wishVz = (dZ / len) * 5.0;
            lookTargetX = bp.x;
            lookTargetZ = bp.z;
          }
        } else {
          // Walk / Jump along path (with smooth lookahead over consecutive flat walk tiles)
          let targetX = activeWp ? activeWp.x : _goalVec.x;
          let targetZ = activeWp ? activeWp.z : _goalVec.z;

          if (activeWp && activeWp.action === 'walk') {
            const maxLookAhead = Math.min(state.path.length - 1, state.pathIndex + 2);
            for (let idx = state.pathIndex + 1; idx <= maxLookAhead; idx++) {
              const cand = state.path[idx];
              if (cand.action !== 'walk' || cand.y !== activeWp.y) break;
              if (hasClearWalkSegment(world, state.position, cand, activeWp.y)) {
                targetX = cand.x;
                targetZ = cand.z;
              } else {
                break;
              }
            }
          }

          const stepDx = targetX - state.position.x;
          const stepDz = targetZ - state.position.z;
          const stepLen = Math.hypot(stepDx, stepDz) || 1;
          const dirX = stepDx / stepLen;
          const dirZ = stepDz / stepLen;

          let moveSpeed = state.mode === 'bridge' ? 5.85 : 4.8;
          if (ctx.isEatingGapple) moveSpeed *= 0.56;
          else if (ctx.wTapPauseTimer > 0 && pursuingKnownPlayer && horizDistToPlayer < 3.4) moveSpeed *= 0.3;

          const curBx = Math.round(state.position.x);
          const curBz = Math.round(state.position.z);
          const feetY = Math.round(state.position.y - 0.5);
          const onNarrowBridge =
            (!world.isSolid(curBx - 1, feetY, curBz) && !world.isSolid(curBx + 1, feetY, curBz)) ||
            (!world.isSolid(curBx, feetY, curBz - 1) && !world.isSolid(curBx, feetY, curBz + 1));

          const perpX = -dirZ;
          const perpZ = dirX;
          let strafeWeight = 0;

          if (
            !pursuingBed &&
            !onNarrowBridge &&
            seesPlayer &&
            horizDistToPlayer < 5.2 &&
            state.isGrounded &&
            hasWideSafeGroundAround(world, state.position)
          ) {
            const strafeProbeX = state.position.x + perpX * state.strafeDir * 0.95;
            const strafeProbeZ = state.position.z + perpZ * state.strafeDir * 0.95;
            if (hasSolidColumnAt(world, strafeProbeX, state.position.y, strafeProbeZ)) {
              strafeWeight = 0.44 * state.strafeDir;
            } else {
              state.strafeDir = -state.strafeDir;
            }
          }

          const rawMoveX = dirX + perpX * strafeWeight;
          const rawMoveZ = dirZ + perpZ * strafeWeight;
          const normLen = Math.hypot(rawMoveX, rawMoveZ) || 1;
          const moveDirX = rawMoveX / normLen;
          const moveDirZ = rawMoveZ / normLen;

          // Safety guard: never walk off unguarded ledge if not bridging
          const aheadX = state.position.x + moveDirX * 0.65;
          const aheadZ = state.position.z + moveDirZ * 0.65;
          const hasAheadSupport =
            hasSolidColumnAt(world, aheadX, state.position.y, aheadZ) ||
            (activeWp !== null && activeWp.action === 'jump');

          if (!hasAheadSupport && state.isGrounded && !activeWp) {
            preventFallEdge = true;
            wishVx = 0;
            wishVz = 0;
          } else {
            wishVx = moveDirX * moveSpeed;
            wishVz = moveDirZ * moveSpeed;
          }

          if (!(seesPlayer && pursuingKnownPlayer)) {
            lookTargetX = targetX;
            lookTargetZ = targetZ;
          }

          // Deliberate jump ONLY for A* step-up waypoints OR safe wide-ground crit-jumps
          if (
            activeWp &&
            activeWp.action === 'jump' &&
            state.isGrounded &&
            state.jumpCooldown <= 0 &&
            Math.hypot(activeWp.x - state.position.x, activeWp.z - state.position.z) <= 1.35
          ) {
            state.velocity.y = 8.6;
            state.isGrounded = false;
            state.jumpCooldown = 0.42;
          } else if (
            seesPlayer &&
            !pursuingBed &&
            !onNarrowBridge &&
            !ctx.isEatingGapple &&
            state.isGrounded &&
            state.jumpCooldown <= 0 &&
            horizDistToPlayer > 2.3 &&
            horizDistToPlayer < 4.1 &&
            hasWideSafeGroundAround(world, state.position) &&
            Math.random() < dt * 2.8
          ) {
            state.velocity.y = 8.4;
            state.isGrounded = false;
            state.jumpCooldown = 0.78;
          }
        }
      } else if (watchingRedSpawn) {
        wishVx = 0;
        wishVz = 0;
        lookTargetX = spec.redSpawn.x;
        lookTargetZ = spec.redSpawn.z;
        preventFallEdge = true;
      } else if (seesPlayer && !pursuingBed && horizDistToPlayer < 1.8 && state.isGrounded) {
        const awayX = -(toGoalX / (goalDistXZ || 1));
        const awayZ = -(toGoalZ / (goalDistXZ || 1));
        const backX = awayX * 0.5 + -awayZ * 0.85 * state.strafeDir;
        const backZ = awayZ * 0.5 + awayX * 0.85 * state.strafeDir;
        if (hasSolidColumnAt(world, state.position.x + backX * 0.9, state.position.y, state.position.z + backZ * 0.9)) {
          wishVx = backX * 4.0;
          wishVz = backZ * 4.0;
        }
        preventFallEdge = true;
      }
    }
  }

  return {
    wishVx,
    wishVz,
    lookTargetX,
    lookTargetZ,
    lookDown,
    isSneaking,
    preventFallEdge,
    reachedShop,
    isActivelyBridging,
  };
}
