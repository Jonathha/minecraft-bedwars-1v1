import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType, MapId } from '../../types/game';
import { getMapSpec } from '../../shared/arenaMaps';

export type BotBridgeStyle = 'ninja' | 'diagonal' | 'staircase';
export type BotRouteLane = 'center' | 'left_flank' | 'right_flank';

export interface BotBridgeStepResult {
  handled: boolean;
  wishVx: number;
  wishVz: number;
  lookTargetX: number;
  lookTargetZ: number;
  lookDown: boolean;
  isSneaking: boolean;
  preventFallEdge: boolean;
  jumpRequested: boolean;
  placedBlock: boolean;
}

export interface BotBridgeState {
  style: BotBridgeStyle;
  routeLane: BotRouteLane;
  styleTimer: number;
  bridgeCooldown: number;
  bridgeLookTimer: number;
  lastPlacedPos: THREE.Vector3 | null;
}

export function createInitialBridgeState(): BotBridgeState {
  return {
    style: 'ninja',
    routeLane: 'center',
    styleTimer: 0,
    bridgeCooldown: 0,
    bridgeLookTimer: 0,
    lastPlacedPos: null,
  };
}

export function hasBlockSupport(world: VoxelWorld, x: number, y: number, z: number): boolean {
  return (
    world.isSolid(x + 1, y, z) ||
    world.isSolid(x - 1, y, z) ||
    world.isSolid(x, y + 1, z) ||
    world.isSolid(x, y - 1, z) ||
    world.isSolid(x, y, z + 1) ||
    world.isSolid(x, y, z - 1)
  );
}

export function isWithinBotBuildBounds(x: number, y: number, z: number, mapId?: MapId): boolean {
  const spec = getMapSpec(mapId);
  const maxX = spec.barrierX !== null ? spec.barrierX - 1 : 22;
  return (
    Math.abs(x) <= maxX &&
    y >= 1 &&
    y <= 35 &&
    Math.abs(z) <= spec.barrierZ - 1
  );
}

export function hasAnySolidBelow(
  world: VoxelWorld,
  px: number,
  py: number,
  pz: number
): boolean {
  const minX = Math.floor(px - 0.32 + 0.5);
  const maxX = Math.floor(px + 0.32 + 0.4999);
  const minZ = Math.floor(pz - 0.32 + 0.5);
  const maxZ = Math.floor(pz + 0.32 + 0.4999);
  const startY = Math.min(35, Math.floor(py - 0.05));

  for (let y = startY; y >= 1; y--) {
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        if (world.isSolid(x, y, z)) return true;
      }
    }
  }
  return false;
}

export function chooseBridgeStyleAndRoute(
  bridge: BotBridgeState,
  botPos: THREE.Vector3,
  goalPos: THREE.Vector3,
  seesPlayer: boolean,
  playerPos: THREE.Vector3 | null,
  world: VoxelWorld
): void {
  // Never re-roll bridge style/route mid-void or before timer expires
  const onVoidZone = Math.abs(botPos.z) < 13.5;
  if (onVoidZone || bridge.styleTimer > 0) return;

  const centerBlocked =
    world.isSolid(0, 11, 0) ||
    world.isSolid(0, 12, 0) ||
    (playerPos !== null && Math.abs(playerPos.x) < 2.5 && Math.abs(playerPos.z) < 12);

  if (centerBlocked) {
    bridge.routeLane = Math.random() < 0.5 ? 'left_flank' : 'right_flank';
  } else {
    const r = Math.random();
    if (r < 0.48) bridge.routeLane = 'center';
    else if (r < 0.74) bridge.routeLane = 'left_flank';
    else bridge.routeLane = 'right_flank';
  }

  const needHeight =
    goalPos.y > botPos.y + 1.4 ||
    (seesPlayer && playerPos !== null && playerPos.y > botPos.y + 1.5);

  if (needHeight) {
    bridge.style = 'staircase';
  } else if (bridge.routeLane !== 'center') {
    bridge.style = Math.random() < 0.7 ? 'diagonal' : 'ninja';
  } else {
    bridge.style = Math.random() < 0.62 ? 'ninja' : 'staircase';
  }

  bridge.styleTimer = 5.0 + Math.random() * 3.0;
}

export function placeBotWoolBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  onPlaceBlock?: (x: number, y: number, z: number, type: BlockType) => void,
  mapId?: MapId
): boolean {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rz = Math.round(z);
  if (!isWithinBotBuildBounds(rx, ry, rz, mapId)) return false;
  if (world.isSolid(rx, ry, rz)) return false;
  if (!hasBlockSupport(world, rx, ry, rz)) return false;
  world.setBlock(rx, ry, rz, BlockType.BLUE_WOOL, true);
  onPlaceBlock?.(rx, ry, rz, BlockType.BLUE_WOOL);
  return true;
}

/**
 * Executes a deterministic, accurate bridge step toward an exact A* target voxel (targetX, targetY, targetZ).
 * - Flat 'bridge': sneaks securely onto edge, places block at (targetX, targetY, targetZ), then walks across without jumping.
 * - Elevated 'stair_bridge': places base block (targetX, targetY-1, targetZ), places step block (targetX, targetY, targetZ),
 *   and ONLY jumps after both blocks are confirmed solid in the world.
 */
export function executeWaypointBridgeStep(
  bridge: BotBridgeState,
  botPos: THREE.Vector3,
  isGrounded: boolean,
  targetX: number,
  targetY: number,
  targetZ: number,
  isStair: boolean,
  world: VoxelWorld,
  onPlaceBlock?: (x: number, y: number, z: number, type: BlockType) => void,
  mapId?: MapId
): BotBridgeStepResult {
  const toX = targetX - botPos.x;
  const toZ = targetZ - botPos.z;
  const distXZ = Math.hypot(toX, toZ) || 0.001;
  const dirX = toX / distXZ;
  const dirZ = toZ / distXZ;

  if (isStair) {
    const baseSolid = world.isSolid(targetX, targetY - 1, targetZ);
    const stepSolid = world.isSolid(targetX, targetY, targetZ);

    if (!baseSolid) {
      let placed = false;
      bridge.bridgeLookTimer = 0.22;
      if (isGrounded && bridge.bridgeCooldown <= 0 && distXZ <= 1.85) {
        placed = placeBotWoolBlock(world, targetX, targetY - 1, targetZ, onPlaceBlock, mapId);
        if (placed) {
          bridge.lastPlacedPos = new THREE.Vector3(targetX, targetY - 1, targetZ);
          bridge.bridgeCooldown = 0.19;
        }
      }
      return {
        handled: true,
        wishVx: dirX * 2.5,
        wishVz: dirZ * 2.5,
        lookTargetX: targetX,
        lookTargetZ: targetZ,
        lookDown: true,
        isSneaking: true,
        preventFallEdge: true,
        jumpRequested: false,
        placedBlock: placed,
      };
    }

    if (!stepSolid) {
      let placed = false;
      bridge.bridgeLookTimer = 0.22;
      if (isGrounded && bridge.bridgeCooldown <= 0 && distXZ <= 1.85) {
        placed = placeBotWoolBlock(world, targetX, targetY, targetZ, onPlaceBlock, mapId);
        if (placed) {
          bridge.lastPlacedPos = new THREE.Vector3(targetX, targetY, targetZ);
          bridge.bridgeCooldown = 0.21;
        }
      }
      return {
        handled: true,
        wishVx: dirX * 1.6,
        wishVz: dirZ * 1.6,
        lookTargetX: targetX,
        lookTargetZ: targetZ,
        lookDown: true,
        isSneaking: true,
        preventFallEdge: true,
        jumpRequested: false,
        placedBlock: placed,
      };
    }

    // Both base and step blocks are solid: jump cleanly onto (targetX, targetY, targetZ)
    return {
      handled: true,
      wishVx: dirX * 4.6,
      wishVz: dirZ * 4.6,
      lookTargetX: targetX,
      lookTargetZ: targetZ,
      lookDown: false,
      isSneaking: false,
      preventFallEdge: false,
      jumpRequested: isGrounded,
      placedBlock: false,
    };
  }

  // Flat bridge step: check if (targetX, targetY, targetZ) is solid
  if (world.isSolid(targetX, targetY, targetZ)) {
    // Already placed: unsneak and sprint across smoothly
    const speed = bridge.style === 'ninja' ? 5.25 : 4.6;
    return {
      handled: true,
      wishVx: dirX * speed,
      wishVz: dirZ * speed,
      lookTargetX: targetX,
      lookTargetZ: targetZ,
      lookDown: bridge.bridgeLookTimer > 0,
      isSneaking: false,
      preventFallEdge: false,
      jumpRequested: false,
      placedBlock: false,
    };
  }

  // Not solid yet: sneak right up to ledge and place cleanly
  let placed = false;
  bridge.bridgeLookTimer = 0.22;
  if (isGrounded && bridge.bridgeCooldown <= 0 && distXZ <= 1.85) {
    placed = placeBotWoolBlock(world, targetX, targetY, targetZ, onPlaceBlock, mapId);
    if (placed) {
      bridge.lastPlacedPos = new THREE.Vector3(targetX, targetY, targetZ);
      bridge.bridgeCooldown = bridge.style === 'ninja' ? 0.18 : 0.24;
    }
  }

  const creepSpeed = placed ? 4.4 : 3.0;
  return {
    handled: true,
    wishVx: dirX * creepSpeed,
    wishVz: dirZ * creepSpeed,
    lookTargetX: targetX,
    lookTargetZ: targetZ,
    lookDown: true,
    isSneaking: !placed,
    preventFallEdge: true,
    jumpRequested: false,
    placedBlock: placed,
  };
}

/**
 * Attempts a mid-air block clutch ONLY when genuinely falling in the empty void below island level
 * (never triggers over islands/bridges or during normal combat jumps).
 */
export function tryBridgeClutch(
  botPos: THREE.Vector3,
  botVelY: number,
  world: VoxelWorld,
  onPlaceBlock?: (x: number, y: number, z: number, type: BlockType) => void,
  mapId?: MapId
): boolean {
  if (botVelY > -3.5 || botPos.y >= 9.6 || botPos.y < 1.5) return false;
  if (hasAnySolidBelow(world, botPos.x, botPos.y, botPos.z)) return false;

  const bx = Math.round(botPos.x);
  const by = Math.floor(botPos.y - 0.8);
  const bz = Math.round(botPos.z);

  const offsets: [number, number, number][] = [
    [0, 0, 0],
    [0, -1, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];

  for (const [ox, oy, oz] of offsets) {
    const tx = bx + ox;
    const ty = by + oy;
    const tz = bz + oz;
    if (placeBotWoolBlock(world, tx, ty, tz, onPlaceBlock, mapId)) {
      return true;
    }
  }
  return false;
}
