import { ServerPlayerData, Vector3D, CheckResult } from './types';
import { buildRichViolation } from './violationDetailsHelper';
import { findServerSupportTopY } from './groundCheck';

const GRAVITY = 22.0;
const JUMP_IMPULSE = 8.5;
const TERMINAL_VEL_Y = -32.0;

export interface AirSimState {
  isAirborne: boolean;
  airStartGroundY: number;
  simY: number;
  simVelY: number;
  airCeilingY: number;
  forcedFallActive: boolean;
}

export function resetAirSim(player: ServerPlayerData, groundY?: number): void {
  const y = groundY ?? player.lastPos?.y ?? 0;
  player.airSim = {
    isAirborne: false,
    airStartGroundY: y,
    simY: y,
    simVelY: 0,
    airCeilingY: Infinity,
    forcedFallActive: false,
  };
}

export function computeForcedFallPos(
  player: ServerPlayerData,
  prevPos: Vector3D,
  dt: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): Vector3D {
  const stepDt = Math.max(0.03, Math.min(dt || 0.05, 0.2));
  if (!player.airSim) {
    player.airSim = {
      isAirborne: true,
      airStartGroundY: player.lastGroundY ?? prevPos.y,
      simY: prevPos.y,
      simVelY: -5.0,
      airCeilingY: prevPos.y,
      forcedFallActive: true,
    };
  }

  const sim = player.airSim;
  sim.isAirborne = true;
  sim.forcedFallActive = true;
  sim.simVelY = Math.max(TERMINAL_VEL_Y, Math.min(sim.simVelY - GRAVITY * stepDt, -5.0));

  const minDrop = Math.max(0.32, Math.abs(sim.simVelY) * stepDt);
  const ceilingCap = Number.isFinite(sim.airCeilingY) ? sim.airCeilingY - 0.25 : prevPos.y - minDrop;
  let forcedY = Math.min(sim.simY, prevPos.y - minDrop, ceilingCap);

  const supportTopY = findServerSupportTopY(prevPos.x, prevPos.y + 0.15, prevPos.z, roomBlocks, 0.28);
  if (supportTopY !== null && forcedY <= supportTopY + 0.005) {
    forcedY = supportTopY;
    resetAirSim(player, supportTopY);
    return {
      x: prevPos.x,
      y: supportTopY,
      z: prevPos.z,
    };
  }

  sim.simY = forcedY;
  sim.airCeilingY = forcedY;

  return {
    x: prevPos.x,
    y: forcedY,
    z: prevPos.z,
  };
}

export function updateAndCheckAirGravity(
  player: ServerPlayerData,
  newPos: Vector3D,
  prevPos: Vector3D,
  rawDelta: number,
  isStandingOnServerBlock: boolean,
  isKnockbackActive: boolean,
  jumpInput: boolean,
  now: number,
  roomBlocks?: Array<{ x: number; y: number; z: number }>,
  isLagSpike = false
): CheckResult | null {
  if (isStandingOnServerBlock) {
    resetAirSim(player, newPos.y);
    return null;
  }

  if (isKnockbackActive) {
    const kbVelY = Math.max(player.airSim?.simVelY ?? 5.0, 5.0);
    player.airSim = {
      isAirborne: true,
      airStartGroundY: newPos.y,
      simY: newPos.y,
      simVelY: kbVelY,
      airCeilingY: Infinity,
      forcedFallActive: false,
    };
    return null;
  }

  const stepDt = Math.max(0.016, Math.min(rawDelta > 0 ? rawDelta : 0.05, 0.25));

  if (!player.airSim || !player.airSim.isAirborne) {
    const dy0 = newPos.y - prevPos.y;
    const effVy0 = dy0 / stepDt;
    const tookOffJump =
      jumpInput ||
      (effVy0 > 1.5 && effVy0 <= JUMP_IMPULSE + 1.5) ||
      (stepDt < 0.045 && dy0 > 0.05 && dy0 <= 0.65);

    const supportTopY = findServerSupportTopY(prevPos.x, prevPos.y, prevPos.z, roomBlocks, 0.30);
    let effectiveSupportTopY = supportTopY;
    if (
      tookOffJump &&
      supportTopY !== null &&
      Math.abs(prevPos.y - supportTopY) <= 0.12 &&
      dy0 > 0.25 &&
      Math.hypot(newPos.x - prevPos.x, newPos.z - prevPos.z) <= 0.65
    ) {
      const stepSupportTopY = findServerSupportTopY(newPos.x, prevPos.y + 0.62, newPos.z, roomBlocks, 0.30);
      if (
        stepSupportTopY !== null &&
        stepSupportTopY > supportTopY + 0.08 &&
        stepSupportTopY <= prevPos.y + 0.62 &&
        newPos.y >= stepSupportTopY - 0.015
      ) {
        effectiveSupportTopY = stepSupportTopY;
        player.lastGroundY = stepSupportTopY;
        player.lastLegitGroundedPos = { x: newPos.x, y: stepSupportTopY, z: newPos.z };
      }
    }
    if (tookOffJump && effectiveSupportTopY !== null) {
      const riseFromSupport = Math.max(0, newPos.y - effectiveSupportTopY);
      const ballisticVy = Math.sqrt(Math.max(0, JUMP_IMPULSE * JUMP_IMPULSE - 2 * GRAVITY * riseFromSupport));
      const oneTickVy = dy0 / Math.min(stepDt, 0.05);
      const initVelY = Math.min(JUMP_IMPULSE, Math.max(ballisticVy, Math.min(JUMP_IMPULSE, oneTickVy)));
      player.airSim = {
        isAirborne: true,
        airStartGroundY: effectiveSupportTopY,
        simY: newPos.y,
        simVelY: initVelY,
        airCeilingY: effectiveSupportTopY + 1.85,
        forcedFallActive: false,
      };
      return null;
    }

    const startVelY = tookOffJump
      ? Math.min(JUMP_IMPULSE, Math.max(effVy0 + GRAVITY * stepDt, 6.2))
      : Math.min(0, effVy0);
    const startCeilingY = tookOffJump
      ? Math.min(prevPos.y + 1.82, (player.lastGroundY ?? prevPos.y) + 1.85)
      : prevPos.y + 0.08;

    player.airSim = {
      isAirborne: true,
      airStartGroundY: player.lastGroundY ?? prevPos.y,
      simY: prevPos.y,
      simVelY: startVelY,
      airCeilingY: startCeilingY,
      forcedFallActive: false,
    };
  }

  const sim = player.airSim;

  // Detecta quique legítimo no chão entre dois pacotes (ex: segurar espaço pulando repetidamente sobre um bloco)
  if (sim.isAirborne && !sim.forcedFallActive && sim.simVelY < -0.5 && jumpInput && (newPos.y > prevPos.y + 0.02 || sim.simVelY < -1.5)) {
    const supportTopY =
      findServerSupportTopY(prevPos.x, prevPos.y, prevPos.z, roomBlocks, 0.42) ??
      findServerSupportTopY(newPos.x, prevPos.y, newPos.z, roomBlocks, 0.42);
    if (supportTopY !== null && newPos.y >= supportTopY - 0.01) {
      const distToSupport = prevPos.y - supportTopY;
      const bounceHeight = newPos.y - supportTopY;
      const effectiveWindow = Math.max(0.05, Math.min(rawDelta > 0 ? rawDelta : 0.05, 0.25));
      const tDown = Math.max(0, distToSupport) / Math.max(4.0, Math.abs(sim.simVelY) + 1.5);
      const tUp = Math.max(0, bounceHeight) / JUMP_IMPULSE;

      if (distToSupport >= -0.08 && distToSupport <= 1.15 && bounceHeight <= 1.75 && (tDown + tUp) <= effectiveWindow + 0.07) {
        player.lastGroundY = supportTopY;
        player.airTicks = 1;
        player.airSim = {
          isAirborne: true,
          airStartGroundY: supportTopY,
          simY: newPos.y,
          simVelY: Math.min(JUMP_IMPULSE, Math.max(4.0, Math.sqrt(Math.max(0, JUMP_IMPULSE * JUMP_IMPULSE - 2 * GRAVITY * Math.max(0, bounceHeight))))),
          airCeilingY: supportTopY + 1.85,
          forcedFallActive: false,
        };
        return null;
      }
    }
  }

  const effectiveStepDt =
    (!sim.forcedFallActive && ((isLagSpike && rawDelta > 0.14) || (stepDt > 0.06 && (player.airTicks || 0) <= 14)))
      ? 0.055
      : stepDt;
  sim.simVelY = Math.max(TERMINAL_VEL_Y, sim.simVelY - GRAVITY * effectiveStepDt);
  sim.simY = sim.simY + sim.simVelY * effectiveStepDt;

  const dY = newPos.y - prevPos.y;

  // Ratchet ceiling strictly downward once in gravity fall phase (never climbs back up in midair)
  if (sim.simVelY <= 0 && newPos.y <= sim.airCeilingY + 0.12 && !(isLagSpike && !sim.forcedFallActive && (player.airTicks || 0) <= 12)) {
    const tightened = Math.max(newPos.y + 0.08, sim.simY + 0.08);
    sim.airCeilingY = Math.min(sim.airCeilingY, tightened);
  }
  if (newPos.y < sim.simY && !sim.forcedFallActive) {
    sim.simY = newPos.y;
  }

  // Pure physical state evaluation (independent of air duration / airTicks):
  // 1) Trying to return upward after peak or after a forced fall
  const climbingAboveCeiling =
    (sim.simVelY <= -0.5 || sim.forcedFallActive) &&
    (newPos.y > sim.airCeilingY + 0.14 || (dY > 0.05 && sim.simVelY < -0.5));

  // 2) Hovering / resisting downward gravity acceleration in the air
  const hoveringAboveGravity =
    sim.simVelY < -1.8 &&
    newPos.y > sim.simY + 0.72 &&
    dY >= -0.05;

  // 3) Already under forced fall and refusing to descend
  const refusingForcedFall =
    sim.forcedFallActive &&
    sim.simVelY < -3.0 &&
    newPos.y > prevPos.y - 0.05;

  if (climbingAboveCeiling || hoveringAboveGravity || refusingForcedFall) {
    if (isLagSpike && !sim.forcedFallActive && (player.airTicks || 0) <= 12 && dY <= 0.65) {
      sim.simY = Math.min(Math.max(sim.simY, newPos.y - 0.1), sim.airCeilingY);
      return null;
    }
    const forcedPos = computeForcedFallPos(player, prevPos, stepDt, roomBlocks);
    player.lastIllegalFlySpot = { x: newPos.x, y: newPos.y, z: newPos.z, timestamp: now };

    const reasonLabel = climbingAboveCeiling || refusingForcedFall
      ? 'Tentativa de retorno/subida no ar sem apoio'
      : 'Resistência à gravidade em queda livre';

    return {
      allowed: false,
      setbackPos: forcedPos,
      violation: buildRichViolation(
        player,
        'FLY',
        'Air Gravity Simulation / Forced Fall',
        4.0,
        `${reasonLabel} (y=${newPos.y.toFixed(2)}, simY=${sim.simY.toFixed(2)}, teto=${sim.airCeilingY.toFixed(2)}, forcado=${forcedPos.y.toFixed(2)})`,
        newPos,
        now,
        roomBlocks,
        'server/anticheat/airGravitySimulator.ts',
        'ERR_AIR_GRAVITY_VIOLATION',
        'O servidor simulou a queda gravitacional no ar e forçou a descida impedindo retorno para cima.'
      ),
    };
  }

  return null;
}
