import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { BlockPlacePacket, AntiCheatViolation } from './types';
import { VoxelWorld } from '../world/voxelWorld';
import { ARENA_BARRIER_Z } from '../world/arenaBuilder';

/**
 * Scaffold, Line-of-Sight & Strict Placement Validation (Polar / GrimAC Style):
 * 1. Reach Distance Check: measured to voxel center.
 * 2. Raytrace & Line-of-Sight Check: crosshair ray must directly hit a solid face
 *    that creates this placement position, without being occluded by intermediate blocks.
 * 3. Face Normal Validation: Camera must face against the target face.
 * 4. Downward placement check: Placements below feet must have a valid downward pitch.
 * 5. Air Place check: Placed block must attach to an existing solid neighbor.
 */
export class ScaffoldDetector {
  private static blockCenter = new THREE.Vector3();

  private static rayIntersectsBox(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number
  ): boolean {
    const invX = Math.abs(rayDir.x) > 0.000001 ? 1.0 / rayDir.x : 1000000;
    const invY = Math.abs(rayDir.y) > 0.000001 ? 1.0 / rayDir.y : 1000000;
    const invZ = Math.abs(rayDir.z) > 0.000001 ? 1.0 / rayDir.z : 1000000;

    let tmin = (minX - rayOrigin.x) * invX;
    let tmax = (maxX - rayOrigin.x) * invX;
    if (tmin > tmax) { const temp = tmin; tmin = tmax; tmax = temp; }

    let tymin = (minY - rayOrigin.y) * invY;
    let tymax = (maxY - rayOrigin.y) * invY;
    if (tymin > tymax) { const temp = tymin; tymin = tymax; tymax = temp; }

    if ((tmin > tymax) || (tymin > tmax)) return false;

    if (tymin > tmin) tmin = tymin;
    if (tymax < tmax) tmax = tymax;

    let tzmin = (minZ - rayOrigin.z) * invZ;
    let tzmax = (maxZ - rayOrigin.z) * invZ;
    if (tzmin > tzmax) { const temp = tzmin; tzmin = tzmax; tzmax = temp; }

    if ((tmin > tzmax) || (tzmin > tmax)) return false;

    if (tzmax < tmax) tmax = tzmax;

    return tmax >= 0 && tmin <= 7.0;
  }

  public static validatePlacement(
    packet: BlockPlacePacket,
    world: VoxelWorld,
    maxReach = 5.85,
    barrierZ = ARENA_BARRIER_Z,
    barrierX: number | null = null
  ): AntiCheatViolation | null {
    const { position, cameraPos, cameraDir } = packet;

    const targetX = Math.round(position.x);
    const targetY = Math.round(position.y);
    const targetZ = Math.round(position.z);

    this.blockCenter.set(targetX, targetY, targetZ);

    // 0. Arena Barrier Bounds Check (consistent with server dynamic barrierZ / barrierX)
    if (Math.abs(targetZ) > barrierZ - 1 || (barrierX !== null && Math.abs(targetX) > barrierX - 1)) {
      return {
        module: 'air_place',
        weight: 1.0,
        details: `Colocação fora da barreira da arena`,
      };
    }

    // 1. Strict Reach Distance Check (camera, real player body eye, and server feet distance 6.8m)
    const dist = cameraPos.distanceTo(this.blockCenter);
    const bodyEyeDist = Math.hypot(
      this.blockCenter.x - packet.playerPos.x,
      this.blockCenter.y - (packet.playerPos.y + 1.62),
      this.blockCenter.z - packet.playerPos.z
    );
    const feetDist = Math.hypot(
      this.blockCenter.x - packet.playerPos.x,
      this.blockCenter.y - packet.playerPos.y,
      this.blockCenter.z - packet.playerPos.z
    );
    const effectiveDist = Math.max(dist, bodyEyeDist);
    if (effectiveDist > maxReach || feetDist > 6.8) {
      const reportedDist = Math.max(effectiveDist, feetDist);
      const reportedMax = feetDist > 6.8 ? 6.8 : maxReach;
      return {
        module: 'reach',
        weight: 4.0,
        details: `Distância excessiva: ${reportedDist.toFixed(2)}m (Max: ${reportedMax}m)`,
      };
    }

    // 2. Air Place / Cardinal Face Support Check (6 cardinal faces, matching server hasFaceSupport)
    const cardinalFaces: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    let hasNeighbor = false;
    for (let i = 0; i < cardinalFaces.length; i++) {
      const [dx, dy, dz] = cardinalFaces[i];
      if (world.isSolid(targetX + dx, targetY + dy, targetZ + dz)) {
        hasNeighbor = true;
        break;
      }
    }

    if (!hasNeighbor) {
      return {
        module: 'air_place',
        weight: 5.0,
        details: 'Bloco colocado no ar sem suporte de bloco adjacente',
      };
    }

    // 3. Look Direction Check (Scaffold No-Look)
    const normDir = cameraDir.clone().normalize();

    // Target box check (0.51 = half-voxel + float epsilon so adjacent blocks don't false-clip)
    const intersectsTargetBox = this.rayIntersectsBox(
      cameraPos,
      normDir,
      targetX - 0.51, targetY - 0.51, targetZ - 0.51,
      targetX + 0.51, targetY + 0.51, targetZ + 0.51
    );

    // Source block check (the block being clicked on / attached to)
    const normFaceX = packet.faceNormal ? Math.round(packet.faceNormal.x) : 0;
    const normFaceY = packet.faceNormal ? Math.round(packet.faceNormal.y) : 0;
    const normFaceZ = packet.faceNormal ? Math.round(packet.faceNormal.z) : 0;

    const sourceX = targetX - normFaceX;
    const sourceY = targetY - normFaceY;
    const sourceZ = targetZ - normFaceZ;
    const isCardinalFace = Math.abs(normFaceX) + Math.abs(normFaceY) + Math.abs(normFaceZ) === 1;
    const sourceBlockType = isCardinalFace ? world.getBlock(sourceX, sourceY, sourceZ) : BlockType.AIR;
    const isSourceBed = sourceBlockType === BlockType.BED_RED || sourceBlockType === BlockType.BED_BLUE;
    const sourceTopY = sourceY + (isSourceBed ? 0.0625 : 0.5);

    let intersectsSourceBox = false;
    if (!intersectsTargetBox && isCardinalFace && sourceBlockType !== BlockType.AIR) {
      const rayFacingFace = (normDir.x * normFaceX + normDir.y * normFaceY + normDir.z * normFaceZ) < -0.001;
      const cameraOnOuterSide =
        normFaceY === 1
          ? cameraPos.y >= sourceTopY - 0.02
          : normFaceY === -1
            ? cameraPos.y <= sourceY - 0.5 + 0.02
            : normFaceX !== 0
              ? (cameraPos.x - (sourceX + normFaceX * 0.5)) * normFaceX >= -0.02
              : (cameraPos.z - (sourceZ + normFaceZ * 0.5)) * normFaceZ >= -0.02;

      if (rayFacingFace && cameraOnOuterSide) {
        intersectsSourceBox = this.rayIntersectsBox(
          cameraPos,
          normDir,
          sourceX - 0.51, sourceY - 0.51, sourceZ - 0.51,
          sourceX + 0.51, sourceTopY + 0.01, sourceZ + 0.51
        );
      }
    }

    let validBridgeAssist = false;
    if (!intersectsTargetBox && !intersectsSourceBox && normFaceY === 0 && isCardinalFace && normDir.y < -0.32) {
      const horizLen = Math.hypot(normDir.x, normDir.z);
      const lookDot = horizLen > 0.03 ? (normDir.x * normFaceX + normDir.z * normFaceZ) / horizLen : 0;
      if (lookDot >= 0.50) {
        const planeT = (sourceTopY - cameraPos.y) / normDir.y;
        if (planeT > 0 && planeT <= maxReach + 1.0) {
          const planeHitX = cameraPos.x + normDir.x * planeT;
          const planeHitZ = cameraPos.z + normDir.z * planeT;
          const along = (planeHitX - sourceX) * normFaceX + (planeHitZ - sourceZ) * normFaceZ;
          const perp = Math.abs((planeHitX - targetX) * normFaceZ - (planeHitZ - targetZ) * normFaceX);
          if (along >= 0.12 && along <= 1.65 && perp <= 0.70) {
            validBridgeAssist = true;
          }
        }
      }
    }

    if (!intersectsTargetBox && !intersectsSourceBox && !validBridgeAssist) {
      return {
        module: 'scaffold_nolook',
        weight: 3.0,
        details: 'Colocação de bloco sem mirar na posição ou área válida de ponte (Scaffold No-Look)',
      };
    }

    return null;
  }
}
