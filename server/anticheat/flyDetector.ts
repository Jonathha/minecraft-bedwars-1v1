import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { updateFlyState } from './flyStateHelper';
import { checkSneakSpeed } from './sneakSpeedChecker';
import { checkSpeedHack } from './speedHackChecker';
import { checkYFly } from './yFlyChecker';
import { checkHighJump } from './highJumpChecker';
import { checkHoverFly } from './hoverFlyChecker';
import { checkRepeatedSetback } from './repeatedSetbackChecker';
import { checkFallBoost } from './fallBoostChecker';
import { updateAndCheckAirGravity } from './airGravitySimulator';

export class FlyDetector {
  public static checkMovement(
    player: ServerPlayerData,
    newPos: Vector3D,
    now: number,
    roomBlocks?: Array<{ x: number; y: number; z: number }>,
    keys?: { sneak?: boolean; jump?: boolean },
    isGroundedClient?: boolean
  ): CheckResult {
    if (player.teleportBypassUntil && now < player.teleportBypassUntil) {
      if (player.lastLegitGroundedPos && Math.hypot(newPos.x - player.lastLegitGroundedPos.x, newPos.z - player.lastLegitGroundedPos.z) < 2.5) {
        player.airTicks = 0;
        return { allowed: true };
      }
    }

    if (!player.lastPos) {
      player.lastLegitGroundedPos = { ...newPos };
      return { allowed: true };
    }

    const state = updateFlyState(player, newPos, now, roomBlocks, keys, isGroundedClient);
    if (!state) return { allowed: true };

    const { prevPos, speed, dXZ, dY, prevDY, rawDelta, timeDelta, isSneaking, isKnockbackActive, isBurstPacket, isLagSpike, isStandingOnServerBlock, isFalling } = state;

    const airGravityRes = updateAndCheckAirGravity(
      player,
      newPos,
      prevPos,
      rawDelta,
      isStandingOnServerBlock,
      isKnockbackActive,
      Boolean(keys?.jump),
      now,
      roomBlocks,
      isLagSpike || isBurstPacket
    );

    const res = checkSneakSpeed(player, newPos, prevPos, speed, dXZ, rawDelta, isSneaking, isKnockbackActive, isLagSpike, isBurstPacket, now, roomBlocks)
      || checkSpeedHack(player, newPos, prevPos, speed, dXZ, rawDelta, isKnockbackActive, isBurstPacket, isLagSpike, now, roomBlocks)
      || checkYFly(player, newPos, prevPos, dY, timeDelta, isKnockbackActive, isBurstPacket, now, roomBlocks)
      || checkHighJump(player, newPos, prevPos, dY, isKnockbackActive, isStandingOnServerBlock, Boolean(isGroundedClient), isFalling, isLagSpike, now, roomBlocks)
      || airGravityRes
      || checkFallBoost(player, newPos, prevPos, dY, prevDY, dXZ, timeDelta, isKnockbackActive, isStandingOnServerBlock, isLagSpike, now, roomBlocks)
      || checkRepeatedSetback(player, newPos, prevPos, dXZ, dY, isStandingOnServerBlock, Boolean(isGroundedClient), isFalling, isLagSpike, now, roomBlocks)
      || checkHoverFly(player, newPos, prevPos, dXZ, dY, isStandingOnServerBlock, Boolean(isGroundedClient), isKnockbackActive, isLagSpike, rawDelta, now, roomBlocks);

    if (res) {
      player.lastSetbackTime = now;
      return res;
    }

    return { allowed: true };
  }
}
