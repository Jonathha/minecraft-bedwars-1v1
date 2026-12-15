import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockPlacePacket } from './types';
import { RotationAnalytics } from './rotationAnalytics';
import { RateLimiter } from './rateLimiter';
import { ViolationManager, ViolationCallback } from './violationManager';
import { MovementLogger } from './movementLogger';
import { PlayerController } from '../player/playerController';
import { evaluateBlockPlacementCheck } from './placementEvaluator';
import { isRayBlockedByVoxels } from './espManager';

export class AntiCheatEngine {
  private rotationAnalytics = new RotationAnalytics();
  private rateLimiter = new RateLimiter();
  private violationManager: ViolationManager;
  public movementLogger = new MovementLogger();

  constructor(callbacks: ViolationCallback = {}) {
    this.violationManager = new ViolationManager(callbacks);
  }

  public setCallbacks(callbacks: ViolationCallback): void {
    this.violationManager.setCallbacks(callbacks);
  }

  public trackPlayerRotation(yaw: number, pitch: number): void {
    this.rotationAnalytics.recordSample(yaw, pitch);
  }

  public update(delta: number, player?: PlayerController, _world?: VoxelWorld): void {
    this.violationManager.update(delta);
    if (player) {
      this.movementLogger.update(delta, player);
    }
  }

  public triggerDirectViolation(reason: string, weight = 4.0): void {
    this.violationManager.addViolation({
      module: 'scaffold_rotation',
      weight: weight,
      details: reason,
    });
  }

  public triggerCombatViolation(reason: string, weight = 4.5): void {
    this.violationManager.addViolation({
      module: 'combat_wall_hit',
      weight: weight,
      details: reason,
    });
  }

  public checkAttackRotation(): { isRobotic: boolean; score: number; reason: string } {
    return this.rotationAnalytics.checkRoboticRotation();
  }

  public evaluateCombatAttack(
    eyePos: THREE.Vector3,
    targetPoint: THREE.Vector3,
    distance: number,
    world: VoxelWorld,
    isTargetVisible = true
  ): { allowed: boolean; reason?: string } {
    if (distance > 3.85) {
      return { allowed: false, reason: 'Alvo fora de alcance' };
    }

    if (!isTargetVisible) {
      return { allowed: false, reason: 'Alvo ocluso por Anti-ESP' };
    }

    if (isRayBlockedByVoxels(eyePos, targetPoint, world)) {
      return { allowed: false, reason: 'Ataque bloqueado por parede' };
    }

    return { allowed: true };
  }

  public evaluatePlacement(
    packet: BlockPlacePacket,
    world: VoxelWorld,
    isVisual = false,
    arenaBounds?: { barrierZ?: number; barrierX?: number | null }
  ): boolean {
    return evaluateBlockPlacementCheck(
      packet,
      world,
      isVisual,
      this.rotationAnalytics,
      this.rateLimiter,
      this.violationManager,
      this.movementLogger,
      arenaBounds
    );
  }

  public getViolationLevel(): number {
    return this.violationManager.getScore();
  }

  public notifyTeleport(_pos: THREE.Vector3): void {
    // Movement setback/teleport tracking is handled exclusively on the server
  }

  public notifyKnockback(_durationMs = 950): void {
    // Movement knockback tolerance is handled exclusively on the server
  }

  public reset(): void {
    this.rotationAnalytics.reset();
    this.rateLimiter.reset();
    this.violationManager.reset();
    this.movementLogger.clearLogs();
  }
}
