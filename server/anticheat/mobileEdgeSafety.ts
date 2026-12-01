import { ServerPlayerData, Vector3D } from './types';
import { isSolidBlockOnServer } from './serverWorldBlocks';

export const MOBILE_EDGE_HOLD_MS = 1500;
export const MOBILE_EDGE_DAMAGE_LOCK_MS = 1000;

export interface MobileEdgeUpdateResult {
  active: boolean;
  broken: boolean;
  reason?: 'timeout' | 'damage';
  stateChanged: boolean;
  forcedDropPos?: Vector3D;
}

function hasSolidAtFootColumn(
  bx: number,
  bz: number,
  y: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): boolean {
  const baseBy = Math.floor(y - 0.1);
  for (let dy = 1; dy >= -1; dy--) {
    const by = baseBy + dy;
    const topY = by + 0.5;
    if (y >= topY - 0.55 && y <= topY + 0.35) {
      if (isSolidBlockOnServer(bx, by, bz, roomBlocks)) {
        return true;
      }
    }
  }
  return false;
}

function findNearestSupportingEdgeBlock(
  x: number,
  y: number,
  z: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): { bx: number; by: number; bz: number } | null {
  const baseBy = Math.floor(y - 0.1);
  const margin = 0.3;
  let best: { bx: number; by: number; bz: number } | null = null;
  let bestDistSq = Infinity;

  for (let dy = 1; dy >= -1; dy--) {
    const by = baseBy + dy;
    const topY = by + 0.5;
    if (y < topY - 0.55 || y > topY + 0.35) continue;

    const minX = Math.floor(x - 0.5 - margin);
    const maxX = Math.floor(x + 0.5 + margin);
    const minZ = Math.floor(z - 0.5 - margin);
    const maxZ = Math.floor(z + 0.5 + margin);

    for (let bx = minX; bx <= maxX; bx++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (!isSolidBlockOnServer(bx, by, bz, roomBlocks)) continue;
        if (
          x >= bx - 0.5 - margin &&
          x <= bx + 0.5 + margin &&
          z >= bz - 0.5 - margin &&
          z <= bz + 0.5 + margin
        ) {
          const dSq = (x - bx) * (x - bx) + (z - bz) * (z - bz);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            best = { bx, by, bz };
          }
        }
      }
    }
  }
  return best;
}

function computePushOffRimPos(
  pos: Vector3D,
  support: { bx: number; by: number; bz: number },
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): Vector3D {
  const dx = pos.x - support.bx;
  const dz = pos.z - support.bz;
  let outX = pos.x;
  let outZ = pos.z;

  if (Math.abs(dx) >= Math.abs(dz)) {
    const sign = dx >= 0 ? 1 : -1;
    outX = support.bx + sign * 0.84;
  } else {
    const sign = dz >= 0 ? 1 : -1;
    outZ = support.bz + sign * 0.84;
  }

  // Only push horizontally into open air, never inside a solid block
  if (isSolidBlockOnServer(Math.round(outX), Math.round(pos.y + 0.5), Math.round(outZ), roomBlocks)) {
    return { x: pos.x, y: pos.y - 0.14, z: pos.z };
  }
  return { x: outX, y: pos.y - 0.12, z: outZ };
}

export function breakMobileEdgeSafetyOnServer(
  player: ServerPlayerData,
  now: number,
  durationMs = MOBILE_EDGE_DAMAGE_LOCK_MS
): boolean {
  const wasActiveOrTracked = Boolean(player.edgeSafeActive || player.edgeHoldStart);
  player.edgeSafeActive = false;
  player.edgeHoldStart = undefined;
  player.edgeBroken = true;
  player.edgeBrokenAt = now;
  player.edgeDisableUntil = Math.max(player.edgeDisableUntil || 0, now + durationMs);
  return wasActiveOrTracked;
}

export function updateMobileEdgeSafetyOnServer(
  player: ServerPlayerData,
  pos: Vector3D,
  isMobile: boolean,
  isSneaking: boolean,
  isJumping: boolean,
  isGroundedClient: boolean | undefined,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): MobileEdgeUpdateResult {
  if (isMobile) player.isMobile = true;
  const prevActive = Boolean(player.edgeSafeActive);

  if (!player.isMobile || player.awaitingRespawn) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    player.edgeBroken = false;
    return { active: false, broken: false, stateChanged: prevActive };
  }

  const isKnockbackActive = Boolean(player.knockbackUntil && now < player.knockbackUntil);
  const isDisabled = Boolean(player.edgeDisableUntil && now < player.edgeDisableUntil);

  if (isKnockbackActive || isDisabled) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    player.edgeBroken = true;
    return {
      active: false,
      broken: true,
      reason: 'damage',
      stateChanged: prevActive,
    };
  }

  if (isSneaking || isJumping || isGroundedClient === false) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    return { active: false, broken: Boolean(player.edgeBroken), stateChanged: prevActive };
  }

  const centerBx = Math.round(pos.x);
  const centerBz = Math.round(pos.z);
  const hasCenterGround = hasSolidAtFootColumn(centerBx, centerBz, pos.y, roomBlocks);

  if (hasCenterGround) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    player.edgeBroken = false;
    player.edgeBrokenAt = undefined;
    return { active: false, broken: false, stateChanged: prevActive };
  }

  const edgeSupport = findNearestSupportingEdgeBlock(pos.x, pos.y, pos.z, roomBlocks);
  if (!edgeSupport) {
    // Player is already past the edge in open air
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    return { active: false, broken: Boolean(player.edgeBroken), stateChanged: prevActive };
  }

  // Player is overhanging the block edge on mobile
  if (player.edgeBroken) {
    player.edgeSafeActive = false;
    const lingeringMs = player.edgeBrokenAt ? now - player.edgeBrokenAt : 0;
    const forcedDropPos =
      lingeringMs > 240 ? computePushOffRimPos(pos, edgeSupport, roomBlocks) : undefined;
    return { active: false, broken: true, stateChanged: prevActive, forcedDropPos };
  }

  if (!player.edgeHoldStart) {
    player.edgeHoldStart = now;
  }

  const holdElapsed = now - player.edgeHoldStart;
  if (holdElapsed >= MOBILE_EDGE_HOLD_MS) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    player.edgeBroken = true;
    player.edgeBrokenAt = now;
    player.edgeDisableUntil = now + 900;
    return {
      active: false,
      broken: true,
      reason: 'timeout',
      stateChanged: true,
      forcedDropPos: computePushOffRimPos(pos, edgeSupport, roomBlocks),
    };
  }

  player.edgeSafeActive = true;
  return {
    active: true,
    broken: false,
    stateChanged: !prevActive,
  };
}
