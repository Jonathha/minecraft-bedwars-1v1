import { ServerPlayerData, Vector3D } from './types';
import { isSolidBlockOnServer } from './serverWorldBlocks';
import { getServerBlockTopY } from './groundCheck';

export const MOBILE_EDGE_DAMAGE_LOCK_MS = 1000;

export interface MobileEdgeUpdateResult {
  active: boolean;
  broken: boolean;
  reason?: 'damage';
  stateChanged: boolean;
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
    const topY = getServerBlockTopY(bx, by, bz, roomBlocks);
    if (y >= topY - 0.02 && y <= topY + 0.15) {
      if (isSolidBlockOnServer(bx, by, bz, roomBlocks) && !isSolidBlockOnServer(bx, by + 1, bz, roomBlocks)) {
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
  const margin = 0.24;
  let best: { bx: number; by: number; bz: number } | null = null;
  let bestDistSq = Infinity;

  for (let dy = 1; dy >= -1; dy--) {
    const by = baseBy + dy;
    const minX = Math.floor(x - 0.5 - margin);
    const maxX = Math.floor(x + 0.5 + margin);
    const minZ = Math.floor(z - 0.5 - margin);
    const maxZ = Math.floor(z + 0.5 + margin);

    for (let bx = minX; bx <= maxX; bx++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (!isSolidBlockOnServer(bx, by, bz, roomBlocks) || isSolidBlockOnServer(bx, by + 1, bz, roomBlocks)) continue;
        const topY = getServerBlockTopY(bx, by, bz, roomBlocks);
        if (y < topY - 0.02 || y > topY + 0.15) continue;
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
    player.edgeBrokenAt = undefined;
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

  const wasBroken = Boolean(player.edgeBroken);
  player.edgeBroken = false;
  player.edgeBrokenAt = undefined;

  if (isSneaking || isJumping || isGroundedClient === false) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    return { active: false, broken: false, stateChanged: prevActive || wasBroken };
  }

  const centerBx = Math.round(pos.x);
  const centerBz = Math.round(pos.z);
  const hasCenterGround = hasSolidAtFootColumn(centerBx, centerBz, pos.y, roomBlocks);

  if (hasCenterGround) {
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    return { active: false, broken: false, stateChanged: prevActive || wasBroken };
  }

  const edgeSupport = findNearestSupportingEdgeBlock(pos.x, pos.y, pos.z, roomBlocks);
  if (!edgeSupport) {
    // Player is already past the edge in open air
    player.edgeSafeActive = false;
    player.edgeHoldStart = undefined;
    return { active: false, broken: false, stateChanged: prevActive || wasBroken };
  }

  // Player is overhanging the block edge on mobile: keep edge safety active indefinitely while undisturbed
  player.edgeSafeActive = true;
  return {
    active: true,
    broken: false,
    stateChanged: !prevActive || wasBroken,
  };
}
