import { ServerPlayerData, CheckResult, Vector3D } from './types';
import { checkServerFootprint, findServerSupportTopY } from './groundCheck';
import { PredictionConstants } from './predictionConstants';
import { predictNextPosition } from './predictionPhysics';
import { PredictionStateManager } from './predictionStateManager';
import { checkViolations } from './predictionViolationLogic';
import { PredictionHelpers } from './predictionHelpers';
import { computeForcedFallPos } from './airGravitySimulator';

export class PredictionAntiCheat {
  public static handleRespawn(playerId: string, pos: Vector3D) {
    PredictionStateManager.handleRespawn(playerId, pos);
  }

  public static handleSetbackAck(playerId: string, pos: Vector3D, forcedVelY = 0) {
    const existing = PredictionStateManager.get(playerId);
    const now = Date.now();
    PredictionStateManager.set(playerId, {
      lastPos: { ...pos },
      lastVelocity: { x: 0, y: forcedVelY, z: 0 },
      violationCount: 0,
      lastPacketTime: now,
      respawnBypassUntil: 0,
      lastLegitGroundedPos: existing?.lastLegitGroundedPos ? { ...existing.lastLegitGroundedPos } : { ...pos },
    });
  }

  public static handleDisconnect(playerId: string) {
    PredictionStateManager.delete(playerId);
  }

  public static validateMovement(
    player: ServerPlayerData, newPos: Vector3D, yaw: number, keys?: any, 
    isGrounded?: boolean, dt?: number, clientVelocity?: Vector3D, roomBlocks?: any[]
  ): CheckResult {
    const now = Date.now();
    const state = PredictionHelpers.getOrInitState(player, clientVelocity, now);
    if (PredictionHelpers.shouldBypass(player, state, now, newPos, clientVelocity)) return { allowed: true };

    const elapsed = (now - state.lastPacketTime) / 1000;
    const isHighPing = (player.lastPing || 0) > 180;
    const isLag = elapsed > 0.14 || elapsed < 0.022 || (dt !== undefined && dt > 0.095);
    const cDt = dt && dt > 0 ? Math.min(dt, 0.1) : Math.min(elapsed, 0.1);
    const effVel = clientVelocity || PredictionHelpers.calcEffVel(newPos, state.lastPos, cDt);

    const isSneaking = Boolean(keys?.sneak);
    const hasEdgeFootprint = isSneaking || Boolean(player.edgeSafeActive);
    const hasRecentPlacedFooting = Boolean(
      player.recentPlacedBlocks?.some(b => {
        if (now - b.timestamp > 450) return false;
        const dx = Math.abs(state.lastPos.x - b.x);
        const dz = Math.abs(state.lastPos.z - b.z);
        const dy = state.lastPos.y - (b.y + 0.5);
        return dx < 0.78 && dz < 0.78 && dy >= -0.02 && dy <= 0.15;
      })
    );
    const sGrounded = checkServerFootprint(state.lastPos.x, state.lastPos.y, state.lastPos.z, roomBlocks, hasEdgeFootprint) || hasRecentPlacedFooting;
    const isNewGrounded = checkServerFootprint(newPos.x, newPos.y, newPos.z, roomBlocks, hasEdgeFootprint);

    let effectiveLastPos = state.lastPos;
    let effectiveSGrounded = sGrounded;
    let effectiveLastVel = state.lastVelocity;
    const stepDeltaY = newPos.y - state.lastPos.y;
    const stepHorizDist = Math.hypot(newPos.x - state.lastPos.x, newPos.z - state.lastPos.z);
    if (
      sGrounded &&
      !isNewGrounded &&
      (Boolean(keys?.jump) || effVel.y > 2.0) &&
      stepDeltaY > 0.25 &&
      stepHorizDist <= 0.65
    ) {
      const stepSupportTopY = findServerSupportTopY(newPos.x, state.lastPos.y + 0.62, newPos.z, roomBlocks, 0.30);
      if (
        stepSupportTopY !== null &&
        stepSupportTopY > state.lastPos.y + 0.08 &&
        stepSupportTopY <= state.lastPos.y + 0.62 &&
        newPos.y >= stepSupportTopY - 0.015
      ) {
        effectiveLastPos = { ...state.lastPos, y: stepSupportTopY };
        state.lastLegitGroundedPos = { x: newPos.x, y: stepSupportTopY, z: newPos.z };
      }
    }

    if (!sGrounded && state.lastVelocity.y < -0.5 && Boolean(keys?.jump) && (newPos.y > state.lastPos.y + 0.02 || state.lastVelocity.y < -1.5)) {
      const bounceTopY =
        findServerSupportTopY(state.lastPos.x, state.lastPos.y, state.lastPos.z, roomBlocks, 0.42) ??
        findServerSupportTopY(newPos.x, state.lastPos.y, newPos.z, roomBlocks, 0.42);
      if (bounceTopY !== null && newPos.y >= bounceTopY - 0.01) {
        const distToSupport = state.lastPos.y - bounceTopY;
        const bounceHeight = newPos.y - bounceTopY;
        const tDown = Math.max(0, distToSupport) / Math.max(4.0, Math.abs(state.lastVelocity.y) + 1.5);
        const tUp = Math.max(0, bounceHeight) / PredictionConstants.JUMP_IMPULSE;
        if (distToSupport >= -0.08 && distToSupport <= 1.15 && bounceHeight <= 1.75 && (tDown + tUp) <= Math.max(0.05, cDt) + 0.07) {
          state.lastLegitGroundedPos = { x: state.lastPos.x, y: bounceTopY, z: state.lastPos.z };
          effectiveSGrounded = true;
          effectiveLastVel = { ...state.lastVelocity, y: 0 };
        }
      }
    }

    const { predictedPos, predictedVelY } = predictNextPosition(effectiveLastPos, effectiveLastVel, cDt, effectiveSGrounded, !!keys?.jump, effVel, hasEdgeFootprint);
    const devH = Math.hypot(newPos.x - predictedPos.x, newPos.z - predictedPos.z);
    let devV = newPos.y - predictedPos.y;
    // Se o jogador estiver agachado/segurando sobre uma borda real sem pular, a altura Y permanece no plano do bloco
    if (hasEdgeFootprint && isNewGrounded && !keys?.jump && Math.abs(newPos.y - state.lastPos.y) < 0.15) {
      devV = 0;
    }
    // Degrau legítimo no chão (ex.: subir na cama de 0.5625m sem pular)
    if (sGrounded && isNewGrounded && !keys?.jump && stepDeltaY > 0 && stepDeltaY <= 0.62 && stepHorizDist <= 0.65) {
      devV = 0;
    }

    const isKB = Boolean(player.knockbackUntil && now < player.knockbackUntil);
    const v = checkViolations(newPos, state.lastPos, state.lastLegitGroundedPos.y, effectiveSGrounded || isNewGrounded, !!keys?.jump, isKB, cDt, roomBlocks, hasEdgeFootprint, predictedVelY);
    const hasViolated = devH > PredictionConstants.MAX_HORIZONTAL_DEVIATION || devV > PredictionConstants.MAX_VERTICAL_DEVIATION || 
                        v.isFloating || v.isClipping || v.isAscendingInAir || v.isPlatformUnreachable || v.isIllegalStep;

    if (hasViolated) {
      if (isLag) {
        state.violationCount = Math.max(0, state.violationCount - 0.35);
      } else {
        const gain = (v.isFloating || v.isAscendingInAir || v.isClipping) ? (isHighPing ? 0.65 : 1.0) : 0.25;
        state.violationCount += gain;
      }

      const setbackLimit = isHighPing ? 4.5 : 3.4;
      const isSevereViolation = (v.isFloating || v.isPlatformUnreachable || devV > 1.35) && state.violationCount >= (isHighPing ? 3.0 : 2.2);
      const shouldSetback = state.violationCount >= setbackLimit || isSevereViolation;

      if (shouldSetback && !isLag) {
        const res = PredictionHelpers.createViolationResult(player, newPos, devV, v.isFloating, v.isPlatformUnreachable, isLag, now, roomBlocks);
        const isAirborne = !effectiveSGrounded && !isNewGrounded;
        const targetPos = isAirborne
          ? computeForcedFallPos(player, state.lastPos, cDt, roomBlocks)
          : (state.lastLegitGroundedPos ? { ...state.lastLegitGroundedPos } : (player.lastLegitGroundedPos ? { ...player.lastLegitGroundedPos } : { ...state.lastPos }));
        res.setbackPos = targetPos;
        state.lastPos = { ...targetPos };
        state.lastVelocity = { x: 0, y: isAirborne ? (player.airSim?.simVelY ?? -5.0) : 0, z: 0 };
        state.violationCount = 0;
        state.respawnBypassUntil = 0; // Punição de anti-cheat NÃO ganha bypass de respawn
        return res;
      }
      
      state.lastPacketTime = now;
      PredictionStateManager.updateState(state, newPos, { ...effVel, y: predictedVelY }, now);
      return { allowed: true };
    }

    // Atualiza a posição de solo legítima APENAS quando o jogador está pisando em solo real do servidor
    if (sGrounded || isNewGrounded) {
      state.lastLegitGroundedPos = { ...newPos };
    }

    state.violationCount = Math.max(0, state.violationCount - 1.0); // Rápido decaimento para jogadores legítimos

    PredictionStateManager.updateState(state, newPos, { ...effVel, y: predictedVelY }, now);
    return { allowed: true };
  }
}
