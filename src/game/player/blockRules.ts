import * as THREE from 'three';
import { BlockType, GameState, HotbarItem, MapId, Team } from '../../types/game';
import { VoxelWorld } from '../world/voxelWorld';
import { ArenaLocations, ARENA_BARRIER_Z } from '../world/arenaBuilder';
import { canPlaceBlocksOnMap } from '../../shared/arenaMaps';

export function getBlockHardness(type: BlockType, heldItem?: HotbarItem): number {
  let baseHardness = 1.2;

  switch (type) {
    case BlockType.BED_RED:
    case BlockType.BED_BLUE:
      baseHardness = 0.5;
      break;
    case BlockType.WHITE_WOOL:
    case BlockType.RED_WOOL:
    case BlockType.BLUE_WOOL:
      baseHardness = 0.8;
      if (heldItem?.id === 'shears') return 0.15;
      break;
    case BlockType.LEAVES:
      baseHardness = 0.3;
      if (heldItem?.id === 'shears') return 0.1;
      break;
    case BlockType.WOOD:
      baseHardness = 1.8;
      if (heldItem?.id === 'axe') return 0.45;
      break;
    case BlockType.DIRT:
    case BlockType.GRASS:
      baseHardness = 0.7;
      break;
    case BlockType.STONE:
    case BlockType.BRICKS:
    case BlockType.COBBLESTONE:
    case BlockType.STONE_BRICKS:
      baseHardness = 2.8;
      if (heldItem?.id === 'pickaxe') return 0.6;
      break;
    case BlockType.OBSIDIAN:
      baseHardness = 8.0;
      if (heldItem?.id === 'pickaxe') return 2.5;
      break;
    case BlockType.GLOWSTONE:
      baseHardness = 0.4;
      break;
    default:
      baseHardness = 1.2;
  }

  if (heldItem?.type === 'tool' && heldItem.id === 'pickaxe') {
    return Math.max(0.2, baseHardness * 0.4);
  }
  if (heldItem?.type === 'weapon') {
    return Math.max(0.25, baseHardness * 0.7);
  }

  return baseHardness;
}

export function canBreakBlock(
  state: GameState,
  blockType: BlockType,
  blockPos: THREE.Vector3,
  world: VoxelWorld,
  myTeam: Team,
  mapId?: MapId
): boolean {
  if (state !== 'match') return false;
  if (!canPlaceBlocksOnMap(mapId)) return false;
  if (blockType === BlockType.BED_RED) return myTeam === 'blue';
  if (blockType === BlockType.BED_BLUE) return myTeam === 'red';
  return world.isPlayerPlaced(blockPos.x, blockPos.y, blockPos.z);
}

export function canPlaceBlock(
  state: GameState,
  placePos: THREE.Vector3,
  arenaLocs: ArenaLocations | null,
  playerPos: THREE.Vector3,
  otherPlayers?: Array<{ x: number; y: number; z: number }>
): boolean {
  if (state !== 'match') return false;
  if (!canPlaceBlocksOnMap(arenaLocs?.mapId)) return false;
  const rx = Math.round(placePos.x);
  const ry = Math.round(placePos.y);
  const rz = Math.round(placePos.z);
  const barrierZ = arenaLocs?.barrierZ ?? ARENA_BARRIER_Z;
  const barrierX = arenaLocs?.barrierX ?? null;
  if (Math.abs(rz) > barrierZ - 1) return false;
  if (barrierX !== null && Math.abs(rx) > barrierX - 1) return false;

  // Block bounding box (1x1x1 cube at rounded integer cell)
  const bMinX = rx - 0.49;
  const bMaxX = rx + 0.49;
  const bMinZ = rz - 0.49;
  const bMaxZ = rz + 0.49;
  const bMinY = ry - 0.49;
  const bMaxY = ry + 0.49;

  // Player body bounding box for block placement collision
  const pMinX = playerPos.x - 0.28;
  const pMaxX = playerPos.x + 0.28;
  const pMinZ = playerPos.z - 0.28;
  const pMaxZ = playerPos.z + 0.28;
  const pMinY = playerPos.y + 0.12;
  const pMaxY = playerPos.y + 1.8;

  const overlapsX = pMinX < bMaxX && pMaxX > bMinX;
  const overlapsZ = pMinZ < bMaxZ && pMaxZ > bMinZ;
  const overlapsY = pMinY < bMaxY && pMaxY > bMinY;

  // If the proposed block deeply collides with the player's core body, block placement (must jump to tower up)
  if (overlapsX && overlapsZ && overlapsY) {
    return false;
  }

  // Never allow placing a block inside any other active player (opponent or bot)
  if (otherPlayers && otherPlayers.length > 0) {
    for (let i = 0; i < otherPlayers.length; i++) {
      const op = otherPlayers[i];
      const oMinX = op.x - 0.28;
      const oMaxX = op.x + 0.28;
      const oMinZ = op.z - 0.28;
      const oMaxZ = op.z + 0.28;
      const oMinY = op.y + 0.02;
      const oMaxY = op.y + 1.7;

      if (
        oMinX < bMaxX &&
        oMaxX > bMinX &&
        oMinZ < bMaxZ &&
        oMaxZ > bMinZ &&
        oMinY < bMaxY &&
        oMaxY > bMinY
      ) {
        return false;
      }
    }
  }

  if (arenaLocs) {
    const isInsideNPC = (npcPos: THREE.Vector3) =>
      Math.abs(placePos.x - npcPos.x) < 0.6 &&
      Math.abs(placePos.z - npcPos.z) < 0.6 &&
      placePos.y >= npcPos.y &&
      placePos.y <= npcPos.y + 1.8;

    if (isInsideNPC(arenaLocs.redShopPos)) return false;
    if (isInsideNPC(arenaLocs.blueShopPos)) return false;
    if (isInsideNPC(arenaLocs.redUpgradePos)) return false;
    if (isInsideNPC(arenaLocs.blueUpgradePos)) return false;
  }

  return true;
}
