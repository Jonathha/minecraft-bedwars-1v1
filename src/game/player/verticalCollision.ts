import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { checkBlockOverlap, getBlockBounds } from './voxelCollision';

export function resolveVerticalMovement(
  pos: THREE.Vector3,
  vel: THREE.Vector3,
  dt: number,
  radius: number,
  height: number,
  world: VoxelWorld,
  isSneaking: boolean,
  isGrounded: boolean
): boolean {
  const nextY = pos.y + vel.y * dt;

  if (vel.y <= 0) {
    const effectiveR = radius;
    const minX = Math.floor(pos.x - effectiveR + 0.5);
    const maxX = Math.floor(pos.x + effectiveR + 0.4999);
    const minZ = Math.floor(pos.z - effectiveR + 0.5);
    const maxZ = Math.floor(pos.z + effectiveR + 0.4999);
    const checkMinY = Math.floor(nextY - 0.5);
    const checkMaxY = Math.floor(pos.y + 0.5);

    let highestTop = -999;
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let y = checkMinY; y <= checkMaxY; y++) {
          if (world.isSolid(x, y + 1, z)) continue;
          const bounds = getBlockBounds(x, y, z, world);
          if (
            bounds &&
            pos.x + effectiveR > bounds.minX &&
            pos.x - effectiveR < bounds.maxX &&
            pos.z + effectiveR > bounds.minZ &&
            pos.z - effectiveR < bounds.maxZ
          ) {
            const top = bounds.maxY;
            // Only land onto an exposed surface when descending from at or above top
            const isLanding = pos.y >= top - 0.01 && nextY <= top + 0.001;
            // Step-up support only when grounded and target height has full body clearance
            const isStepUp =
              isGrounded &&
              pos.y >= top - 0.6 &&
              pos.y <= top + 0.05 &&
              !checkBlockOverlap(pos.x, top, pos.z, radius, height, world, 0, 0.001);

            if (isLanding || isStepUp) {
              highestTop = Math.max(highestTop, top);
            }
          }
        }
      }
    }

    if (highestTop > -900) {
      pos.y = highestTop;
      vel.y = 0;
      return true;
    }

    // No ground under player — free fall
    pos.y = nextY;
    return false;
  } else {
    // vel.y > 0 (jumping upwards into air or ceiling)
    if (!checkBlockOverlap(pos.x, nextY, pos.z, radius, height, world, 0, 0.001)) {
      pos.y = nextY;
    } else {
      // Hit ceiling: clamp right below ceiling block
      const minCheckX = Math.floor(pos.x - radius + 0.5);
      const maxCheckX = Math.floor(pos.x + radius + 0.4999);
      const minCheckZ = Math.floor(pos.z - radius + 0.5);
      const maxCheckZ = Math.floor(pos.z + radius + 0.4999);
      const checkMinY = Math.floor(pos.y + height + 0.45);
      const checkMaxY = Math.floor(nextY + height + 0.4999);

      let lowestCeiling = 999;
      for (let x = minCheckX; x <= maxCheckX; x++) {
        for (let z = minCheckZ; z <= maxCheckZ; z++) {
          for (let y = checkMinY; y <= checkMaxY; y++) {
            const bounds = getBlockBounds(x, y, z, world);
            if (
              bounds &&
              bounds.minY >= pos.y + height - 0.05 &&
              pos.x + radius > bounds.minX &&
              pos.x - radius < bounds.maxX &&
              pos.z + radius > bounds.minZ &&
              pos.z - radius < bounds.maxZ
            ) {
              lowestCeiling = Math.min(lowestCeiling, bounds.minY);
            }
          }
        }
      }

      if (lowestCeiling < 900) {
        pos.y = Math.max(pos.y, lowestCeiling - height - 0.0001);
      }
      vel.y = 0;
    }
    return false;
  }
}
