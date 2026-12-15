import * as THREE from 'three';
import { GameEngine } from '../gameEngine';
import { isRayBlockedByVoxels } from './espManager';

const EYE_HEIGHT = 1.62;
const SNEAK_EYE_HEIGHT = 1.48;
const TARGET_AIM_HEIGHT = 1.24;
const STICKY_COMBAT_WINDOW_MS = 1500;
const ATTACK_PULSE_WINDOW_MS = 190;
const PENDING_ATTACK_WINDOW_MS = 150;
const MANUAL_LOOK_GRACE_MS = 75;
const PASSIVE_CLOSE_RANGE = 6.5;

function wrapAngleDiff(target: number, current: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class AimbotManager {
  public aimbotEnabled = false;
  public fov = 90; // Ângulo total de visão em graus (15° a 360°)
  public maxDistance = 64; // Alcance estendido para toda a arena/partida

  private isAttackHeld = false;
  private stickyUntil = 0;
  private attackPulseUntil = 0;
  private pendingAttackUntil = 0;
  private manualLookGraceUntil = 0;

  // Vetores pré-alocados para zero pressão de GC por frame (celular e PC)
  private readonly scratchEye = new THREE.Vector3();
  private readonly scratchTarget = new THREE.Vector3();
  private readonly scratchToTarget = new THREE.Vector3();
  private readonly scratchLookDir = new THREE.Vector3();
  private readonly scratchQuatY = new THREE.Quaternion();
  private readonly scratchQuatX = new THREE.Quaternion();
  private readonly axisY = new THREE.Vector3(0, 1, 0);
  private readonly axisX = new THREE.Vector3(1, 0, 0);

  public reset(): void {
    this.isAttackHeld = false;
    this.stickyUntil = 0;
    this.attackPulseUntil = 0;
    this.pendingAttackUntil = 0;
    this.manualLookGraceUntil = 0;
  }

  public setAttackHeld(held: boolean): void {
    this.isAttackHeld = held;
    if (!held) {
      this.pendingAttackUntil = 0;
    }
  }

  public notifyManualLook(deltaX: number, deltaY: number): void {
    if (!this.aimbotEnabled) return;
    // Ignora micro-tremores do dedo no celular / mouse; apenas movimentos intencionais suavizam o pull
    if (Math.hypot(deltaX, deltaY) > 22) {
      this.manualLookGraceUntil = performance.now() + MANUAL_LOOK_GRACE_MS;
    }
  }

  private getEyeY(engine: GameEngine): number {
    return engine.player.position.y + (engine.player.isSneaking ? SNEAK_EYE_HEIGHT : EYE_HEIGHT);
  }

  private fillEyePos(engine: GameEngine, out: THREE.Vector3): THREE.Vector3 {
    return out.set(engine.player.position.x, this.getEyeY(engine), engine.player.position.z);
  }

  public getTargetPosition(engine: GameEngine): THREE.Vector3 | null {
    const pos = this.resolveTargetInto(engine, this.scratchTarget);
    return pos ? pos.clone() : null;
  }

  private resolveTargetInto(engine: GameEngine, out: THREE.Vector3): THREE.Vector3 | null {
    if (engine.state !== 'match' || engine.match.isRespawning || engine.player.isFreeCamEnabled) {
      return null;
    }

    const eyePos = this.fillEyePos(engine, this.scratchEye);
    let hasTarget = false;

    if (engine.bot) {
      if (!engine.bot.isAlive) return null;
      out.set(engine.bot.position.x, engine.bot.position.y + TARGET_AIM_HEIGHT, engine.bot.position.z);
      hasTarget = true;
    } else if (engine.opponentMesh) {
      if (!engine.opponentAlive) return null;
      if (engine.esp?.antiEspEnabled && !engine.opponentMesh.visible) return null;
      engine.opponentMesh.getWorldPosition(out);
      if (out.y < -50) return null;
      out.y += TARGET_AIM_HEIGHT;
      hasTarget = true;
    }

    if (!hasTarget) return null;

    // Se o Anti-ESP estiver ativo e o oponente estiver ocluso, o Aimbot é impedido de obter coordenadas
    if (engine.esp && engine.esp.antiEspEnabled && engine.esp.currentStatus === 'occluded') {
      return null;
    }

    // Validação física de oclusão por voxels no mundo (impossível de burlar através de paredes)
    if (isRayBlockedByVoxels(eyePos, out, engine.world)) {
      return null;
    }

    return out;
  }

  private computeAngleAndDist(
    engine: GameEngine,
    targetPos: THREE.Vector3
  ): { angleDeg: number; dist: number; targetYaw: number; targetPitch: number } | null {
    const eyePos = this.fillEyePos(engine, this.scratchEye);
    const dx = targetPos.x - eyePos.x;
    const dy = targetPos.y - eyePos.y;
    const dz = targetPos.z - eyePos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > this.maxDistance || dist < 0.1) return null;

    this.scratchToTarget.set(dx / dist, dy / dist, dz / dist);
    const yaw = engine.player.yaw;
    const pitch = engine.player.pitch;
    const cosPitch = Math.cos(pitch);
    this.scratchLookDir.set(
      -Math.sin(yaw) * cosPitch,
      Math.sin(pitch),
      -Math.cos(yaw) * cosPitch
    );

    const dot = Math.min(Math.max(this.scratchLookDir.dot(this.scratchToTarget), -1), 1);
    const angleDeg = THREE.MathUtils.radToDeg(Math.acos(dot));
    const targetYaw = Math.atan2(-dx, -dz);
    const distH = Math.hypot(dx, dz);
    const targetPitch = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, Math.atan2(dy, distH)));

    return { angleDeg, dist, targetYaw, targetPitch };
  }

  public isTargetInFov(engine: GameEngine, targetPos: THREE.Vector3): boolean {
    const metrics = this.computeAngleAndDist(engine, targetPos);
    if (!metrics) return false;
    const eyePos = this.fillEyePos(engine, this.scratchEye);
    if (isRayBlockedByVoxels(eyePos, targetPos, engine.world)) {
      return false;
    }
    return metrics.angleDeg <= this.fov / 2;
  }

  public isLockingMeleeTarget(engine: GameEngine): boolean {
    if (!this.aimbotEnabled) return false;
    const targetPos = this.resolveTargetInto(engine, this.scratchTarget);
    if (!targetPos) return false;
    const metrics = this.computeAngleAndDist(engine, targetPos);
    if (!metrics) return false;
    return metrics.angleDeg <= this.fov / 2 && metrics.dist <= 4.55;
  }

  private applySmoothStep(
    engine: GameEngine,
    targetYaw: number,
    targetPitch: number,
    alpha: number,
    syncCameraNow = false
  ): void {
    const clampedAlpha = Math.max(0, Math.min(1, alpha));
    const yawDiff = wrapAngleDiff(targetYaw, engine.player.yaw);
    const pitchDiff = targetPitch - engine.player.pitch;

    if (Math.abs(yawDiff) < 0.0004 && Math.abs(pitchDiff) < 0.0004) {
      return;
    }

    engine.player.yaw += yawDiff * clampedAlpha;
    engine.player.pitch = Math.max(
      -Math.PI / 2.05,
      Math.min(Math.PI / 2.05, engine.player.pitch + pitchDiff * clampedAlpha)
    );
    engine.player.onLookUpdate?.(engine.player.yaw, engine.player.pitch);

    if (syncCameraNow) {
      const eyePos = this.fillEyePos(engine, this.scratchEye);
      this.scratchQuatY.setFromAxisAngle(this.axisY, engine.player.yaw);
      this.scratchQuatX.setFromAxisAngle(this.axisX, engine.player.pitch);
      engine.camera.position.copy(eyePos);
      engine.camera.quaternion.copy(this.scratchQuatY).multiply(this.scratchQuatX);
      engine.camera.updateMatrixWorld(true);
    }
  }

  /**
   * Sistema por ataque (PC clique/segurar/L e Celular toque/segurar):
   * Ativa o pulso fluido em direção ao alvo e mantém a mira grudada entre ataques.
   */
  public onAttackPulse(engine: GameEngine, queueAttackIfNeeded = false): boolean {
    if (!this.aimbotEnabled) return false;
    const targetPos = this.resolveTargetInto(engine, this.scratchTarget);
    if (!targetPos) return false;
    const metrics = this.computeAngleAndDist(engine, targetPos);
    if (!metrics || metrics.angleDeg > this.fov / 2) return false;

    const now = performance.now();
    this.stickyUntil = now + STICKY_COMBAT_WINDOW_MS;
    this.attackPulseUntil = now + ATTACK_PULSE_WINDOW_MS;

    // Suavização fluida inicial no momento do ataque (sem teleporte duro em 1 frame)
    const initialBlend = metrics.angleDeg <= 7 ? 0.85 : metrics.angleDeg <= 22 ? 0.52 : 0.36;
    this.applySmoothStep(engine, metrics.targetYaw, metrics.targetPitch, initialBlend, true);

    if (queueAttackIfNeeded && metrics.dist <= 4.55) {
      this.pendingAttackUntil = now + PENDING_ATTACK_WINDOW_MS;
    }

    return true;
  }

  public update(delta: number, engine: GameEngine): void {
    if (
      !this.aimbotEnabled ||
      engine.state !== 'match' ||
      engine.match.isRespawning ||
      engine.player.isFreeCamEnabled
    ) {
      if (this.stickyUntil > 0 || this.pendingAttackUntil > 0) {
        this.stickyUntil = 0;
        this.attackPulseUntil = 0;
        this.pendingAttackUntil = 0;
      }
      return;
    }

    const now = performance.now();
    const targetPos = this.resolveTargetInto(engine, this.scratchTarget);
    if (!targetPos) {
      this.pendingAttackUntil = 0;
      return;
    }

    const metrics = this.computeAngleAndDist(engine, targetPos);
    if (!metrics || metrics.angleDeg > this.fov / 2) {
      this.pendingAttackUntil = 0;
      return;
    }

    const isPulseActive = now < this.attackPulseUntil;
    const isCombatEngaged =
      this.isAttackHeld ||
      engine.player.isHoldingLKey ||
      now < this.stickyUntil ||
      isPulseActive;

    const isPassiveCloseAssist =
      metrics.dist <= PASSIVE_CLOSE_RANGE &&
      metrics.angleDeg <= Math.min(this.fov * 0.5, 42);

    if (!isCombatEngaged && !isPassiveCloseAssist) {
      return;
    }

    const dt = Math.min(Math.max(delta, 0.001), 0.05);
    const closeBoost = metrics.dist < 3.5 ? 1.25 : 1.0;
    let followSpeed = isPulseActive
      ? 26.0 * closeBoost
      : isCombatEngaged
        ? 17.5 * closeBoost
        : 9.5;

    // Quando o jogador arrasta propositalmente o dedo/mouse, suaviza o pull para não travar a câmera
    if (now < this.manualLookGraceUntil && !isPulseActive) {
      followSpeed *= 0.45;
    }

    const alpha = 1 - Math.exp(-followSpeed * dt);
    this.applySmoothStep(engine, metrics.targetYaw, metrics.targetPitch, alpha, false);

    // Se um ataque foi iniciado enquanto a mira ainda estava deslizando até o alvo, dispara assim que alinhar
    if (now < this.pendingAttackUntil) {
      const updated = this.computeAngleAndDist(engine, targetPos);
      if (updated && updated.angleDeg <= 8.0 && updated.dist <= 4.45) {
        const eyePos = this.fillEyePos(engine, this.scratchEye);
        this.scratchQuatY.setFromAxisAngle(this.axisY, engine.player.yaw);
        this.scratchQuatX.setFromAxisAngle(this.axisX, engine.player.pitch);
        engine.camera.position.copy(eyePos);
        engine.camera.quaternion.copy(this.scratchQuatY).multiply(this.scratchQuatX);
        engine.camera.updateMatrixWorld(true);
        const didHit = engine.interaction.tryAimedCombatAttack();
        if (didHit || updated.angleDeg <= 2.5) {
          this.pendingAttackUntil = 0;
        }
      }
    }
  }

  public triggerAimbot(engine: GameEngine, executeAttack = true): boolean {
    if (!this.aimbotEnabled) return false;
    const locked = this.onAttackPulse(engine, executeAttack);
    if (!locked) return false;

    if (executeAttack) {
      const hitImmediate = engine.interaction.handleAttackOrBreak();
      if (hitImmediate) {
        this.pendingAttackUntil = 0;
      }
    }
    return true;
  }
}
