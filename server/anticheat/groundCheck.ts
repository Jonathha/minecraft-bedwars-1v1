import { isSolidBlockOnServer } from './placementDetector';

export function checkServerFootprint(
  x: number,
  y: number,
  z: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  isSneaking = false
): boolean {
  const r = isSneaking ? 0.75 : 0.58;
  const feetBlockY = Math.floor(y);

  for (let dy = 1; dy >= -1; dy--) {
    const by = feetBlockY + dy;
    const topY = by + 0.5;

    if (y >= by - 0.35 && y <= by + 1.25) {
      const minX = Math.floor(x - r + 0.5);
      const maxX = Math.floor(x + r + 0.4999);
      const minZ = Math.floor(z - r + 0.5);
      const maxZ = Math.floor(z + r + 0.4999);

      for (let bx = minX; bx <= maxX; bx++) {
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (isSolidBlockOnServer(bx, by, bz, roomBlocks)) {
            return true;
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
  radius = 0.28
): number | null {
  const minX = Math.floor(x - radius + 0.5);
  const maxX = Math.floor(x + radius + 0.4999);
  const minZ = Math.floor(z - radius + 0.5);
  const maxZ = Math.floor(z + radius + 0.4999);
  const maxBy = Math.floor(y + 0.2);
  const minBy = Math.floor(y - 2.5);

  let highestTopY: number | null = null;
  for (let by = maxBy; by >= minBy; by--) {
    const topY = by + 0.5;
    if (topY > y + 0.08) continue;
    for (let bx = minX; bx <= maxX; bx++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (isSolidBlockOnServer(bx, by, bz, roomBlocks)) {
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
          const topSurfaceY = by + 0.5;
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
