import * as THREE from 'three';
import { GameEngine } from './gameEngine';
import { sounds } from './audio/soundManager';
import { updateMenuCamera, updateMenuEnvironment } from './world/menuScene';
import { ARENA_BARRIER_Z } from './world/arenaBuilder';
import { createCharacterModel } from './graphics/characterModel';

import { BlockType } from '../types/game';

const highlightRaycaster = new THREE.Raycaster();
const centerNdc = new THREE.Vector2(0, 0);

export function updateEngineFrame(engine: GameEngine, delta: number, time: number, accumulator: { value: number; uiSyncTimer: number }) {
  if (delta > 0) {
    const instantFps = 1 / delta;
    engine.network.setFps(instantFps);
  }
  if (engine.state === 'menu') {
    engine.blockHighlightMesh.visible = false;
    const damp = 1 - Math.exp(-Math.min(delta, 0.05) * 4.5);
    engine.menuPointerCurrent.x += (engine.menuPointerTarget.x - engine.menuPointerCurrent.x) * damp;
    engine.menuPointerCurrent.y += (engine.menuPointerTarget.y - engine.menuPointerCurrent.y) * damp;
    updateMenuEnvironment(engine.menuAssets, delta, time);
    updateMenuCamera(engine.camera, time, engine.menuPointerCurrent.x, engine.menuPointerCurrent.y);
  } else if (engine.state === 'lobby') {
    engine.blockHighlightMesh.visible = false;
    engine.player.zLimit = null;
    engine.player.xLimit = null;
    engine.player.update(delta, engine.world);
    engine.antiCheat.update(delta, engine.player, engine.world);
    engine.npcs.update(time, engine.player.position);
    engine.interaction.update(delta);
    engine.particles.update(delta);
    if (engine.player.position.y < -8) {
      sounds.playTeleport();
      engine.network.sendRespawn({ x: 0, y: 1, z: 8 });
      engine.player.teleport(new THREE.Vector3(0, 1, 8), Math.PI);
    }
  } else if (engine.state === 'match') {
    const isRespawning = engine.match.isRespawning;
    engine.player.zLimit = (engine.arenaLocs?.barrierZ ?? ARENA_BARRIER_Z) - 0.28;
    engine.player.xLimit = engine.arenaLocs?.barrierX != null ? engine.arenaLocs.barrierX - 0.28 : null;
    if (isRespawning) {
      engine.player.setFreeCam(false);
      engine.interaction.stopBreak();
      engine.interaction.stopPlace();
      engine.blockHighlightMesh.visible = false;
      engine.player.update(delta, engine.world, true);
    } else {
      engine.aimbot.update(delta, engine);
      engine.player.update(delta, engine.world, false);
      engine.antiCheat.update(delta, engine.player, engine.world);
      engine.testSimulator.update(delta, engine);
      engine.interaction.update(delta);
    }
    engine.npcs.update(time, engine.player.position);
    engine.resources.update(delta, time, engine.player.position, engine.inventory, !isRespawning);
    if (!isRespawning) engine.syncResourcesToHotbar();
    engine.particles.update(delta);

    // Block selection wireframe outline (Minecraft-style target highlight)
    if (!isRespawning) {
      engine.camera.updateMatrixWorld();
      highlightRaycaster.setFromCamera(centerNdc, engine.camera);
      const targetBlock = engine.world.raycast(highlightRaycaster, 5.2);
      if (targetBlock) {
        const isBed = targetBlock.type === BlockType.BED_RED || targetBlock.type === BlockType.BED_BLUE;
        engine.blockHighlightMesh.visible = true;
        engine.blockHighlightMesh.scale.set(1, isBed ? 0.5625 : 1, 1);
        engine.blockHighlightMesh.position.set(
          targetBlock.blockPos.x,
          isBed ? targetBlock.blockPos.y - 0.21875 : targetBlock.blockPos.y,
          targetBlock.blockPos.z
        );
      } else {
        engine.blockHighlightMesh.visible = false;
      }
    } else {
      engine.blockHighlightMesh.visible = false;
    }

    accumulator.uiSyncTimer += delta;
    if (accumulator.uiSyncTimer >= 0.08) {
      accumulator.uiSyncTimer = 0;
      engine.onSyncUI?.();
    }

    if (engine.bot) {
      const isPracticeRoom = engine.match.matchInfo.roomId.startsWith('practice_');
      const playerAlive = !isRespawning && engine.match.health > 0;
      engine.bot.update(
        delta,
        time,
        engine.player.position,
        engine.world,
        playerAlive,
        (dmg) => {
          const dir = new THREE.Vector3().subVectors(engine.player.position, engine.bot!.position);
          dir.y = 0;
          if (dir.lengthSq() > 0.0001) dir.normalize();
          else dir.set(0, 0, 1);
          engine.match.takeDamage(dmg, dir);
        },
        () => {
          if (engine.match.matchInfo.redBed) {
            engine.match.handleBedDestroyed('red');
          }
        },
        () => {
          engine.match.handleOpponentDeath(engine.bot);
        },
        isPracticeRoom ? (x, y, z, type) => {
          engine.network.send('bot:block_place', { block: { x, y, z, type } });
        } : undefined,
        isPracticeRoom ? (x, y, z) => {
          engine.network.send('bot:block_break', { pos: { x, y, z } });
        } : undefined,
        { playerRespawning: isRespawning }
      );
    } else if (engine.opponentMesh) {
      if (!engine.opponentAlive) {
        engine.opponentMesh.visible = false;
      } else if (engine.opponentMesh.visible) {
        if (engine.opponentTargetPos && engine.opponentMesh.position.y > -100) {
          const posDamp = 1 - Math.exp(-Math.min(delta, 0.05) * 20);
          engine.opponentMesh.position.lerp(engine.opponentTargetPos, posDamp);
          let yawDiff = (engine.opponentTargetYaw - engine.opponentMesh.rotation.y + Math.PI) % (Math.PI * 2);
          if (yawDiff < 0) yawDiff += Math.PI * 2;
          yawDiff -= Math.PI;
          engine.opponentMesh.rotation.y += yawDiff * posDamp;
        }
        if (engine.opponentHurtTimer > 0) {
          engine.opponentHurtTimer = Math.max(0, engine.opponentHurtTimer - delta);
        }
        if (engine.opponentSwingTimer > 0) {
          engine.opponentSwingTimer = Math.max(0, engine.opponentSwingTimer - delta);
        }
        const isOppMoving = (performance.now() - engine.opponentLastMovedAt) < 160;
        const hurtProgress = engine.opponentHurtTimer > 0 ? 1 - engine.opponentHurtTimer / 0.42 : 0;
        const swingProgress = engine.opponentSwingTimer > 0 ? 1 - engine.opponentSwingTimer / 0.26 : 0;
        const shieldActive = performance.now() < engine.opponentShieldUntil;
        engine.opponentMesh.updateAnimation(time, isOppMoving, 8, {
          hurtProgress,
          swingProgress,
          isSneaking: engine.opponentSneaking,
          headPitch: -engine.opponentPitch,
          shieldActive,
        });
      }
    }

    // Update ESP / Anti-ESP raycast occlusion culling
    if (engine.opponentMesh) {
      const isOppAlive = engine.bot ? engine.bot.isAlive : engine.opponentAlive;
      engine.esp.update(engine.camera, engine.opponentMesh, engine.world, isOppAlive);
    }
    if (!isRespawning && engine.player.position.y < -8 && engine.match.health > 0) {
      engine.match.takeDamage(20, new THREE.Vector3(0, 0, 0));
    }

    if (isRespawning) {
      accumulator.value = 0;
    } else {
      accumulator.value += delta;
      if (accumulator.value >= 0.05) {
        const dt = accumulator.value;
        const isSneakingNet = engine.player.isFreeCamEnabled
          ? false
          : (engine.player.isSneaking || engine.player.keys.sneak || engine.player.mobileSneak);
        const netKeys = engine.player.isFreeCamEnabled
          ? { forward: false, backward: false, left: false, right: false, jump: false, sneak: false, flyKey: false }
          : { ...engine.player.keys, sneak: isSneakingNet };
        const activeItem = engine.hotbar[engine.selectedSlot];
        const netHeldItem = activeItem
          ? { id: activeItem.id, type: activeItem.type, blockType: activeItem.blockType }
          : null;
        engine.network.sendMove(
          { x: engine.player.position.x, y: engine.player.position.y, z: engine.player.position.z },
          engine.player.yaw,
          netKeys,
          engine.player.isGrounded,
          dt,
          { x: engine.player.velocity.x, y: engine.player.velocity.y, z: engine.player.velocity.z },
          undefined,
          engine.player.pitch,
          netHeldItem,
          engine.match.armorTier,
          engine.player.isMobileDevice
        );
        accumulator.value = 0;
      }
    }
  } else if (engine.state === 'replay') {
    engine.blockHighlightMesh.visible = false;
    engine.replay.update(delta, engine);
    engine.particles.update(delta);
    accumulator.uiSyncTimer += delta;
    if (accumulator.uiSyncTimer >= 0.08) {
      accumulator.uiSyncTimer = 0;
      engine.onSyncUI?.();
    }
  }

  // Render local player's physical body when FreeCam is active
  if (engine.state !== 'menu' && !engine.match.isRespawning && engine.player.isFreeCamEnabled) {
    if (!engine.freeCamBodyMesh) {
      const myTeam = engine.match?.matchInfo?.myTeam || 'red';
      const shirtColor = myTeam === 'red' ? 0xdc2626 : 0x2563eb;
      engine.freeCamBodyMesh = createCharacterModel(shirtColor, 0x1e293b, 'Você (FreeCam)');
      engine.freeCamBodyMesh.userData.isSceneActor = true;
      engine.scene.add(engine.freeCamBodyMesh);
      engine.applyQualityToActiveScene();
    }
    const myTeam = engine.match?.matchInfo?.myTeam || 'red';
    const activeItem = engine.hotbar[engine.selectedSlot] || null;
    engine.freeCamBodyMesh.visible = true;
    engine.freeCamBodyMesh.position.copy(engine.player.position);
    engine.freeCamBodyMesh.rotation.y = engine.player.yaw + Math.PI;
    engine.freeCamBodyMesh.setHeldItem?.(activeItem ? { id: activeItem.id, type: activeItem.type, blockType: activeItem.blockType } : null, myTeam);
    engine.freeCamBodyMesh.setArmorTier?.(engine.match.armorTier);
    engine.freeCamBodyMesh.updateAnimation(time, false, 8, {
      isSneaking: engine.player.isSneaking,
      headPitch: -engine.player.pitch,
      shieldActive: engine.match.hasSpawnShield(),
    });
  } else if (engine.freeCamBodyMesh) {
    engine.freeCamBodyMesh.visible = false;
  }

  // Update first-person hand and held item (replay mode manages firstPersonHand itself)
  if (engine.firstPersonHand && engine.state !== 'replay') {
    if (engine.state === 'menu' || engine.state === 'ended' || engine.match.isRespawning) {
      engine.firstPersonHand.group.visible = false;
    } else {
      engine.firstPersonHand.group.visible = true;
      const handMoving = engine.player.isFreeCamEnabled
        ? engine.player.freeCamVelocity.lengthSq() > 0.25
        : engine.player.isMoving && engine.player.isGrounded;
      engine.firstPersonHand.update(delta, handMoving, time);
      const activeItem = engine.hotbar[engine.selectedSlot] || null;
      engine.firstPersonHand.setItem(activeItem, engine.match ? engine.match.matchInfo.myTeam : 'red');
    }
  }

  engine.world.updateDistanceLod(engine.camera.position);
  engine.updateFullPerformance(delta);
  engine.renderer.render(engine.scene, engine.camera);
}
