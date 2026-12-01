import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { resolvePlayerMovement } from './voxelCollision';
import { computePlayerVelocity } from './playerMovementMath';
import { hasCenterGroundSupport, hasGroundUnderSneak } from './sneakPhysics';

export class PlayerController {
  public camera: THREE.PerspectiveCamera;
  public position = new THREE.Vector3(0, 12, 0);
  public velocity = new THREE.Vector3(0, 0, 0);
  public isGrounded = false;
  public isSneaking = false;
  public yaw = 0;
  public pitch = 0;
  public speed = 6.2;
  public mouseSensitivity = 1.0;
  public isMoving = false;
  public zLimit: number | null = null; // barreira: |z| máximo (só na partida)

  // Anti-Cheat Test Controls (Fly & Speed)
  public isFlyEnabled = false;
  public isSpeedEnabled = false;
  public speedMultiplier = 2.5;
  public isHoldingLKey = false;

  // Visual FreeCam state
  public isFreeCamEnabled = false;
  public freeCamPosition = new THREE.Vector3();
  public freeCamVelocity = new THREE.Vector3();
  public freeCamYaw = 0;
  public freeCamPitch = 0;
  public freeCamSpeed = 12.0;

  public keys = { forward: false, backward: false, left: false, right: false, jump: false, sneak: false, flyKey: false };
  public mobileMove = { x: 0, y: 0 };
  public mobileSneak = false;
  public isMobileDevice = false;
  private mobileEdgeHoldStart = 0;
  private mobileEdgeBroken = false;
  private mobileEdgeDisableUntil = 0;
  private serverEdgeBroken = false;
  public hurtTiltTimer = 0;
  public hurtTiltDir = 1;
  private currentEyeOffset = 1.62;
  public onLookUpdate?: (yaw: number, pitch: number) => void;
  public onTeleport?: (pos: THREE.Vector3) => void;
  public onKnockback?: () => void;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  public setFreeCam(enabled: boolean) {
    if (enabled === this.isFreeCamEnabled) return;
    if (enabled) {
      const eyeOffset = this.isSneaking ? 1.48 : 1.62;
      this.freeCamPosition.set(this.position.x, this.position.y + eyeOffset, this.position.z);
      this.freeCamVelocity.set(0, 0, 0);
      this.freeCamYaw = this.yaw;
      this.freeCamPitch = this.pitch;
      this.isFreeCamEnabled = true;
    } else {
      this.isFreeCamEnabled = false;
      this.freeCamVelocity.set(0, 0, 0);
      const eyeOffset = (this.isSneaking && !this.isFlyEnabled) ? 1.48 : 1.62;
      this.currentEyeOffset = eyeOffset;
      this.camera.position.set(this.position.x, this.position.y + eyeOffset, this.position.z);
      const quatY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
      const quatX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
      this.camera.quaternion.copy(quatY).multiply(quatX);
    }
  }

  public toggleFreeCam(): boolean {
    this.setFreeCam(!this.isFreeCamEnabled);
    return this.isFreeCamEnabled;
  }

  public handleMouseMove(movementX: number, movementY: number, sensitivity = 0.0024) {
    const sens = sensitivity * this.mouseSensitivity;
    if (this.isFreeCamEnabled) {
      this.freeCamYaw -= movementX * sens;
      this.freeCamPitch -= movementY * sens;
      this.freeCamPitch = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, this.freeCamPitch));
      return;
    }
    this.yaw -= movementX * sens;
    this.pitch -= movementY * sens;
    this.pitch = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, this.pitch));
    this.onLookUpdate?.(this.yaw, this.pitch);
  }

  public setMoveInput(x: number, y: number) {
    this.mobileMove.x = x;
    this.mobileMove.y = y;
  }

  public setJump(jumping: boolean) {
    this.keys.jump = jumping;
  }

  public setSneak(sneaking: boolean) {
    this.mobileSneak = sneaking;
  }

  public clearInputs() {
    this.keys.forward = false;
    this.keys.backward = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.jump = false;
    this.keys.sneak = false;
    this.keys.flyKey = false;
    this.mobileMove.x = 0;
    this.mobileMove.y = 0;
    this.mobileSneak = false;
    this.mobileEdgeHoldStart = 0;
    this.mobileEdgeBroken = false;
    this.serverEdgeBroken = false;
    this.velocity.set(0, 0, 0);
  }

  public breakMobileEdgeSafety(durationMs = 1000) {
    this.mobileEdgeBroken = true;
    this.serverEdgeBroken = true;
    this.mobileEdgeHoldStart = 0;
    this.mobileEdgeDisableUntil = Math.max(this.mobileEdgeDisableUntil, performance.now() + durationMs);
  }

  public applyServerEdgeState(active: boolean, broken: boolean, reason?: string) {
    if (broken || reason === 'damage' || reason === 'timeout') {
      this.serverEdgeBroken = true;
      this.mobileEdgeBroken = true;
      this.mobileEdgeHoldStart = 0;
      if (reason === 'damage') {
        this.mobileEdgeDisableUntil = Math.max(this.mobileEdgeDisableUntil, performance.now() + 1000);
      }
    } else if (active) {
      this.serverEdgeBroken = false;
      this.mobileEdgeBroken = false;
    } else {
      this.serverEdgeBroken = false;
    }
  }

  public applyTouchLook(deltaX: number, deltaY: number, sensitivity = 0.0035) {
    const sens = sensitivity * this.mouseSensitivity;
    if (this.isFreeCamEnabled) {
      this.freeCamYaw -= deltaX * sens;
      this.freeCamPitch -= deltaY * sens;
      this.freeCamPitch = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, this.freeCamPitch));
      return;
    }
    this.yaw -= deltaX * sens;
    this.pitch -= deltaY * sens;
    this.pitch = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, this.pitch));
    this.onLookUpdate?.(this.yaw, this.pitch);
  }

  public teleport(pos: THREE.Vector3, yaw = 0, pitch = 0) {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.currentEyeOffset = 1.62;
    this.mobileEdgeHoldStart = 0;
    this.mobileEdgeBroken = false;
    this.serverEdgeBroken = false;
    this.mobileEdgeDisableUntil = 0;
    this.yaw = yaw;
    this.pitch = pitch;
    this.onLookUpdate?.(this.yaw, this.pitch);
    this.onTeleport?.(pos);
  }

  public applyKnockback(dir: THREE.Vector3, force = 8) {
    this.breakMobileEdgeSafety(1000);
    const hLen = Math.hypot(dir.x, dir.z);
    const nx = hLen > 0.001 ? dir.x / hLen : 0;
    const nz = hLen > 0.001 ? dir.z / hLen : 0;
    this.velocity.x = this.velocity.x * 0.3 + nx * force;
    this.velocity.z = this.velocity.z * 0.3 + nz * force;
    this.velocity.y = Math.max(this.velocity.y, 4.8);
    this.isGrounded = false;
    this.hurtTiltTimer = 0.28;
    this.hurtTiltDir = this.hurtTiltDir > 0 ? -1 : 1;
    this.onKnockback?.();
  }

  public update(delta: number, world: VoxelWorld, isSpectating = false) {
    const dt = Math.min(delta, 0.05);
    if (this.hurtTiltTimer > 0) {
      this.hurtTiltTimer = Math.max(0, this.hurtTiltTimer - dt);
    }

    if (isSpectating) {
      const moveDir = new THREE.Vector3();
      if (this.keys.forward) moveDir.z -= 1;
      if (this.keys.backward) moveDir.z += 1;
      if (this.keys.left) moveDir.x -= 1;
      if (this.keys.right) moveDir.x += 1;
      if (this.mobileMove.x !== 0 || this.mobileMove.y !== 0) {
        moveDir.x = this.mobileMove.x;
        moveDir.z = this.mobileMove.y;
      }
      const isMoving = moveDir.lengthSq() > 0.001;
      if (isMoving) moveDir.normalize();

      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const wishDir = forward.multiplyScalar(-moveDir.z).add(right.multiplyScalar(moveDir.x));
      const specSpeed = 9.5;
      let targetVy = 0;
      if (this.keys.jump) targetVy = 8.0;
      else if (this.keys.sneak || this.mobileSneak) targetVy = -8.0;

      const damp = Math.min(1, dt * 14);
      this.velocity.x += (wishDir.x * specSpeed - this.velocity.x) * damp;
      this.velocity.y += (targetVy - this.velocity.y) * damp;
      this.velocity.z += (wishDir.z * specSpeed - this.velocity.z) * damp;

      this.isMoving = isMoving;
      this.isSneaking = false;
      this.isGrounded = false;

      resolvePlayerMovement(this.position, this.velocity, dt, 0.28, 1.7, world, false, false);
      this.isGrounded = false;
      this.position.x = Math.max(-45, Math.min(45, this.position.x));
      this.position.y = Math.max(2, Math.min(42, this.position.y));
      if (this.zLimit !== null) {
        this.position.z = Math.max(-this.zLimit, Math.min(this.zLimit, this.position.z));
      }

      this.camera.position.set(this.position.x, this.position.y + 1.62, this.position.z);
      const quatY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
      const quatX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
      this.camera.quaternion.copy(quatY).multiply(quatX);
      return;
    }

    const bodyKeys = this.isFreeCamEnabled
      ? { forward: false, backward: false, left: false, right: false, jump: false, sneak: false, flyKey: false }
      : { ...this.keys, sneak: this.keys.sneak || this.mobileSneak };
    const bodyMobile = this.isFreeCamEnabled ? { x: 0, y: 0 } : this.mobileMove;

    const { isMoving, isSneaking, isFlying, isGrounded } = computePlayerVelocity({
      keys: bodyKeys,
      mobileMove: bodyMobile,
      yaw: this.yaw,
      pitch: this.pitch,
      speed: this.speed,
      isFlyEnabled: this.isFreeCamEnabled ? false : this.isFlyEnabled,
      isSpeedEnabled: this.isSpeedEnabled,
      speedMultiplier: this.speedMultiplier,
      isHoldingLKey: this.isFreeCamEnabled ? false : this.isHoldingLKey,
      velocity: this.velocity,
      isGrounded: this.isGrounded,
      dt,
    });

    this.isMoving = isMoving;
    this.isSneaking = isSneaking;
    this.isGrounded = isGrounded;

    let useMobileEdgeSafety = false;
    const nowMs = performance.now();
    if (
      this.isMobileDevice &&
      !this.isFreeCamEnabled &&
      !isFlying &&
      this.isGrounded &&
      !this.isSneaking &&
      !bodyKeys.jump &&
      nowMs >= this.mobileEdgeDisableUntil
    ) {
      const hasCenter = hasCenterGroundSupport(this.position.x, this.position.y, this.position.z, world);
      const nextX = this.position.x + this.velocity.x * dt;
      const nextZ = this.position.z + this.velocity.z * dt;
      const wouldStepOff = !hasGroundUnderSneak(nextX, this.position.y, nextZ, world);

      if (hasCenter && !wouldStepOff) {
        this.mobileEdgeHoldStart = 0;
        this.mobileEdgeBroken = false;
        this.serverEdgeBroken = false;
      } else if (!this.mobileEdgeBroken && !this.serverEdgeBroken) {
        if (this.mobileEdgeHoldStart === 0) {
          this.mobileEdgeHoldStart = nowMs;
        }
        if (nowMs - this.mobileEdgeHoldStart >= 1500) {
          this.mobileEdgeBroken = true;
          this.mobileEdgeHoldStart = 0;
          if (!hasCenter && Math.hypot(this.velocity.x, this.velocity.z) < 0.9) {
            const bx = Math.round(this.position.x);
            const bz = Math.round(this.position.z);
            const dx = this.position.x - bx;
            const dz = this.position.z - bz;
            if (Math.abs(dx) >= Math.abs(dz)) this.velocity.x += (dx >= 0 ? 1 : -1) * 3.0;
            else this.velocity.z += (dz >= 0 ? 1 : -1) * 3.0;
          }
        } else {
          useMobileEdgeSafety = true;
        }
      }
    } else if (!this.isGrounded || isFlying) {
      this.mobileEdgeHoldStart = 0;
    }

    const collision = resolvePlayerMovement(
      this.position,
      this.velocity,
      dt,
      0.28,
      1.7,
      world,
      (this.isSneaking && !isFlying) || useMobileEdgeSafety,
      this.isGrounded
    );
    this.isGrounded = isFlying ? false : collision.isGrounded;
    if (this.zLimit !== null) {
      if (this.position.z > this.zLimit) { this.position.z = this.zLimit; if (this.velocity.z > 0) this.velocity.z = 0; }
      else if (this.position.z < -this.zLimit) { this.position.z = -this.zLimit; if (this.velocity.z < 0) this.velocity.z = 0; }
    }

    if (this.isFreeCamEnabled) {
      const moveDir = new THREE.Vector3();
      if (this.keys.forward) moveDir.z -= 1;
      if (this.keys.backward) moveDir.z += 1;
      if (this.keys.left) moveDir.x -= 1;
      if (this.keys.right) moveDir.x += 1;

      if (this.mobileMove.x !== 0 || this.mobileMove.y !== 0) {
        moveDir.x = this.mobileMove.x;
        moveDir.z = this.mobileMove.y;
      }

      if (moveDir.lengthSq() > 0.001) moveDir.normalize();

      const forward = new THREE.Vector3(-Math.sin(this.freeCamYaw), 0, -Math.cos(this.freeCamYaw));
      const right = new THREE.Vector3(Math.cos(this.freeCamYaw), 0, -Math.sin(this.freeCamYaw));
      const wishDir = forward.multiplyScalar(-moveDir.z).add(right.multiplyScalar(moveDir.x));

      const activeSpeed = this.isSpeedEnabled ? this.freeCamSpeed * Math.max(1, this.speedMultiplier * 0.6) : this.freeCamSpeed;
      let targetVy = 0;
      if (this.keys.jump) targetVy += activeSpeed;
      if (this.keys.sneak) targetVy -= activeSpeed;

      const damp = Math.min(1, dt * 14);
      this.freeCamVelocity.x += (wishDir.x * activeSpeed - this.freeCamVelocity.x) * damp;
      this.freeCamVelocity.y += (targetVy - this.freeCamVelocity.y) * damp;
      this.freeCamVelocity.z += (wishDir.z * activeSpeed - this.freeCamVelocity.z) * damp;

      this.freeCamPosition.addScaledVector(this.freeCamVelocity, dt);
      this.freeCamPosition.y = Math.max(-30, Math.min(80, this.freeCamPosition.y));

      this.camera.position.copy(this.freeCamPosition);
      const quatY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.freeCamYaw);
      const quatX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.freeCamPitch);
      this.camera.quaternion.copy(quatY).multiply(quatX);
      return;
    }

    const targetEyeOffset = (this.isSneaking && !isFlying) ? 1.48 : 1.62;
    const eyeDamp = 1 - Math.exp(-dt * 18);
    this.currentEyeOffset += (targetEyeOffset - this.currentEyeOffset) * eyeDamp;
    this.camera.position.set(this.position.x, this.position.y + this.currentEyeOffset, this.position.z);
    const quatY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const quatX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
    this.camera.quaternion.copy(quatY).multiply(quatX);
    if (this.hurtTiltTimer > 0) {
      const tiltAngle = Math.sin((this.hurtTiltTimer / 0.28) * Math.PI) * 0.14 * this.hurtTiltDir;
      const quatZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tiltAngle);
      this.camera.quaternion.multiply(quatZ);
    }
  }
}
