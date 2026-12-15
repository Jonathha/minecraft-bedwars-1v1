import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { sounds } from '../audio/soundManager';
import { InteractionContext } from './interactionHandler';
import { getBedCellsForTeam } from '../../shared/arenaMaps';

export function handleBedBreakEvent(ctx: InteractionContext, bp: THREE.Vector3, brokenType: BlockType) {
  sounds.playBedBreak();
  const bedTeam = brokenType === BlockType.BED_RED ? 'red' : 'blue';
  const cells = getBedCellsForTeam(ctx.getMatchInfo().mapId, bedTeam);
  const otherCell = cells.find(c => c.x !== bp.x || c.y !== bp.y || c.z !== bp.z) || cells[0];
  ctx.world.removeBlock(otherCell.x, otherCell.y, otherCell.z);
  ctx.particles.spawnBreakExplosion(new THREE.Vector3(otherCell.x, otherCell.y, otherCell.z), brokenType);
  ctx.network.sendBedBreak(bedTeam);
  ctx.onBedDestroyed(bedTeam, ctx.getMatchInfo().myTeam);
}
