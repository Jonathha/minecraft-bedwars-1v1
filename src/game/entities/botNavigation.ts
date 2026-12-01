import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType } from '../../types/game';

const _goalVec = new THREE.Vector3();

const SEARCH_WAYPOINTS = [
  new THREE.Vector3(0, 10.5, 21),
  new THREE.Vector3(0, 10.5, 0),
  new THREE.Vector3(0, 10.5, -21),
];

export interface BotNavState {
  mode: 'follow' | 'bridge';
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  isGrounded: boolean;
  investigateBaseTimer: number;
  blueBedWasAlive: boolean;
  searchWaypointIdx: number;
  bridgeCooldown: number;
  bridgeLookTimer: number;
  jumpCooldown: number;
  strafeDir: number;
  swingTimer: number;
  bedBreakTimer: number;
  wallBreakTimer: number;
  stuckTimer: number;
  lastProgressPos: THREE.Vector3;
  swingDuration: number;
}

export interface BotNavOutput {
  wishVx: number;
  wishVz: number;
  lookTargetX: number;
  lookTargetZ: number;
  lookDown: boolean;
  preventFallEdge: boolean;
}

function hasSolidColumnAt(world: VoxelWorld, x: number, baseY: number, z: number): boolean {
  const rx = Math.round(x);
  const rz = Math.round(z);
  const footY = Math.round(baseY - 0.5);
  return (
    world.isSolid(rx, footY, rz) ||
    world.isSolid(rx, footY - 1, rz) ||
    world.isSolid(rx, footY - 2, rz)
  );
}

function findSupportingBlock(
  world: VoxelWorld,
  px: number,
  py: number,
  pz: number
): { x: number; y: number; z: number } | null {
  const checkY = Math.floor(py - 0.1);
  const margin = 0.25;
  let best: { x: number; y: number; z: number } | null = null;
  let bestDistSq = Infinity;

  for (let dy = 0; dy >= -1; dy--) {
    const y = checkY + dy;
    const minX = Math.floor(px - 0.5 - margin);
    const maxX = Math.floor(px + 0.5 + margin);
    const minZ = Math.floor(pz - 0.5 - margin);
    const maxZ = Math.floor(pz + 0.5 + margin);

    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        if (!world.isSolid(x, y, z)) continue;
        if (
          px >= x - 0.5 - margin &&
          px <= x + 0.5 + margin &&
          pz >= z - 0.5 - margin &&
          pz <= z + 0.5 + margin
        ) {
          const dSq = (px - x) * (px - x) + (pz - z) * (pz - z);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            best = { x, y, z };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function hasBlockSupport(world: VoxelWorld, x: number, y: number, z: number): boolean {
  return (
    world.isSolid(x + 1, y, z) ||
    world.isSolid(x - 1, y, z) ||
    world.isSolid(x, y + 1, z) ||
    world.isSolid(x, y - 1, z) ||
    world.isSolid(x, y, z + 1) ||
    world.isSolid(x, y, z - 1)
  );
}

export function computeBotNavigation(
  state: BotNavState,
  dt: number,
  world: VoxelWorld,
  playerAlive: boolean,
  seesPlayer: boolean,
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
  let preventFallEdge = false;

  const redBedAlive =
    world.getBlock(0, 11, 25) === BlockType.BED_RED ||
    world.getBlock(0, 11, 26) === BlockType.BED_RED;
  const blueBedAlive =
    world.getBlock(0, 11, -25) === BlockType.BED_BLUE ||
    world.getBlock(0, 11, -26) === BlockType.BED_BLUE;

  if (state.blueBedWasAlive && !blueBedAlive) {
    state.investigateBaseTimer = 6.0;
  }
  state.blueBedWasAlive = blueBedAlive;

  let hasGoal = false;
  let pursuingBed = false;
  let pursuingKnownPlayer = false;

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
      playerAlive && knownPlayerPos !== null && blueBedAlive && knownPlayerPos.z < -8;
    const playerClose =
      playerAlive &&
      knownPlayerPos !== null &&
      knownHorizDist < 9.0 &&
      Math.abs(knownPlayerPos.y - state.position.y) < 5.5;

    if (!playerAlive && redBedAlive) {
      hasGoal = true;
      pursuingBed = true;
      if (state.position.z < 14 && Math.abs(state.position.x) > 1.2) {
        _goalVec.set(0, 10.5, Math.min(14, state.position.z + 4));
      } else {
        _goalVec.set(0, 11, 25);
      }
    } else if (playerThreateningOwnBed || playerClose) {
      _goalVec.copy(knownPlayerPos!);
      hasGoal = true;
      pursuingKnownPlayer = true;
    } else if (state.investigateBaseTimer > 0) {
      _goalVec.set(0, 10.5, -24);
      hasGoal = true;
      if (Math.hypot(-state.position.x, -24 - state.position.z) < 2.0) {
        state.investigateBaseTimer = 0;
      }
    } else if (redBedAlive) {
      hasGoal = true;
      pursuingBed = true;
      if (state.position.z < 14 && Math.abs(state.position.x) > 1.2) {
        _goalVec.set(0, 10.5, Math.min(14, state.position.z + 4));
      } else {
        _goalVec.set(0, 11, 25);
      }
    } else if (playerAlive && knownPlayerPos) {
      _goalVec.copy(knownPlayerPos);
      hasGoal = true;
      pursuingKnownPlayer = true;
    } else {
      hasGoal = true;
      const wp = SEARCH_WAYPOINTS[state.searchWaypointIdx % SEARCH_WAYPOINTS.length];
      if (Math.hypot(wp.x - state.position.x, wp.z - state.position.z) < 2.2) {
        state.searchWaypointIdx = (state.searchWaypointIdx + 1) % SEARCH_WAYPOINTS.length;
      }
      _goalVec.copy(SEARCH_WAYPOINTS[state.searchWaypointIdx]);
    }
  }

  if (hasGoal) {
    const toGoalX = _goalVec.x - state.position.x;
    const toGoalZ = _goalVec.z - state.position.z;
    const goalDistXZ = Math.hypot(toGoalX, toGoalZ);

    lookTargetX = _goalVec.x;
    lookTargetZ = _goalVec.z;

    const distToRedBed = Math.hypot(state.position.x, state.position.z - 25);
    if (pursuingBed && redBedAlive && distToRedBed <= 4.0 && Math.abs(state.position.y - 10.5) < 3.5) {
      wishVx = 0;
      wishVz = 0;
      lookTargetX = 0;
      lookTargetZ = 25;
      lookDown = true;
      state.stuckTimer = 0;
      if (state.swingTimer <= 0) state.swingTimer = state.swingDuration;
      state.bedBreakTimer += dt;
      if (state.bedBreakTimer >= 0.75) {
        state.bedBreakTimer = 0;
        world.removeBlock(0, 11, 25);
        world.removeBlock(0, 11, 26);
        onBreakRedBed?.();
      }
    } else {
      state.bedBreakTimer = 0;
      const stopDist = pursuingKnownPlayer ? 2.15 : 1.35;

      if (goalDistXZ > stopDist) {
        if (Math.hypot(state.position.x - state.lastProgressPos.x, state.position.z - state.lastProgressPos.z) > 0.16) {
          state.lastProgressPos.copy(state.position);
          state.stuckTimer = 0;
        } else {
          state.stuckTimer += dt;
          if (state.stuckTimer > 1.2) {
            state.strafeDir = -state.strafeDir;
            state.stuckTimer = 0.35;
            if (state.isGrounded && state.jumpCooldown <= 0) {
              state.velocity.y = 8.5;
              state.isGrounded = false;
              state.jumpCooldown = 0.65;
            }
          }
        }

        const dirX = toGoalX / goalDistXZ;
        const dirZ = toGoalZ / goalDistXZ;
        const moveSpeed = state.mode === 'bridge' ? 5.6 : 4.6;

        const curBx = Math.round(state.position.x);
        const curBz = Math.round(state.position.z);
        const feetY = Math.round(state.position.y - 0.5);
        const onNarrowBridge =
          (!world.isSolid(curBx - 1, feetY, curBz) && !world.isSolid(curBx + 1, feetY, curBz)) ||
          (!world.isSolid(curBx, feetY, curBz - 1) && !world.isSolid(curBx, feetY, curBz + 1));

        let strafeWeight = 0;
        if (
          !pursuingBed &&
          !onNarrowBridge &&
          seesPlayer &&
          horizDistToPlayer < 5.5 &&
          state.isGrounded
        ) {
          strafeWeight = 0.42 * state.strafeDir;
        }

        const perpX = -dirZ;
        const perpZ = dirX;

        let steerOffsetX = perpX * strafeWeight;
        let steerOffsetZ = perpZ * strafeWeight;
        if (state.stuckTimer > 0.45 && !onNarrowBridge) {
          steerOffsetX += perpX * 0.85 * state.strafeDir;
          steerOffsetZ += perpZ * 0.85 * state.strafeDir;
        }

        const rawMoveX = dirX + steerOffsetX;
        const rawMoveZ = dirZ + steerOffsetZ;
        const normLen = Math.hypot(rawMoveX, rawMoveZ) || 1;
        const moveDirX = rawMoveX / normLen;
        const moveDirZ = rawMoveZ / normLen;

        const probeDist = 0.72;
        const aheadX = state.position.x + moveDirX * probeDist;
        const aheadZ = state.position.z + moveDirZ * probeDist;
        const aheadBx = Math.round(aheadX);
        const aheadBz = Math.round(aheadZ);
        const stepUpAhead =
          world.isSolid(aheadBx, feetY + 1, aheadBz) &&
          !world.isSolid(aheadBx, feetY + 2, aheadBz);
        const hasAheadGround =
          hasSolidColumnAt(world, aheadX, state.position.y, aheadZ) || stepUpAhead;

        if (!hasAheadGround && state.isGrounded) {
          if (state.mode === 'bridge' && state.position.y >= 1.5) {
            preventFallEdge = true;
            const support = findSupportingBlock(
              world,
              state.position.x,
              state.position.y,
              state.position.z
            );

            if (support) {
              const stepX = Math.abs(dirX) >= Math.abs(dirZ) ? Math.sign(dirX) : 0;
              const stepZ = Math.abs(dirZ) > Math.abs(dirX) ? Math.sign(dirZ) : 0;

              let placeX = support.x + stepX;
              let placeY = support.y;
              let placeZ = support.z + stepZ;

              if (world.isSolid(placeX, placeY, placeZ)) {
                if (!world.isSolid(aheadBx, support.y, aheadBz)) {
                  placeX = aheadBx;
                  placeZ = aheadBz;
                } else {
                  const altX = support.x + (stepX === 0 ? Math.sign(dirX) : 0);
                  const altZ = support.z + (stepZ === 0 ? Math.sign(dirZ) : 0);
                  if (!world.isSolid(altX, support.y, altZ)) {
                    placeX = altX;
                    placeZ = altZ;
                  }
                }
              }

              if (
                _goalVec.y > state.position.y + 0.9 &&
                world.isSolid(placeX, placeY, placeZ) &&
                !world.isSolid(placeX, placeY + 1, placeZ)
              ) {
                placeY = support.y + 1;
              }

              if (!world.isSolid(placeX, placeY, placeZ) && hasBlockSupport(world, placeX, placeY, placeZ)) {
                state.bridgeLookTimer = 0.24;
                lookDown = true;
                if (state.bridgeCooldown <= 0) {
                  world.setBlock(placeX, placeY, placeZ, BlockType.BLUE_WOOL, true);
                  onPlaceBlock?.(placeX, placeY, placeZ, BlockType.BLUE_WOOL);
                  state.swingTimer = state.swingDuration;
                  state.bridgeCooldown = 0.52;
                }
                wishVx = moveDirX * 2.4;
                wishVz = moveDirZ * 2.4;
              } else if (world.isSolid(placeX, placeY, placeZ)) {
                wishVx = moveDirX * 3.0;
                wishVz = moveDirZ * 3.0;
              } else {
                wishVx = (support.x - state.position.x) * 3.2;
                wishVz = (support.z - state.position.z) * 3.2;
              }
            } else {
              wishVx = moveDirX * 2.0;
              wishVz = moveDirZ * 2.0;
            }
          } else {
            const farGround = hasSolidColumnAt(
              world,
              state.position.x + moveDirX * 1.9,
              state.position.y,
              state.position.z + moveDirZ * 1.9
            );
            if (farGround && state.jumpCooldown <= 0) {
              state.velocity.y = 8.5;
              state.isGrounded = false;
              state.jumpCooldown = 0.55;
              wishVx = moveDirX * moveSpeed;
              wishVz = moveDirZ * moveSpeed;
            } else {
              preventFallEdge = true;
              wishVx = 0;
              wishVz = 0;
            }
          }
        } else {
          wishVx = moveDirX * moveSpeed;
          wishVz = moveDirZ * moveSpeed;

          const obsX = Math.round(state.position.x + dirX * 0.78);
          const obsZ = Math.round(state.position.z + dirZ * 0.78);
          const lowerBlocked = world.isSolid(obsX, feetY + 1, obsZ);
          const upperBlocked = world.isSolid(obsX, feetY + 2, obsZ);

          if (lowerBlocked && !upperBlocked && state.isGrounded && state.jumpCooldown <= 0) {
            state.velocity.y = 8.5;
            state.isGrounded = false;
            state.jumpCooldown = 0.45;
          } else if ((lowerBlocked && upperBlocked) || (lowerBlocked && state.isGrounded && state.jumpCooldown > 0.1)) {
            const targetBlockY = upperBlocked ? feetY + 2 : feetY + 1;
            if (world.isPlayerPlaced(obsX, targetBlockY, obsZ)) {
              if (state.swingTimer <= 0) state.swingTimer = state.swingDuration;
              state.wallBreakTimer += dt;
              if (state.wallBreakTimer >= 0.42) {
                state.wallBreakTimer = 0;
                world.removeBlock(obsX, targetBlockY, obsZ);
                onBreakBlock?.(obsX, targetBlockY, obsZ);
              }
            }
          } else {
            state.wallBreakTimer = 0;
          }

          if (
            seesPlayer &&
            !pursuingBed &&
            state.isGrounded &&
            state.jumpCooldown <= 0 &&
            horizDistToPlayer > 2.3 &&
            horizDistToPlayer < 4.5 &&
            hasAheadGround &&
            Math.random() < dt * 2.4
          ) {
            state.velocity.y = 8.5;
            state.isGrounded = false;
            state.jumpCooldown = 0.85;
          }
        }
      } else if (seesPlayer && !pursuingBed && horizDistToPlayer < 1.65 && state.isGrounded) {
        const awayX = -(toGoalX / (goalDistXZ || 1));
        const awayZ = -(toGoalZ / (goalDistXZ || 1));
        wishVx = (awayX * 0.5 + -awayZ * 0.85 * state.strafeDir) * 3.8;
        wishVz = (awayZ * 0.5 + awayX * 0.85 * state.strafeDir) * 3.8;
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
    preventFallEdge,
  };
}
