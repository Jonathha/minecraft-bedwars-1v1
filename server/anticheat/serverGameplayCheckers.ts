import { ServerPlayerData, CheckResult, Vector3D } from './types';
import { CombatDetector, CombatHitPayload } from './combatDetector';
import { PlacementDetector, BlockPlacePayload } from './placementDetector';
import { runAimbotCombatAnalysis } from './aimbotCheckHandler';

export { runMovementCheck } from './serverMovementChecker';

export function runCombatCheck(
  player: ServerPlayerData,
  hitData: CombatHitPayload,
  team?: 'red' | 'blue',
  targetPlayerPos?: Vector3D,
  targetPlayer?: ServerPlayerData,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): CheckResult {
  const now = Date.now();
  const result = CombatDetector.checkHit(player, player.lastPos, hitData, team, now, targetPlayerPos, roomBlocks);

  const isAngleRejection = !result.allowed && Boolean(result.violation?.rule?.includes('Angle'));
  if (result.allowed || isAngleRejection) {
    const aimbotResult = runAimbotCombatAnalysis(player, hitData, targetPlayerPos);
    if (!aimbotResult.allowed && aimbotResult.violation) {
      player.aimbotFlags = (player.aimbotFlags || 0) + 1;
      return aimbotResult;
    }
  }

  if (!result.allowed && result.violation) return result;
  if (!result.allowed) return result;

  if (targetPlayer) {
    targetPlayer.knockbackUntil = now + 750;
    targetPlayer.airTicks = 0;
  }
  return { allowed: true };
}

export function runPlacementCheck(
  player: ServerPlayerData,
  block: BlockPlacePayload,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  matchPlayers?: Array<{ id: string; data: ServerPlayerData }>
): CheckResult {
  return PlacementDetector.checkPlacement(player, block, Date.now(), roomBlocks, matchPlayers);
}

