import {
  MapId,
  getMapSpec,
  hasBedsOnMap,
  isSolidBaseBlockOnMap,
} from '../../src/shared/arenaMaps';

// Barreira padrão do mapa clássico (mantida para compatibilidade; prefira getArenaBarriers(mapId)).
export const ARENA_BARRIER_Z = 33;

const roomBlocksMapRegistry = new WeakMap<object, MapId>();
const roomBedStateRegistry = new WeakMap<object, { redBed: boolean; blueBed: boolean }>();

export function registerRoomBlocksMapId(blocks: object | undefined, mapId?: MapId): void {
  if (blocks && mapId) {
    roomBlocksMapRegistry.set(blocks, mapId);
  }
}

export function getRoomBlocksMapId(blocks?: object, explicitMapId?: MapId): MapId {
  if (explicitMapId) return explicitMapId;
  if (blocks) {
    const found = roomBlocksMapRegistry.get(blocks);
    if (found) return found;
  }
  return 'classic';
}

export function registerRoomBedState(
  blocks: object | undefined,
  redBed: boolean,
  blueBed: boolean
): void {
  if (blocks) {
    roomBedStateRegistry.set(blocks, { redBed, blueBed });
  }
}

export function getRoomBedState(blocks?: object): { redBed: boolean; blueBed: boolean } {
  if (blocks) {
    const found = roomBedStateRegistry.get(blocks);
    if (found) return found;
  }
  return { redBed: true, blueBed: true };
}

export function isStaticBaseBlockOnServer(
  rx: number,
  ry: number,
  rz: number,
  mapId: MapId,
  bedState?: { redBed: boolean; blueBed: boolean }
): boolean {
  if (!isSolidBaseBlockOnMap(mapId, rx, ry, rz)) {
    return false;
  }
  if (bedState && hasBedsOnMap(mapId)) {
    const spec = getMapSpec(mapId);
    if (!bedState.redBed && spec.redBedCells.some(c => c.x === rx && c.y === ry && c.z === rz)) {
      return false;
    }
    if (!bedState.blueBed && spec.blueBedCells.some(c => c.x === rx && c.y === ry && c.z === rz)) {
      return false;
    }
  }
  return true;
}

export function isActiveBedCell(
  bx: number,
  by: number,
  bz: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  explicitMapId?: MapId
): boolean {
  const mapId = getRoomBlocksMapId(roomBlocks, explicitMapId);
  if (!hasBedsOnMap(mapId)) return false;
  const spec = getMapSpec(mapId);
  const bedState = getRoomBedState(roomBlocks);
  if (bedState.redBed && spec.redBedCells.some(c => c.x === bx && c.y === by && c.z === bz)) {
    return true;
  }
  if (bedState.blueBed && spec.blueBedCells.some(c => c.x === bx && c.y === by && c.z === bz)) {
    return true;
  }
  return false;
}

export function getArenaBarriers(mapId?: MapId): { barrierZ: number; barrierX: number | null } {
  const spec = getMapSpec(mapId);
  return { barrierZ: spec.barrierZ, barrierX: spec.barrierX };
}

export function isSolidBlockOnServer(
  x: number,
  y: number,
  z: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  mapId?: MapId
): boolean {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rz = Math.round(z);
  const resolvedMapId = getRoomBlocksMapId(roomBlocks, mapId);

  if (isStaticBaseBlockOnServer(rx, ry, rz, resolvedMapId, getRoomBedState(roomBlocks))) {
    return true;
  }

  // Check match placed blocks (authoritative server blocks)
  if (roomBlocks && roomBlocks.length > 0) {
    for (let i = 0; i < roomBlocks.length; i++) {
      const b = roomBlocks[i];
      if (
        (Math.round(b.x) === rx && Math.round(b.y) === ry && Math.round(b.z) === rz) ||
        (Math.abs(b.x - x) < 0.45 && Math.abs(b.y - y) < 0.45 && Math.abs(b.z - z) < 0.45)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Authoritative Server Line-Of-Sight raycast across world and placed voxels.
 * Returns true if any solid voxel obstructs the line between start and target.
 */
export function isServerRayBlockedByVoxels(
  start: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  mapId?: MapId
): boolean {
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const dz = target.z - start.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.35) return false;

  const resolvedMapId = getRoomBlocksMapId(roomBlocks, mapId);
  const stepSize = 0.16;
  const maxT = dist - 0.15;

  // Check intermediate points along the ray, skipping the immediate vicinity of endpoints
  for (let t = 0.22; t < maxT; t += stepSize) {
    const px = start.x + (dx / dist) * t;
    const py = start.y + (dy / dist) * t;
    const pz = start.z + (dz / dist) * t;

    if (isSolidBlockOnServer(px, py, pz, roomBlocks, resolvedMapId)) {
      return true;
    }
  }

  return false;
}

