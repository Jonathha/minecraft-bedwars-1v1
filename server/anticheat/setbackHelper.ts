import { ServerPlayerData, Vector3D } from './types';
import { computeForcedFallPos } from './airGravitySimulator';

export function getSafeSetbackPos(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  isFalling: boolean,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): Vector3D {
  if (player.airSim?.isAirborne) {
    return computeForcedFallPos(player, prevPos, 0.05, roomBlocks);
  }
  const base = player.lastLegitGroundedPos || { x: prevPos.x, y: player.lastGroundY || prevPos.y, z: prevPos.z };
  return isFalling && base.y > newPos.y ? { x: base.x, y: newPos.y, z: base.z } : { ...base };
}
