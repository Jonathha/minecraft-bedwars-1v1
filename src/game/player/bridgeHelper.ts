import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { VoxelWorld } from '../world/voxelWorld';

export interface BridgePlaceTarget {
  placePos: THREE.Vector3;
  sourceBlockPos: THREE.Vector3;
  faceNormal: THREE.Vector3;
  hitPoint: THREE.Vector3;
}

const tempTargetPoint = new THREE.Vector3();
const tempBox = new THREE.Box3();

/**
 * Standard Minecraft-faithful block placement:
 * 1. If ray directly hits a solid block face:
 *    - Places directly against the hit face (hit.blockPos + hit.normal).
 *    - If placing on the top face would collide with the player's own body (looking down at feet while standing on it),
 *      it places against the outer edge face in the aimed direction.
 * 2. If ray misses the exact voxel mesh (aiming at the block edge silhouette into the air):
 *    - Finds the adjacent empty space next to the block under feet in the aimed direction.
 */
export function findBridgePlacement(
  raycaster: THREE.Raycaster,
  world: VoxelWorld,
  maxDistance = 5.2,
  playerPos?: THREE.Vector3,
  isSneaking = false
): BridgePlaceTarget | null {
  const hit = world.raycast(raycaster, maxDistance);

  if (hit) {
    if (playerPos) {
      if (hit.normal.y === 1) {
        const topTargetPos = new THREE.Vector3(hit.blockPos.x, hit.blockPos.y + 1, hit.blockPos.z);
        if (!world.isSolid(topTargetPos.x, topTargetPos.y, topTargetPos.z)) {
          let collidesWithPlayer = false;
          if (playerPos) {
            const bMinX = topTargetPos.x - 0.49;
            const bMaxX = topTargetPos.x + 0.49;
            const bMinZ = topTargetPos.z - 0.49;
            const bMaxZ = topTargetPos.z + 0.49;
            const bMinY = topTargetPos.y - 0.49;
            const bMaxY = topTargetPos.y + 0.49;

            const pMinX = playerPos.x - 0.28;
            const pMaxX = playerPos.x + 0.28;
            const pMinZ = playerPos.z - 0.28;
            const pMaxZ = playerPos.z + 0.28;
            const pMinY = playerPos.y + 0.12;
            const pMaxY = playerPos.y + 1.8;

            collidesWithPlayer = (pMinX < bMaxX && pMaxX > bMinX) &&
                               (pMinZ < bMaxZ && pMaxZ > bMinZ) &&
                               (pMinY < bMaxY && pMaxY > bMinY);
          }

          if (!collidesWithPlayer) {
            return {
              placePos: topTargetPos,
              sourceBlockPos: hit.blockPos.clone(),
              faceNormal: new THREE.Vector3(0, 1, 0),
              hitPoint: hit.point.clone(),
            };
          }

          const feetBlockY = Math.round(playerPos.y - 0.5);
          const isFootLevel = hit.blockPos.y === feetBlockY || hit.blockPos.y === feetBlockY - 1;
          const camDir = raycaster.ray.direction;
          const horizLen = Math.hypot(camDir.x, camDir.z);

          if (camDir.y < -0.34 && isFootLevel && horizLen > 0.03) {
            const relX = hit.point.x - hit.blockPos.x;
            const relZ = hit.point.z - hit.blockPos.z;
            const cardinalDirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
            const candidates: Array<{ nx: number; nz: number; score: number }> = [];

            for (const [nx, nz] of cardinalDirs) {
              const lookDot = (camDir.x * nx + camDir.z * nz) / horizLen;
              if (lookDot < 0.55) continue;

              const hitAlong = relX * nx + relZ * nz;
              if (hitAlong < 0.15) continue;

              candidates.push({ nx, nz, score: lookDot * 2.0 + hitAlong });
            }

            candidates.sort((a, b) => b.score - a.score);

            for (const cand of candidates) {
              const sidePos = new THREE.Vector3(hit.blockPos.x + cand.nx, hit.blockPos.y, hit.blockPos.z + cand.nz);
              if (!world.isSolid(sidePos.x, sidePos.y, sidePos.z)) {
                return {
                  placePos: sidePos,
                  sourceBlockPos: hit.blockPos.clone(),
                  faceNormal: new THREE.Vector3(cand.nx, 0, cand.nz),
                  hitPoint: hit.point.clone(),
                };
              }
            }
          }

          return null;
        }
      }
    }

    if (!world.isSolid(hit.placePos.x, hit.placePos.y, hit.placePos.z)) {
      return {
        placePos: hit.placePos.clone(),
        sourceBlockPos: hit.blockPos.clone(),
        faceNormal: hit.normal.clone(),
        hitPoint: hit.point.clone(),
      };
    }
  }

  // 2. Air bridge assist: when looking down towards empty air near the edge of solid ground
  if (playerPos) {
    const ray = raycaster.ray;
    const feetBlockY = Math.round(playerPos.y - 0.5);
    const px = playerPos.x;
    const pz = playerPos.z;
    const baseFeetX = Math.floor(px + 0.5);
    const baseFeetZ = Math.floor(pz + 0.5);

    // Find the solid block currently under / nearest to player's feet
    let supportBlock: THREE.Vector3 | null = null;
    let bestDistSq = 999;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bx = baseFeetX + dx;
        const bz = baseFeetZ + dz;
        if (world.isSolid(bx, feetBlockY, bz)) {
          const distSq = (px - bx) ** 2 + (pz - bz) ** 2;
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            supportBlock = new THREE.Vector3(bx, feetBlockY, bz);
          }
        }
      }
    }

    if (supportBlock && ray.direction.y < -0.35) {
      const dirX = ray.direction.x;
      const dirZ = ray.direction.z;
      const horizLen = Math.hypot(dirX, dirZ);
      if (horizLen <= 0.03) {
        return null;
      }

      const supportType = world.getBlock(supportBlock.x, supportBlock.y, supportBlock.z);
      const supportTopY = supportBlock.y + (supportType === BlockType.BED_RED || supportType === BlockType.BED_BLUE ? 0.0625 : 0.5);
      const planeT = (supportTopY - ray.origin.y) / ray.direction.y;
      if (planeT <= 0 || planeT > maxDistance) {
        return null;
      }
      const planeHitX = ray.origin.x + ray.direction.x * planeT;
      const planeHitZ = ray.origin.z + ray.direction.z * planeT;

      const cardinalDirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const candidates: Array<{ dx: number; dz: number; score: number }> = [];

      for (const [dx, dz] of cardinalDirs) {
        const lookDot = (dirX * dx + dirZ * dz) / horizLen;
        if (lookDot < 0.55) continue;

        const aimedPastEdge = (planeHitX - supportBlock.x) * dx + (planeHitZ - supportBlock.z) * dz;
        candidates.push({ dx, dz, score: lookDot * 2.0 + aimedPastEdge });
      }

      candidates.sort((a, b) => b.score - a.score);

      for (const cand of candidates) {
        const placeX = supportBlock.x + cand.dx;
        const placeY = supportBlock.y;
        const placeZ = supportBlock.z + cand.dz;

        const aimedAtCell = Math.abs(planeHitX - placeX) <= 0.65 && Math.abs(planeHitZ - placeZ) <= 0.65;
        const aimedPastEdge = (planeHitX - supportBlock.x) * cand.dx + (planeHitZ - supportBlock.z) * cand.dz > 0.25;
        if (!aimedAtCell || !aimedPastEdge) continue;

        if (!world.isSolid(placeX, placeY, placeZ)) {
          const hitPoint = new THREE.Vector3(
            placeX + (cand.dx !== 0 ? -cand.dx * 0.5 : 0),
            placeY + 0.5,
            placeZ + (cand.dz !== 0 ? -cand.dz * 0.5 : 0)
          );
          return {
            placePos: new THREE.Vector3(placeX, placeY, placeZ),
            sourceBlockPos: supportBlock.clone(),
            faceNormal: new THREE.Vector3(cand.dx, 0, cand.dz),
            hitPoint,
          };
        }
      }
    }
  }

  return null;
}

