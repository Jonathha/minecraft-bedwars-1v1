import { BlockType, MapId, QueueMode, Team } from '../types/game';
export type { MapId, QueueMode };

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MapSpec {
  id: MapId;
  name: string;
  barrierZ: number;
  barrierX: number | null;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  redSpawn: Vec3;
  blueSpawn: Vec3;
  redBedCells: [Vec3, Vec3];
  blueBedCells: [Vec3, Vec3];
  redGenPos: Vec3;
  blueGenPos: Vec3;
  diamondGens: Vec3[];
  emeraldGens: Vec3[];
  redShopPos: Vec3;
  blueShopPos: Vec3;
  redUpgradePos: Vec3;
  blueUpgradePos: Vec3;
}

const CLASSIC_SPEC: MapSpec = {
  id: 'classic',
  name: 'Ilhas Clássicas',
  barrierZ: 33,
  barrierX: null,
  minX: -16,
  maxX: 16,
  minZ: -32,
  maxZ: 32,
  redSpawn: { x: 0, y: 10.5, z: 21 },
  blueSpawn: { x: 0, y: 10.5, z: -21 },
  redBedCells: [
    { x: 0, y: 11, z: 25 },
    { x: 0, y: 11, z: 26 },
  ],
  blueBedCells: [
    { x: 0, y: 11, z: -25 },
    { x: 0, y: 11, z: -26 },
  ],
  redGenPos: { x: 0, y: 11, z: 20 },
  blueGenPos: { x: 0, y: 11, z: -20 },
  diamondGens: [
    { x: -6, y: 12, z: 25 },
    { x: -6, y: 12, z: -25 },
  ],
  emeraldGens: [
    { x: 6, y: 12, z: 25 },
    { x: 6, y: 12, z: -25 },
  ],
  redShopPos: { x: -4, y: 12, z: 22 },
  blueShopPos: { x: -4, y: 12, z: -22 },
  redUpgradePos: { x: 4, y: 12, z: 22 },
  blueUpgradePos: { x: 4, y: 12, z: -22 },
};

const FLAT_STONE_SPEC: MapSpec = {
  id: 'flat_stone',
  name: 'Arena Plana de Pedregulho',
  barrierZ: 34,
  barrierX: 24,
  minX: -22,
  maxX: 22,
  minZ: -32,
  maxZ: 32,
  redSpawn: { x: 0, y: 10.5, z: 25 },
  blueSpawn: { x: 0, y: 10.5, z: -25 },
  redBedCells: [
    { x: 0, y: 11, z: 29 },
    { x: 0, y: 11, z: 30 },
  ],
  blueBedCells: [
    { x: 0, y: 11, z: -29 },
    { x: 0, y: 11, z: -30 },
  ],
  redGenPos: { x: 0, y: 11, z: 23 },
  blueGenPos: { x: 0, y: 11, z: -23 },
  diamondGens: [
    { x: -14, y: 12, z: 0 },
    { x: 14, y: 12, z: 0 },
  ],
  emeraldGens: [
    { x: -4, y: 12, z: 0 },
    { x: 4, y: 12, z: 0 },
  ],
  redShopPos: { x: -5, y: 12, z: 27 },
  blueShopPos: { x: -5, y: 12, z: -27 },
  redUpgradePos: { x: 5, y: 12, z: 27 },
  blueUpgradePos: { x: 5, y: 12, z: -27 },
};

export const ALL_MAP_IDS: readonly MapId[] = ['classic', 'flat_stone'];

export function pickRandomMapId(): MapId {
  return ALL_MAP_IDS[Math.floor(Math.random() * ALL_MAP_IDS.length)];
}

export function resolveMapIdForMode(mode?: QueueMode): MapId {
  return mode === 'flat' ? 'flat_stone' : pickRandomMapId();
}

export function normalizeMapId(mapId?: string | null): MapId {
  return mapId === 'flat_stone' ? 'flat_stone' : 'classic';
}

export function getMapSpec(mapId?: MapId | string | null): MapSpec {
  return mapId === 'flat_stone' ? FLAT_STONE_SPEC : CLASSIC_SPEC;
}

export function getBedCellsForTeam(mapId: MapId | undefined, team: Team): [Vec3, Vec3] {
  const spec = getMapSpec(mapId);
  return team === 'red' ? spec.redBedCells : spec.blueBedCells;
}

export function getTeamBedSet(mapId: MapId | undefined, team: Team): Set<string> {
  const cells = getBedCellsForTeam(mapId, team);
  return new Set(cells.map(c => `${c.x},${c.y},${c.z}`));
}

export function hasBedsOnMap(mapId?: MapId | string | null): boolean {
  return normalizeMapId(mapId) !== 'flat_stone';
}

export function hasShopsOnMap(mapId?: MapId | string | null): boolean {
  return normalizeMapId(mapId) !== 'flat_stone';
}

export function canPlaceBlocksOnMap(mapId?: MapId | string | null): boolean {
  return normalizeMapId(mapId) !== 'flat_stone';
}

export function isItemAllowedOnMap(_itemId: string, mapId?: MapId | string | null): boolean {
  return hasShopsOnMap(mapId);
}

export interface ArenaBlockEntry {
  x: number;
  y: number;
  z: number;
  type: BlockType;
}

let cachedFlatStoneEntries: ArenaBlockEntry[] | null = null;
let cachedFlatStoneMap: Map<string, BlockType> | null = null;

function buildFlatStoneData(): void {
  if (cachedFlatStoneEntries && cachedFlatStoneMap) return;

  const blockMap = new Map<string, BlockType>();
  const set = (x: number, y: number, z: number, type: BlockType) => {
    const key = `${x},${y},${z}`;
    if (type === BlockType.AIR) {
      blockMap.delete(key);
    } else {
      blockMap.set(key, type);
    }
  };

  // Large flat arena: x in [-22, 22], z in [-32, 32], floor at y=10, stone sub-base at y=9
  for (let x = -22; x <= 22; x++) {
    for (let z = -32; z <= 32; z++) {
      set(x, 9, z, BlockType.STONE);

      const ax = Math.abs(x);
      const az = Math.abs(z);
      const distMid = Math.hypot(x, z);
      const isPerimeter = ax === 22 || az === 32;
      const isBaseRed = z >= 24 && z <= 31 && ax <= 8;
      const isBaseBlue = z <= -24 && z <= -24 && z >= -31 && ax <= 8;

      let floorType = BlockType.COBBLESTONE;

      if (isPerimeter) {
        floorType = BlockType.STONE_BRICKS;
      } else if (isBaseRed) {
        const isBaseBorder = ax === 8 || z === 24 || z === 31;
        floorType = isBaseBorder ? BlockType.STONE_BRICKS : BlockType.RED_WOOL;
      } else if (isBaseBlue) {
        const isBaseBorder = ax === 8 || z === -24 || z === -31;
        floorType = isBaseBorder ? BlockType.STONE_BRICKS : BlockType.BLUE_WOOL;
      } else if (distMid <= 6.5) {
        if (distMid > 4.6) {
          floorType = BlockType.STONE_BRICKS;
        } else if (ax <= 1 || az <= 1) {
          floorType = BlockType.WOOD;
        } else if (ax === 3 && az === 3) {
          floorType = BlockType.GOLD_BLOCK;
        } else {
          floorType = (x + z) % 2 === 0 ? BlockType.STONE : BlockType.COBBLESTONE;
        }
      } else if (ax <= 2 && az <= 23) {
        floorType = ax === 2 ? BlockType.STONE_BRICKS : BlockType.WOOD;
      } else if (az <= 2 && ax <= 16) {
        floorType = az === 2 ? BlockType.STONE_BRICKS : BlockType.WOOD;
      } else if (Math.hypot(ax - 14, az) <= 3.2) {
        floorType = Math.hypot(ax - 14, az) > 2.1 ? BlockType.STONE_BRICKS : BlockType.STONE;
      } else if ((ax + az) % 6 === 0) {
        floorType = BlockType.STONE;
      }

      set(x, 10, z, floorType);
    }
  }

  cachedFlatStoneMap = blockMap;
  cachedFlatStoneEntries = Array.from(blockMap.entries()).map(([key, type]) => {
    const [x, y, z] = key.split(',').map(Number);
    return { x, y, z, type };
  });
}

export function getFlatStoneArenaBlocks(): readonly ArenaBlockEntry[] {
  buildFlatStoneData();
  return cachedFlatStoneEntries!;
}

function isInsideTeardropIsland(rx: number, ry: number, rz: number, centerZ: number): boolean {
  if (ry > 10) return false;
  const d = Math.hypot(rx, rz - centerZ);
  if (d > 9) return false;
  const depth = Math.max(1, Math.round((9 - d) * 1.5) + 1);
  return ry >= 10 - depth;
}

export function isSolidBaseBlockOnMap(
  mapId: MapId | undefined,
  rx: number,
  ry: number,
  rz: number
): boolean {
  if (mapId === 'flat_stone') {
    buildFlatStoneData();
    return cachedFlatStoneMap!.has(`${rx},${ry},${rz}`);
  }

  // Classic floating teardrop islands
  if (isInsideTeardropIsland(rx, ry, rz, 22)) return true;
  if (ry === 11) {
    if (rx === 0 && (rz === 25 || rz === 26)) return true;
    if ((rx === -4 || rx === 4) && rz === 22) return true;
  }

  if (isInsideTeardropIsland(rx, ry, rz, -22)) return true;
  if (ry === 11) {
    if (rx === 0 && (rz === -25 || rz === -26)) return true;
    if ((rx === -4 || rx === 4) && rz === -22) return true;
  }

  if ((ry === 11 || ry === 12) && Math.abs(rz) === 25 && Math.abs(rx) === 6) return true;
  return false;
}

export function getBlockTopYOnMap(
  mapId: MapId | undefined,
  bx: number,
  by: number,
  bz: number
): number {
  if (!hasBedsOnMap(mapId)) return by + 0.5;
  const spec = getMapSpec(mapId);
  const isRedBed = spec.redBedCells.some(c => c.x === bx && c.y === by && c.z === bz);
  const isBlueBed = spec.blueBedCells.some(c => c.x === bx && c.y === by && c.z === bz);
  return isRedBed || isBlueBed ? by + 0.0625 : by + 0.5;
}
