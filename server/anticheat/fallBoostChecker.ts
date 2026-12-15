import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { buildRichViolation } from './violationDetailsHelper';
import { checkServerFootprint, findServerSupportTopY, getDetailedBlockSupport } from './groundCheck';
import { computeForcedFallPos } from './airGravitySimulator';

export function checkFallBoost(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  dY: number,
  prevDY: number,
  dXZ: number,
  timeDelta: number,
  isKnockbackActive: boolean,
  isStandingOnServerBlock: boolean,
  isLagSpike: boolean,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): CheckResult | null {
  const isRecentLag = (now - (player.lastLagTime || 0)) < 1500;
  if (isKnockbackActive || isStandingOnServerBlock || isLagSpike || isRecentLag) {
    player.fallBoostBuffer = Math.max(0, (player.fallBoostBuffer || 0) - 0.6);
    return null;
  }

  // Se o jogador estava sobre um bloco no tick anterior ou no tick atual, não é impulso no ar
  if (
    checkServerFootprint(prevPos.x, prevPos.y, prevPos.z, roomBlocks, false) ||
    checkServerFootprint(newPos.x, newPos.y, newPos.z, roomBlocks, false)
  ) {
    player.fallBoostBuffer = Math.max(0, (player.fallBoostBuffer || 0) - 0.6);
    return null;
  }

  // 1. Detecta inversão vertical / impulso para cima no ar sem bloco
  const isVoid = newPos.y < -2;
  const isReversingFall = !isVoid && prevDY < -0.08 && dY > (prevDY + 0.08) && dY > -0.02;
  const isIllegalUpwardInAir = prevDY < -0.03 && dY > 0.05;

  if (isReversingFall || isIllegalUpwardInAir) {
    const prevSupport = getDetailedBlockSupport(prevPos.x, prevPos.y, prevPos.z, roomBlocks, false);
    const newSupport = getDetailedBlockSupport(newPos.x, newPos.y, newPos.z, roomBlocks, false);
    const maxDistY = isLagSpike ? 0.85 : 0.50;
    const maxDistXZ = isLagSpike ? 1.40 : 1.15;
    const nearestBelow = (prevSupport.nearestBlock && prevSupport.nearestBlock.distY <= maxDistY && prevSupport.nearestBlock.distXZ <= maxDistXZ)
      || (newSupport.nearestBlock && newSupport.nearestBlock.distY <= maxDistY && newSupport.nearestBlock.distXZ <= maxDistXZ);

    const bounceTopY =
      findServerSupportTopY(prevPos.x, prevPos.y, prevPos.z, roomBlocks, 0.42) ??
      findServerSupportTopY(newPos.x, prevPos.y, newPos.z, roomBlocks, 0.42);
    let isKinematicBlockBounce = false;
    if (bounceTopY !== null && dY <= 0.85) {
      const distToSupport = prevPos.y - bounceTopY;
      const bounceHeight = newPos.y - bounceTopY;
      const fallSpeed = Math.max(4.0, Math.abs(prevDY) / Math.max(0.03, timeDelta));
      const tDown = Math.max(0, distToSupport) / fallSpeed;
      const tUp = Math.max(0, bounceHeight) / 8.5;
      if (distToSupport >= -0.08 && distToSupport <= 1.15 && bounceHeight <= 1.75 && (tDown + tUp) <= Math.min(0.25, timeDelta) + 0.07) {
        isKinematicBlockBounce = true;
      }
    }

    if ((nearestBelow && dY <= 0.72) || isKinematicBlockBounce) {
      player.fallBoostBuffer = Math.max(0, (player.fallBoostBuffer || 0) - 0.5);
      return null;
    }

    player.fallBoostBuffer = (player.fallBoostBuffer || 0) + (isLagSpike ? 0.55 : 1.0);
    const extremeMidAirJump = dY > 0.55 && !nearestBelow && !isKinematicBlockBounce;

    if (player.fallBoostBuffer >= 1.8 || extremeMidAirJump) {
      player.fallBoostBuffer = 0.8;
      player.lastIllegalFlySpot = { x: newPos.x, y: newPos.y, z: newPos.z, timestamp: now };

      const voidSetbackPos: Vector3D = computeForcedFallPos(player, prevPos, timeDelta, roomBlocks);

      return {
        allowed: false,
        setbackPos: voidSetbackPos,
        violation: buildRichViolation(
          player,
          'FLY',
          'Fall Boost / Mid-Air Fly Activation',
          3.0,
          `Impulso/Subida ilegal no ar sem bloco (prevDY=${prevDY.toFixed(2)}, dY=${dY.toFixed(2)})`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/fallBoostChecker.ts',
          'ERR_FALL_BOOST_FLY',
          'O jogador reverteu a aceleração da gravidade ou subiu no ar sem bloco sólido de apoio abaixo dos pés.'
        ),
      };
    }
  }

  // 2. Detecta impulso/deslocamento horizontal para frente no ar acima do limite físico,
  // ESCALANDO pela janela real de tempo (timeDelta) para nunca punir pacotes atrasados por lag.
  const airTicks = player.airTicks || 0;
  const rawDelta = (now - player.lastPosTime) / 1000;
  const isBurstPacket = rawDelta < 0.035;
  const baseMaxSpeed = isBurstPacket ? 0.78 : 0.70;
  const decayTicks = Math.max(0, airTicks - 10);
  const decay = Math.pow(0.98, decayTicks);
  const perTickAirLimit = Math.max(0.45, baseMaxSpeed * decay);

  const ticksElapsed = Math.max(1, Math.min(10, timeDelta / 0.05));
  const lagMultiplier = isLagSpike ? 1.25 : 1.08;
  const maxAirSpeed = perTickAirLimit * ticksElapsed * lagMultiplier;

  const isExcessiveAirHorizontalSpeed = dXZ > maxAirSpeed;

  let isExcessiveAirDistance = false;
  if (player.lastLegitGroundedPos && airTicks > 18 && newPos.y >= player.lastLegitGroundedPos.y - 4.0) {
    const distGrounded = Math.hypot(newPos.x - player.lastLegitGroundedPos.x, newPos.z - player.lastLegitGroundedPos.z);
    if (distGrounded > 13.5) {
      isExcessiveAirDistance = true;
    }
  }

  if (isExcessiveAirHorizontalSpeed || isExcessiveAirDistance) {
    player.fallBoostBuffer = (player.fallBoostBuffer || 0) + (isLagSpike ? 0.5 : 1.0);
    if (player.fallBoostBuffer >= 1.8 || dXZ > maxAirSpeed * 1.6) {
      player.fallBoostBuffer = 0.8;
      player.lastIllegalFlySpot = { x: newPos.x, y: newPos.y, z: newPos.z, timestamp: now };

      return {
        allowed: false,
        setbackPos: computeForcedFallPos(player, prevPos, timeDelta, roomBlocks),
        violation: buildRichViolation(
          player,
          'FLY',
          'Air Glide / Forward Air Boost',
          3.0,
          `Impulso horizontal no ar sem apoio (dXZ=${dXZ.toFixed(2)}, limit=${maxAirSpeed.toFixed(2)}, dt=${Math.round(timeDelta * 1000)}ms, airTicks=${airTicks})`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/fallBoostChecker.ts',
          'ERR_AIR_GLIDE',
          'Velocidade horizontal no ar acima da desaceleração permitida pelo atrito do ar.'
        ),
      };
    }
  } else {
    player.fallBoostBuffer = Math.max(0, (player.fallBoostBuffer || 0) - 0.4);
  }

  return null;
}


