import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { buildRichViolation } from './violationDetailsHelper';
import { computeForcedFallPos } from './airGravitySimulator';

export function checkHoverFly(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  dXZ: number,
  dY: number,
  isStandingOnServerBlock: boolean,
  isGroundedClient: boolean,
  isKnockbackActive: boolean,
  isLagSpike: boolean,
  rawDelta: number,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): CheckResult | null {
  if (isStandingOnServerBlock || isKnockbackActive) {
    player.hoverTicks = 0;
    player.hoverBuffer = Math.max(0, (player.hoverBuffer || 0) - 0.6);
    return null;
  }

  if (player.airSim?.isAirborne && !player.airSim.forcedFallActive && player.airSim.simVelY > -1.8 && newPos.y <= player.airSim.airCeilingY + 0.14) {
    player.hoverTicks = 0;
    player.hoverBuffer = Math.max(0, (player.hoverBuffer || 0) - 0.6);
    return null;
  }

  const airTicks = player.airTicks || 0;

  // Se o pacote chegou após um pico longo de rede ou em rajada acumulada (< 25ms), não infla flutuação transitória
  if (rawDelta > 0.25 || rawDelta < 0.025 || (isLagSpike && airTicks < 18)) {
    return null;
  }

  if (dY >= -0.04) {
    player.hoverTicks = (player.hoverTicks || 0) + 1;
  } else {
    player.hoverTicks = Math.max(0, (player.hoverTicks || 0) - 1);
  }

  const hoverTicks = player.hoverTicks || 0;
  const isHoveringForward = hoverTicks >= 4 && airTicks > 5;
  const isAirAscending = airTicks > 5 && dY > 0.06;

  if (isHoveringForward || isAirAscending) {
    player.hoverBuffer = (player.hoverBuffer || 0) + (isLagSpike ? 0.45 : 1.0);

    if (player.hoverBuffer >= 2.4) {
      player.hoverBuffer = 1.1;
      player.lastIllegalFlySpot = { x: newPos.x, y: newPos.y, z: newPos.z, timestamp: now };

      const setbackPos = computeForcedFallPos(player, prevPos, rawDelta, roomBlocks);

      return {
        allowed: false,
        setbackPos,
        violation: buildRichViolation(
          player,
          'FLY',
          'Float / Forward Mid-Air Fly',
          4.0,
          `Flutuando/Voando para frente no ar (hoverTicks=${hoverTicks}, airTicks=${airTicks}, dY=${dY.toFixed(2)})`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/hoverFlyChecker.ts',
          'ERR_FORWARD_FLY_FLOAT',
          'Jogador se manteve flutuando ou se deslocando no ar sem perder altitude por gravidade.'
        ),
      };
    }
    return null;
  } else {
    player.hoverBuffer = Math.max(0, (player.hoverBuffer || 0) - 0.4);
  }

  const scaledAirLimit = 0.48 * Math.max(1, Math.min(6, rawDelta / 0.05));
  if (airTicks > 26 && dXZ > scaledAirLimit && !isGroundedClient) {
    player.hoverBuffer = (player.hoverBuffer || 0) + (isLagSpike ? 0.5 : 1.0);
    if (player.hoverBuffer >= 2.2) {
      player.hoverBuffer = 1.0;
      return {
        allowed: false,
        setbackPos: computeForcedFallPos(player, prevPos, rawDelta, roomBlocks),
        violation: buildRichViolation(
          player,
          'FLY',
          'Air Speed / Glide Teleport',
          3.0,
          `Movimento no ar estendido sem apoio de bloco (dXZ=${dXZ.toFixed(2)}, airTicks=${airTicks})`,
          newPos,
          now,
          roomBlocks,
          'server/anticheat/hoverFlyChecker.ts',
          'ERR_AIR_SPEED_GLIDE',
          'Deslocamento horizontal no ar por período prolongado sem tocar no solo.'
        ),
      };
    }
  }

  return null;
}


