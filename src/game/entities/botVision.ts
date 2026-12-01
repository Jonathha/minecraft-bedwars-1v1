import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { isRayBlockedByVoxels } from '../anticheat/espManager';

const _botEye = new THREE.Vector3();
const _playerHead = new THREE.Vector3();
const _playerChest = new THREE.Vector3();

export interface BotVisionState {
  hasMemoryOfPlayer: boolean;
  memoryTimer: number;
  lastKnownPlayerPos: THREE.Vector3;
}

export interface BotVisionResult {
  seesPlayer: boolean;
  knownPlayerPos: THREE.Vector3 | null;
  horizDistToPlayer: number;
  distToPlayer: number;
  facingX: number;
  facingZ: number;
}

export function evaluateBotVision(
  position: THREE.Vector3,
  currentYaw: number,
  playerPos: THREE.Vector3,
  playerAlive: boolean,
  vision: BotVisionState,
  dt: number,
  world: VoxelWorld
): BotVisionResult {
  if (!playerAlive) {
    vision.hasMemoryOfPlayer = false;
    vision.memoryTimer = 0;
  }

  _botEye.set(position.x, position.y + 1.55, position.z);
  _playerHead.set(playerPos.x, playerPos.y + 1.55, playerPos.z);
  _playerChest.set(playerPos.x, playerPos.y + 1.0, playerPos.z);

  const toPlayerX = playerPos.x - position.x;
  const toPlayerZ = playerPos.z - position.z;
  const horizDistToPlayer = Math.hypot(toPlayerX, toPlayerZ);
  const distToPlayer = position.distanceTo(playerPos);

  const facingX = Math.sin(currentYaw);
  const facingZ = Math.cos(currentYaw);
  const invHoriz = horizDistToPlayer > 0.001 ? 1 / horizDistToPlayer : 0;
  const forwardDot =
    horizDistToPlayer > 0.001
      ? facingX * (toPlayerX * invHoriz) + facingZ * (toPlayerZ * invHoriz)
      : 1;

  const inForwardFov = playerAlive && (forwardDot >= 0.05 || horizDistToPlayer <= 0.75);
  const hasLineOfSight =
    playerAlive &&
    distToPlayer <= 42 &&
    (!isRayBlockedByVoxels(_botEye, _playerHead, world) ||
      !isRayBlockedByVoxels(_botEye, _playerChest, world));
  const seesPlayer = inForwardFov && hasLineOfSight;

  if (seesPlayer) {
    vision.lastKnownPlayerPos.copy(playerPos);
    vision.hasMemoryOfPlayer = true;
    vision.memoryTimer = 4.5;
  } else if (vision.hasMemoryOfPlayer) {
    vision.memoryTimer -= dt;
    const distToMem = Math.hypot(
      vision.lastKnownPlayerPos.x - position.x,
      vision.lastKnownPlayerPos.z - position.z
    );
    if (
      !playerAlive ||
      vision.memoryTimer <= 0 ||
      (distToMem <= 1.35 && Math.abs(vision.lastKnownPlayerPos.y - position.y) < 2.2)
    ) {
      vision.hasMemoryOfPlayer = false;
      vision.memoryTimer = 0;
    }
  }

  const knownPlayerPos = seesPlayer
    ? playerPos
    : vision.hasMemoryOfPlayer
      ? vision.lastKnownPlayerPos
      : null;

  return {
    seesPlayer,
    knownPlayerPos,
    horizDistToPlayer,
    distToPlayer,
    facingX,
    facingZ,
  };
}
