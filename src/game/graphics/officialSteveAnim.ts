import * as THREE from 'three';
import { CharacterMesh, CharacterAnimState } from './characterModel';

function applyHurtTint(model: CharacterMesh, active: boolean): void {
  const parts: THREE.Object3D[] = [
    model.head,
    model.body,
    model.leftArm,
    model.rightArm,
    model.leftLeg,
    model.rightLeg,
  ];
  for (const part of parts) {
    part.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj.userData.skipHurtTint) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshStandardMaterial) {
          if (active) {
            mat.color.setRGB(1, 0.45, 0.45);
            mat.emissive.setHex(0x881111);
          } else {
            mat.color.setRGB(1, 1, 1);
            mat.emissive.setHex(0x000000);
          }
        }
      }
    });
  }
}

/**
 * Handles authentic Minecraft player animations:
 * - Walking limb swings (legs & arms alternating in anti-phase)
 * - Sneak crouch posture
 * - Held-item arm posture & right-arm combat/interaction swing
 * - Red hurt flash & sideways knock tilt
 * - Spawn protection shield aura rotation
 */
export function updateSteveAnimation(
  model: CharacterMesh,
  time: number,
  isMoving: boolean,
  speed = 8,
  animState?: CharacterAnimState
): void {
  const swingProgress = animState?.swingProgress ?? 0;
  const hurtProgress = animState?.hurtProgress ?? 0;
  const isSneaking = Boolean(animState?.isSneaking);
  const headPitch = animState?.headPitch;
  const shieldActive = Boolean(animState?.shieldActive);

  // Authentic Minecraft crouch posture
  if (isSneaking) {
    model.body.rotation.x = 0.45;
    model.body.position.set(0, 1.0, 0.12);
    model.head.position.set(0, 1.35, 0.24);
    model.leftArm.position.set(0.375, 1.35, 0.18);
    model.rightArm.position.set(-0.375, 1.35, 0.18);
    model.leftLeg.position.set(0.125, 0.68, 0.04);
    model.rightLeg.position.set(-0.125, 0.68, 0.04);
    model.nameTag.position.y = 2.05;
    model.nameTag.material.opacity = 0.55;
  } else {
    model.body.rotation.x = 0;
    model.body.position.set(0, 1.125, 0);
    model.head.position.set(0, 1.5, 0);
    model.leftArm.position.set(0.375, 1.5, 0);
    model.rightArm.position.set(-0.375, 1.5, 0);
    model.leftLeg.position.set(0.125, 0.75, 0);
    model.rightLeg.position.set(-0.125, 0.75, 0);
    model.nameTag.position.y = 2.25;
    model.nameTag.material.opacity = 1.0;
  }

  const heldOffset = model.hasHeldItem ? -0.25 : 0;

  if (isMoving) {
    const swing = Math.sin(time * speed) * 0.65;
    model.leftLeg.rotation.x = swing;
    model.rightLeg.rotation.x = -swing;
    model.leftArm.rotation.x = -swing;
    model.rightArm.rotation.x = swing * (model.hasHeldItem ? 0.65 : 1) + heldOffset;

    model.leftArm.rotation.z = Math.cos(time * speed * 0.5) * 0.05 + 0.05;
    model.rightArm.rotation.z = -Math.cos(time * speed * 0.5) * 0.05 - 0.05;
    model.rightArm.rotation.y = 0;
    model.head.rotation.y = Math.sin(time * speed * 0.5) * 0.03;
  } else {
    const breath = Math.sin(time * 2) * 0.03;
    model.leftLeg.rotation.x = 0;
    model.rightLeg.rotation.x = 0;
    model.leftArm.rotation.x = breath;
    model.rightArm.rotation.x = -breath + heldOffset;
    model.leftArm.rotation.z = 0.05;
    model.rightArm.rotation.z = -0.05;
    model.rightArm.rotation.y = 0;
    model.head.rotation.y = 0;
  }

  if (typeof headPitch === 'number' && Number.isFinite(headPitch)) {
    model.head.rotation.x = Math.max(-1.4, Math.min(1.4, headPitch));
  }

  // Right-arm attack / block swing (authentic Minecraft forward-downward arc)
  if (swingProgress > 0 && swingProgress < 1) {
    const f = Math.sin(swingProgress * Math.PI);
    model.rightArm.rotation.x = -0.35 - f * 1.45;
    model.rightArm.rotation.y = f * 0.38;
    model.rightArm.rotation.z = -0.1 + f * 0.25;
    model.body.rotation.y = f * 0.22;
  } else {
    model.body.rotation.y = 0;
  }

  // Hurt tilt & red flash
  const isHurt = hurtProgress > 0 && hurtProgress < 1;
  model.rotation.order = 'YXZ';
  if (isHurt) {
    const tilt = Math.sin(hurtProgress * Math.PI) * 0.26;
    model.rotation.z = tilt;
    applyHurtTint(model, true);
    model.userData._wasHurt = true;
  } else {
    model.rotation.z = 0;
    if (model.userData._wasHurt) {
      applyHurtTint(model, false);
      model.userData._wasHurt = false;
    }
  }

  // Subtle 0.5s spawn protection shield aura around character
  if (model.shieldMesh) {
    model.shieldMesh.visible = shieldActive;
    if (shieldActive) {
      model.shieldMesh.rotation.y = time * 4.5;
    }
  }
}
