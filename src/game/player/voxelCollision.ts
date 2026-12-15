import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType } from '../../types/game';
import { applySneakEdgeConstraint } from './sneakPhysics';
import { resolveVerticalMovement } from './verticalCollision';

export interface CollisionResult {
  isGrounded: boolean;
}

export interface BlockBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function getBlockBounds(x: number, y: number, z: number, world: VoxelWorld): BlockBounds | null {
  const type = world.getBlock(x, y, z);
  if (type === BlockType.AIR) return null;
  const isBed = type === BlockType.BED_RED || type === BlockType.BED_BLUE;
  return {
    minX: x - 0.5,
    maxX: x + 0.5,
    minY: y - 0.5,
    maxY: isBed ? y + 0.0625 : y + 0.5,
    minZ: z - 0.5,
    maxZ: z + 0.5,
  };
}

export function getRealBlockBounds(x: number, y: number, z: number, world: VoxelWorld): BlockBounds | null {
  const type = world.getRealBlock(x, y, z);
  if (type === BlockType.AIR) return null;
  const isBed = type === BlockType.BED_RED || type === BlockType.BED_BLUE;
  return {
    minX: x - 0.5,
    maxX: x + 0.5,
    minY: y - 0.5,
    maxY: isBed ? y + 0.0625 : y + 0.5,
    minZ: z - 0.5,
    maxZ: z + 0.5,
  };
}

/**
 * Checks if the player is physically resting on an authentic solid block in world.blocks.
 * Validates against ghost blocks, air jumps, and ground spoofing.
 */
export function checkRealGroundSupport(
  px: number,
  py: number,
  pz: number,
  r: number,
  world: VoxelWorld,
  _isSneaking = false
): boolean {
  const effectiveR = r;
  const minX = Math.floor(px - effectiveR + 0.5);
  const maxX = Math.floor(px + effectiveR + 0.4999);
  const minZ = Math.floor(pz - effectiveR + 0.5);
  const maxZ = Math.floor(pz + effectiveR + 0.4999);
  const checkMinY = Math.floor(py - 0.65);
  const checkMaxY = Math.floor(py + 0.1);

  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = checkMinY; y <= checkMaxY; y++) {
        if (world.isRealSolid(x, y + 1, z)) continue;
        const bounds = getRealBlockBounds(x, y, z, world);
        if (!bounds) continue;

        const top = bounds.maxY;
        // Player feet must genuinely be at or slightly above the exposed block top surface
        if (py >= top - 0.015 && py <= top + 0.12) {
          if (
            px + effectiveR > bounds.minX &&
            px - effectiveR < bounds.maxX &&
            pz + effectiveR > bounds.minZ &&
            pz - effectiveR < bounds.maxZ
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Checks if the player's bounding box overlaps any solid block.
 * Horizontal axes use exact bounds (marginXZ = 0) to prevent sub-millimeter wall penetration;
 * vertical axis uses a tiny floor/ceiling skin (marginY = 0.001) so resting at exact topY never snags.
 */
export function checkBlockOverlap(
  px: number,
  py: number,
  pz: number,
  r: number,
  h: number,
  world: VoxelWorld,
  marginXZ = 0,
  marginY = 0.001
): boolean {
  const pMinX = px - r;
  const pMaxX = px + r;
  const pMinY = py;
  const pMaxY = py + h;
  const pMinZ = pz - r;
  const pMaxZ = pz + r;

  const minX = Math.floor(pMinX + 0.5);
  const maxX = Math.floor(pMaxX + 0.4999);
  const minZ = Math.floor(pMinZ + 0.5);
  const maxZ = Math.floor(pMaxZ + 0.4999);
  const minY = Math.floor(pMinY + 0.5);
  const maxY = Math.floor(pMaxY + 0.4999);

  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        const bounds = getBlockBounds(x, y, z, world);
        if (!bounds) continue;
        if (
          pMaxX > bounds.minX + marginXZ &&
          pMinX < bounds.maxX - marginXZ &&
          pMaxY > bounds.minY + marginY &&
          pMinY < bounds.maxY - marginY &&
          pMaxZ > bounds.minZ + marginXZ &&
          pMinZ < bounds.maxZ - marginXZ
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Finds the nearest safe unoccupied position around a location (air feet + air head with solid ground below).
 */
export function findNearestSafeOpenPosition(
  pos: THREE.Vector3,
  world: VoxelWorld,
  radius = 0.28,
  height = 1.7
): THREE.Vector3 | null {
  const cx = Math.round(pos.x);
  const cy = Math.round(pos.y);
  const cz = Math.round(pos.z);

  let bestPos: THREE.Vector3 | null = null;
  let bestDistSq = Infinity;

  for (let dy = -2; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        const bx = cx + dx;
        const by = cy + dy;
        const bz = cz + dz;

        // Ground must be solid
        if (!world.isSolid(bx, by - 1, bz)) continue;
        // Target feet block must be AIR
        if (world.isSolid(bx, by, bz)) continue;
        // Target head block must be AIR
        if (world.isSolid(bx, by + 1, bz)) continue;

        const candX = bx;
        const candY = by - 0.5 + 0.001; // standing on ground top
        const candZ = bz;

        // Check that player bounding box is clear at this position
        if (!checkBlockOverlap(candX, candY, candZ, radius, height, world, 0.02, 0.02)) {
          const dSq = (candX - pos.x) ** 2 + (candY - pos.y) ** 2 + (candZ - pos.z) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPos = new THREE.Vector3(candX, candY, candZ);
          }
        }
      }
    }
  }

  return bestPos;
}

/**
 * Physical depenetration pushout: if the player overlaps a solid block,
 * push them out along the shallowest penetration axis so they never remain inside solid blocks.
 */
export function depenetratePlayer(
  pos: THREE.Vector3,
  radius: number,
  height: number,
  world: VoxelWorld
): void {
  const pMinX = pos.x - radius;
  const pMaxX = pos.x + radius;
  const pMinY = pos.y;
  const pMaxY = pos.y + height;
  const pMinZ = pos.z - radius;
  const pMaxZ = pos.z + radius;

  const minX = Math.floor(pMinX + 0.5);
  const maxX = Math.floor(pMaxX + 0.4999);
  const minZ = Math.floor(pMinZ + 0.5);
  const maxZ = Math.floor(pMaxZ + 0.4999);
  const minY = Math.floor(pMinY + 0.5);
  const maxY = Math.floor(pMaxY + 0.4999);

  let pushNegX = 0;
  let pushPosX = 0;
  let pushNegZ = 0;
  let pushPosZ = 0;
  let pushNegY = 0;
  let pushPosY = 0;
  let overlapCount = 0;

  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        const bounds = getBlockBounds(x, y, z, world);
        if (!bounds) continue;

        const overlapX1 = pMaxX - bounds.minX;
        const overlapX2 = bounds.maxX - pMinX;
        const overlapY1 = pMaxY - bounds.minY;
        const overlapY2 = bounds.maxY - pMinY;
        const overlapZ1 = pMaxZ - bounds.minZ;
        const overlapZ2 = bounds.maxZ - pMinZ;

        if (
          overlapX1 > 0.0001 &&
          overlapX2 > 0.0001 &&
          overlapY1 > 0.002 &&
          overlapY2 > 0.002 &&
          overlapZ1 > 0.0001 &&
          overlapZ2 > 0.0001
        ) {
          overlapCount++;
          const minPenX = overlapX1 < overlapX2 ? -overlapX1 : overlapX2;
          const minPenZ = overlapZ1 < overlapZ2 ? -overlapZ1 : overlapZ2;
          const minPenY = overlapY1 < overlapY2 ? -overlapY1 : overlapY2;

          const absX = Math.abs(minPenX);
          const absZ = Math.abs(minPenZ);
          const absY = Math.abs(minPenY);

          if (absX <= absZ && absX <= absY) {
            if (minPenX < 0) pushNegX = Math.max(pushNegX, absX);
            else pushPosX = Math.max(pushPosX, absX);
          } else if (absZ <= absX && absZ <= absY) {
            if (minPenZ < 0) pushNegZ = Math.max(pushNegZ, absZ);
            else pushPosZ = Math.max(pushPosZ, absZ);
          } else {
            if (minPenY < 0) pushNegY = Math.max(pushNegY, absY);
            else pushPosY = Math.max(pushPosY, absY);
          }
        }
      }
    }
  }

  if (overlapCount > 0) {
    if (overlapCount >= 6) {
      // Heavily buried or suffocation bug: find nearest clear spot
      const safe = findNearestSafeOpenPosition(pos, world, radius, height);
      if (safe) {
        pos.copy(safe);
        return;
      }
    }
    if (pushNegX > 0) pos.x -= pushNegX + 0.0001;
    if (pushPosX > 0) pos.x += pushPosX + 0.0001;
    if (pushNegZ > 0) pos.z -= pushNegZ + 0.0001;
    if (pushPosZ > 0) pos.z += pushPosZ + 0.0001;
    if (pushNegY > 0) pos.y -= pushNegY + 0.0001;
    if (pushPosY > 0) pos.y += pushPosY + 0.0001;
  }
}

function tryGroundedLowStep(
  candX: number,
  candZ: number,
  currentY: number,
  radius: number,
  height: number,
  world: VoxelWorld
): number | null {
  const minX = Math.floor(candX - radius + 0.5);
  const maxX = Math.floor(candX + radius + 0.4999);
  const minZ = Math.floor(candZ - radius + 0.5);
  const maxZ = Math.floor(candZ + radius + 0.4999);
  const minY = Math.floor(currentY + 0.5);
  const maxY = Math.floor(currentY + height + 0.4999);

  let highestStepTop = currentY;
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        const bounds = getBlockBounds(x, y, z, world);
        if (!bounds) continue;
        if (
          candX + radius > bounds.minX &&
          candX - radius < bounds.maxX &&
          currentY + height > bounds.minY + 0.001 &&
          currentY < bounds.maxY - 0.001 &&
          candZ + radius > bounds.minZ &&
          candZ - radius < bounds.maxZ
        ) {
          if (world.isSolid(x, y + 1, z) || bounds.maxY - currentY > 0.6) {
            return null;
          }
          highestStepTop = Math.max(highestStepTop, bounds.maxY);
        }
      }
    }
  }

  if (highestStepTop > currentY && !checkBlockOverlap(candX, highestStepTop, candZ, radius, height, world, 0, 0.001)) {
    return highestStepTop;
  }
  return null;
}

export function resolvePlayerMovement(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  dt: number,
  radius: number,
  height: number,
  world: VoxelWorld,
  isSneaking: boolean,
  isGrounded: boolean,
  useSmartMobileEdge = false
): CollisionResult {
  // 1. Sneak / Smart mobile edge prevention constraint
  const edgeMode = isSneaking ? 'sneak' : (useSmartMobileEdge ? 'mobile_smart' : 'none');
  const { allowedVx, allowedVz } = applySneakEdgeConstraint(
    pos,
    vel,
    dt,
    world,
    isSneaking,
    isGrounded,
    edgeMode
  );
  vel.x = allowedVx;
  vel.z = allowedVz;

  // 2. Resolve X movement with continuous face clamping
  const stepX = vel.x * dt;
  if (stepX !== 0) {
    const nextX = pos.x + stepX;
    if (!checkBlockOverlap(nextX, pos.y, pos.z, radius, height, world, 0, 0.001)) {
      pos.x = nextX;
    } else {
      const stepTop = isGrounded ? tryGroundedLowStep(nextX, pos.z, pos.y, radius, height, world) : null;
      if (stepTop !== null) {
        pos.x = nextX;
        pos.y = stepTop;
      } else {
        // Clamp precisely outside the block face across all swept X columns
        let clampedX = nextX;
        const minCheckZ = Math.floor(pos.z - radius + 0.5);
        const maxCheckZ = Math.floor(pos.z + radius + 0.4999);
        const minCheckY = Math.floor(pos.y + 0.5);
        const maxCheckY = Math.floor(pos.y + height + 0.4999);

        if (stepX > 0) {
          const startCol = Math.floor(pos.x + radius + 0.5);
          const endCol = Math.floor(nextX + radius + 0.4999);
          for (let checkX = startCol; checkX <= endCol; checkX++) {
            for (let z = minCheckZ; z <= maxCheckZ; z++) {
              for (let y = minCheckY; y <= maxCheckY; y++) {
                const bounds = getBlockBounds(checkX, y, z, world);
                if (
                  bounds &&
                  bounds.minX > pos.x &&
                  pos.y + height > bounds.minY + 0.001 &&
                  pos.y < bounds.maxY - 0.001 &&
                  pos.z + radius > bounds.minZ &&
                  pos.z - radius < bounds.maxZ
                ) {
                  clampedX = Math.min(clampedX, bounds.minX - radius - 0.0001);
                }
              }
            }
          }
          clampedX = Math.max(pos.x, clampedX);
        } else {
          const startCol = Math.floor(nextX - radius + 0.5);
          const endCol = Math.floor(pos.x - radius + 0.4999);
          for (let checkX = startCol; checkX <= endCol; checkX++) {
            for (let z = minCheckZ; z <= maxCheckZ; z++) {
              for (let y = minCheckY; y <= maxCheckY; y++) {
                const bounds = getBlockBounds(checkX, y, z, world);
                if (
                  bounds &&
                  bounds.maxX < pos.x &&
                  pos.y + height > bounds.minY + 0.001 &&
                  pos.y < bounds.maxY - 0.001 &&
                  pos.z + radius > bounds.minZ &&
                  pos.z - radius < bounds.maxZ
                ) {
                  clampedX = Math.max(clampedX, bounds.maxX + radius + 0.0001);
                }
              }
            }
          }
          clampedX = Math.min(pos.x, clampedX);
        }

        if (!checkBlockOverlap(clampedX, pos.y, pos.z, radius, height, world, 0, 0.001)) {
          pos.x = clampedX;
        }
        vel.x = 0;
      }
    }
  }

  // 3. Resolve Z movement with continuous face clamping
  const stepZ = vel.z * dt;
  if (stepZ !== 0) {
    const nextZ = pos.z + stepZ;
    if (!checkBlockOverlap(pos.x, pos.y, nextZ, radius, height, world, 0, 0.001)) {
      pos.z = nextZ;
    } else {
      const stepTop = isGrounded ? tryGroundedLowStep(pos.x, nextZ, pos.y, radius, height, world) : null;
      if (stepTop !== null) {
        pos.z = nextZ;
        pos.y = stepTop;
      } else {
        // Clamp precisely outside the block face across all swept Z columns
        let clampedZ = nextZ;
        const minCheckX = Math.floor(pos.x - radius + 0.5);
        const maxCheckX = Math.floor(pos.x + radius + 0.4999);
        const minCheckY = Math.floor(pos.y + 0.5);
        const maxCheckY = Math.floor(pos.y + height + 0.4999);

        if (stepZ > 0) {
          const startCol = Math.floor(pos.z + radius + 0.5);
          const endCol = Math.floor(nextZ + radius + 0.4999);
          for (let checkZ = startCol; checkZ <= endCol; checkZ++) {
            for (let x = minCheckX; x <= maxCheckX; x++) {
              for (let y = minCheckY; y <= maxCheckY; y++) {
                const bounds = getBlockBounds(x, y, checkZ, world);
                if (
                  bounds &&
                  bounds.minZ > pos.z &&
                  pos.y + height > bounds.minY + 0.001 &&
                  pos.y < bounds.maxY - 0.001 &&
                  pos.x + radius > bounds.minX &&
                  pos.x - radius < bounds.maxX
                ) {
                  clampedZ = Math.min(clampedZ, bounds.minZ - radius - 0.0001);
                }
              }
            }
          }
          clampedZ = Math.max(pos.z, clampedZ);
        } else {
          const startCol = Math.floor(nextZ - radius + 0.5);
          const endCol = Math.floor(pos.z - radius + 0.4999);
          for (let checkZ = startCol; checkZ <= endCol; checkZ++) {
            for (let x = minCheckX; x <= maxCheckX; x++) {
              for (let y = minCheckY; y <= maxCheckY; y++) {
                const bounds = getBlockBounds(x, y, checkZ, world);
                if (
                  bounds &&
                  bounds.maxZ < pos.z &&
                  pos.y + height > bounds.minY + 0.001 &&
                  pos.y < bounds.maxY - 0.001 &&
                  pos.x + radius > bounds.minX &&
                  pos.x - radius < bounds.maxX
                ) {
                  clampedZ = Math.max(clampedZ, bounds.maxZ + radius + 0.0001);
                }
              }
            }
          }
          clampedZ = Math.min(pos.z, clampedZ);
        }

        if (!checkBlockOverlap(pos.x, pos.y, clampedZ, radius, height, world, 0, 0.001)) {
          pos.z = clampedZ;
        }
        vel.z = 0;
      }
    }
  }

  // 4. Resolve Y movement
  const grounded = resolveVerticalMovement(
    pos,
    vel,
    dt,
    radius,
    height,
    world,
    isSneaking,
    isGrounded
  );

  // 5. Anti-clip depenetration (guarantees player never remains inside blocks)
  depenetratePlayer(pos, radius, height, world);

  return { isGrounded: grounded };
}
