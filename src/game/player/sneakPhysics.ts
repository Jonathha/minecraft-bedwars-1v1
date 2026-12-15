import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { VoxelWorld } from '../world/voxelWorld';

export type EdgeConstraintMode = 'none' | 'sneak' | 'mobile_smart';

function getBlockSurfaceTopY(x: number, y: number, z: number, world: VoxelWorld): number | null {
  const type = world.getBlock(x, y, z);
  if (type === BlockType.AIR) return null;
  const isBed = type === BlockType.BED_RED || type === BlockType.BED_BLUE;
  return isBed ? y + 0.0625 : y + 0.5;
}

function hasCurrentSurfaceEdgeSupport(
  px: number,
  py: number,
  pz: number,
  margin: number,
  world: VoxelWorld
): boolean {
  const minY = Math.floor(py - 0.6);
  const maxY = Math.floor(py + 0.1);
  const minX = Math.floor(px - 0.5 - margin);
  const maxX = Math.floor(px + 0.5 + margin);
  const minZ = Math.floor(pz - 0.5 - margin);
  const maxZ = Math.floor(pz + 0.5 + margin);

  for (let y = maxY; y >= minY; y--) {
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const topY = getBlockSurfaceTopY(x, y, z, world);
        if (topY === null) continue;
        if (Math.abs(py - topY) <= 0.16) {
          if (
            px >= x - 0.5 - margin &&
            px <= x + 0.5 + margin &&
            pz >= z - 0.5 - margin &&
            pz <= z + 0.5 + margin
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function findSafeLandingTopY(
  px: number,
  py: number,
  pz: number,
  maxDrop: number,
  world: VoxelWorld
): number | null {
  const bx = Math.round(px);
  const bz = Math.round(pz);
  const maxY = Math.floor(py + 0.1);
  const minY = Math.floor(py - maxDrop - 0.6);

  for (let y = maxY; y >= minY; y--) {
    const topY = getBlockSurfaceTopY(bx, y, bz, world);
    if (topY === null) continue;
    const drop = py - topY;
    if (drop >= -0.15 && drop <= maxDrop) {
      return topY;
    }
  }
  return null;
}

function hasLandingClearance(px: number, landingTopY: number, pz: number, world: VoxelWorld): boolean {
  const r = 0.25;
  const h = 1.65;
  const minX = Math.floor(px - r + 0.5);
  const maxX = Math.floor(px + r + 0.4999);
  const minZ = Math.floor(pz - r + 0.5);
  const maxZ = Math.floor(pz + r + 0.4999);
  const minY = Math.floor(landingTopY + 0.55);
  const maxY = Math.floor(landingTopY + h + 0.45);

  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let y = minY; y <= maxY; y++) {
        const topY = getBlockSurfaceTopY(x, y, z, world);
        if (topY === null) continue;
        const bMinX = x - 0.5;
        const bMaxX = x + 0.5;
        const bMinY = y - 0.5;
        const bMaxY = topY;
        const bMinZ = z - 0.5;
        const bMaxZ = z + 0.5;
        if (
          px + r > bMinX + 0.02 &&
          px - r < bMaxX - 0.02 &&
          landingTopY + h > bMinY + 0.02 &&
          landingTopY + 0.05 < bMaxY - 0.02 &&
          pz + r > bMinZ + 0.02 &&
          pz - r < bMaxZ - 0.02
        ) {
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Evaluates whether the destination ahead for mobile edge safety is safe to step onto
 * (solid landing within 3 blocks drop with clearance and safe continuation for multi-block drops)
 * or unsafe (void / lethal drop > 3 blocks / narrow overshoot hazard), holding the player on the rim if unsafe.
 */
export function hasSafeMobileEdgeGround(
  px: number,
  py: number,
  pz: number,
  dirX: number,
  dirZ: number,
  world: VoxelWorld
): boolean {
  const margin = 0.22;
  if (hasCurrentSurfaceEdgeSupport(px, py, pz, margin, world)) {
    return true;
  }

  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6) return false;
  const nx = dirX / len;
  const nz = dirZ / len;

  // Probe the column immediately past the edge in the player's movement direction
  const probeX = px + nx * 0.22;
  const probeZ = pz + nz * 0.22;
  const maxSafeDrop = 3.15;
  const landingTopY = findSafeLandingTopY(probeX, py, probeZ, maxSafeDrop, world);
  if (landingTopY === null) return false;

  if (!hasLandingClearance(probeX, landingTopY, probeZ, world)) {
    return false;
  }

  const drop = py - landingTopY;
  // 1-block step down (stairs, 1-block defense, stepped bridge) is immediately safe
  if (drop <= 1.25) {
    return true;
  }

  // For 2-3 block drops, verify horizontal momentum won't carry the player straight off an isolated 1-block lip into void
  const aheadX = probeX + nx * 0.65;
  const aheadZ = probeZ + nz * 0.65;
  const aheadTopY = findSafeLandingTopY(aheadX, py, aheadZ, maxSafeDrop + 0.3, world);
  if (aheadTopY === null) return false;
  if (aheadTopY > landingTopY + 1.1) return false;

  return hasLandingClearance(aheadX, aheadTopY, aheadZ, world);
}

/**
 * Exact Minecraft Java sneak mechanics:
 * Player bounding box radius is 0.3.
 * When on ground and sneaking, movement is evaluated on each axis.
 * If moving in a direction would make all contact points under the bounding box fall off solid ground,
 * that movement axis is blocked, keeping the player securely at the edge.
 */
export function hasGroundUnderBoundingBox(
  px: number,
  py: number,
  pz: number,
  radius: number,
  world: VoxelWorld
): boolean {
  const checkY = Math.floor(py - 0.1);
  const minX = Math.floor(px - radius + 0.5);
  const maxX = Math.floor(px + radius + 0.4999);
  const minZ = Math.floor(pz - radius + 0.5);
  const maxZ = Math.floor(pz + radius + 0.4999);

  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      if (world.isSolid(x, checkY, z)) {
        if (
          px + radius > x - 0.5 &&
          px - radius < x + 0.5 &&
          pz + radius > z - 0.5 &&
          pz - radius < z + 0.5
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

export function hasCenterGroundSupport(
  px: number,
  py: number,
  pz: number,
  world: VoxelWorld
): boolean {
  const bx = Math.round(px);
  const bz = Math.round(pz);
  const checkY = Math.floor(py - 0.1);
  for (let dy = 0; dy >= -1; dy--) {
    if (world.isSolid(bx, checkY + dy, bz)) {
      return true;
    }
  }
  return false;
}

export function hasGroundUnderSneak(
  px: number,
  py: number,
  pz: number,
  world: VoxelWorld
): boolean {
  const checkY = Math.floor(py - 0.1);
  const margin = 0.22; // Minecraft Java faithful ledge overhang

  for (let dy = 0; dy >= -1; dy--) {
    const y = checkY + dy;
    const minX = Math.floor(px - 0.5 - margin);
    const maxX = Math.floor(px + 0.5 + margin);
    const minZ = Math.floor(pz - 0.5 - margin);
    const maxZ = Math.floor(pz + 0.5 + margin);

    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        if (world.isSolid(x, y, z)) {
          if (
            px >= x - 0.5 - margin &&
            px <= x + 0.5 + margin &&
            pz >= z - 0.5 - margin &&
            pz <= z + 0.5 + margin
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

export function applySneakEdgeConstraint(
  currentPos: THREE.Vector3,
  velocity: THREE.Vector3,
  dt: number,
  world: VoxelWorld,
  isSneaking: boolean,
  isGrounded: boolean,
  edgeMode?: EdgeConstraintMode
): { allowedVx: number; allowedVz: number } {
  const mode: EdgeConstraintMode = edgeMode ?? (isSneaking ? 'sneak' : 'none');
  if (mode === 'none' || !isGrounded) {
    return { allowedVx: velocity.x, allowedVz: velocity.z };
  }

  const checkSafe = (tx: number, tz: number, dirX: number, dirZ: number): boolean => {
    if (mode === 'mobile_smart') {
      return hasSafeMobileEdgeGround(tx, currentPos.y, tz, dirX, dirZ, world);
    }
    return hasGroundUnderSneak(tx, currentPos.y, tz, world);
  };

  let allowedVx = velocity.x;
  let allowedVz = velocity.z;

  // 1. Testa movimento em X: se o passo ultrapassa o bloco para o vazio, reduz até a borda segura
  const stepX = velocity.x * dt;
  if (stepX !== 0) {
    const testX = currentPos.x + stepX;
    const dirX = Math.sign(stepX);
    if (!checkSafe(testX, currentPos.z, dirX, 0)) {
      let safeFactor = 0;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) * 0.5;
        if (checkSafe(currentPos.x + stepX * mid, currentPos.z, dirX, 0)) {
          safeFactor = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      allowedVx = dt > 0 ? (stepX * safeFactor) / dt : 0;
    }
  }

  // 2. Testa movimento em Z: se o passo ultrapassa o bloco para o vazio, reduz até a borda segura
  const stepZ = velocity.z * dt;
  if (stepZ !== 0) {
    const nextX = currentPos.x + allowedVx * dt;
    const testZ = currentPos.z + stepZ;
    const dirZ = Math.sign(stepZ);
    if (!checkSafe(nextX, testZ, 0, dirZ)) {
      let safeFactor = 0;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) * 0.5;
        if (checkSafe(nextX, currentPos.z + stepZ * mid, 0, dirZ)) {
          safeFactor = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      allowedVz = dt > 0 ? (stepZ * safeFactor) / dt : 0;
    }
  }

  // 3. Testa movimento diagonal
  if (allowedVx !== 0 && allowedVz !== 0) {
    const diagX = currentPos.x + allowedVx * dt;
    const diagZ = currentPos.z + allowedVz * dt;
    if (!checkSafe(diagX, diagZ, allowedVx, allowedVz)) {
      if (checkSafe(diagX, currentPos.z, Math.sign(allowedVx), 0)) {
        allowedVz = 0;
      } else if (checkSafe(currentPos.x, diagZ, 0, Math.sign(allowedVz))) {
        allowedVx = 0;
      } else {
        allowedVx = 0;
        allowedVz = 0;
      }
    }
  }

  return { allowedVx, allowedVz };
}
