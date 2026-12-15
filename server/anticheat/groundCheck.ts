import { isSolidBlockOnServer } from './placementDetector';
import { getRoomBlocksMapId, isActiveBedCell } from './serverWorldBlocks';
import { getBlockTopYOnMap, MapId } from '../../src/shared/arenaMaps';

export const PLAYER_HITBOX_RADIUS = 0.28;

export function getServerBlockTopY(
  bx: number,
  by: number,
  bz: number,
  roomBlocksOrMapId?: Array<{ x: number; y: number; z: number }> | MapId
): number {
  if (typeof roomBlocksOrMapId === 'string') {
    return getBlockTopYOnMap(roomBlocksOrMapId, bx, by, bz);
  }
  const mapId = getRoomBlocksMapId(roomBlocksOrMapId);
  return isActiveBedCell(bx, by, bz, roomBlocksOrMapId, mapId) ? by + 0.0625 : by + 0.5;
}

export function checkServerFootprint(
  x: number,
  y: number,
  z: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  _isSneaking = false
): boolean {
  const r = PLAYER_HITBOX_RADIUS;
  const feetBlockY = Math.floor(y);

  for (let dy = 1; dy >= -1; dy--) {
    const by = feetBlockY + dy;
    const minX = Math.floor(x - r + 0.5);
    const maxX = Math.floor(x + r + 0.4999);
    const minZ = Math.floor(z - r + 0.5);
    const maxZ = Math.floor(z + r + 0.4999);

    for (let bx = minX; bx <= maxX; bx++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (isSolidBlockOnServer(bx, by, bz, roomBlocks) && !isSolidBlockOnServer(bx, by + 1, bz, roomBlocks)) {
          const topY = getServerBlockTopY(bx, by, bz, roomBlocks);
          if (y >= topY - 0.015 && y <= topY + 0.12) {
            if (
              x + r > bx - 0.5 &&
              x - r < bx + 0.5 &&
              z + r > bz - 0.5 &&
              z - r < bz + 0.5
            ) {
              return true;
            }
          }
        }
      }
    }
  }

  return false;
}

export function findServerSupportTopY(
  x: number,
  y: number,
  z: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  radius = PLAYER_HITBOX_RADIUS
): number | null {
  const minX = Math.floor(x - radius + 0.5);
  const maxX = Math.floor(x + radius + 0.4999);
  const minZ = Math.floor(z - radius + 0.5);
  const maxZ = Math.floor(z + radius + 0.4999);
  const maxBy = Math.floor(y + 0.5);
  const minBy = Math.floor(y - 2.5);

  let highestTopY: number | null = null;
  for (let by = maxBy; by >= minBy; by--) {
    for (let bx = minX; bx <= maxX; bx++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (
          x + radius > bx - 0.5 &&
          x - radius < bx + 0.5 &&
          z + radius > bz - 0.5 &&
          z - radius < bz + 0.5 &&
          isSolidBlockOnServer(bx, by, bz, roomBlocks) &&
          !isSolidBlockOnServer(bx, by + 1, bz, roomBlocks)
        ) {
          const topY = getServerBlockTopY(bx, by, bz, roomBlocks);
          if (topY > y + 0.08) continue;
          if (highestTopY === null || topY > highestTopY) {
            highestTopY = topY;
          }
        }
      }
    }
  }
  return highestTopY;
}

export interface BlockSupportReport {
  isSupported: boolean;
  nearestBlock: { x: number; y: number; z: number; distY: number; distXZ: number } | null;
  description: string;
}

export function getDetailedBlockSupport(
  x: number,
  y: number,
  z: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  isSneaking = false
): BlockSupportReport {
  const isSupported = checkServerFootprint(x, y, z, roomBlocks, isSneaking);
  if (isSupported) {
    const feetBlockY = Math.round(y - 0.5);
    return {
      isSupported: true,
      nearestBlock: { x: Math.floor(x + 0.5), y: feetBlockY, z: Math.floor(z + 0.5), distY: 0, distXZ: 0 },
      description: `Apoiado sobre bloco sólido em Y=${feetBlockY}`,
    };
  }

  // Find nearest solid block below or around player within radius (pos.y already represents feet Y)
  let nearest: { x: number; y: number; z: number; distY: number; distXZ: number } | null = null;
  let minTotalDist = Infinity;

  const playerFeetY = y;
  const feetBlockY = Math.floor(playerFeetY);

  for (let dy = 0; dy >= -5; dy--) {
    const by = feetBlockY + dy;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const bx = Math.floor(x + 0.5) + dx;
        const bz = Math.floor(z + 0.5) + dz;
        if (isSolidBlockOnServer(bx, by, bz, roomBlocks)) {
          const topSurfaceY = getServerBlockTopY(bx, by, bz, roomBlocks);
          const distY = playerFeetY - topSurfaceY;
          const distXZ = Math.hypot(x - bx, z - bz);
          const totalDist = Math.hypot(distXZ, Math.max(0, distY));
          if (totalDist < minTotalDist) {
            minTotalDist = totalDist;
            nearest = { x: bx, y: by, z: bz, distY: Math.max(0, distY), distXZ };
          }
        }
      }
    }
  }

  if (nearest) {
    return {
      isSupported: false,
      nearestBlock: nearest,
      description: `Sem apoio direto (No Ar). Bloco mais próximo em (${nearest.x}, ${nearest.y}, ${nearest.z}) a ${nearest.distY.toFixed(2)}m abaixo (${nearest.distXZ.toFixed(2)}m horiz)`,
    };
  }

  return {
    isSupported: false,
    nearestBlock: null,
    description: `No ar livre / Void (Nenhum bloco sólido encontrado em raio de 5m)`,
  };
}
