import * as THREE from 'three';
import { GameEngine } from '../gameEngine';
import { MapId, QueueMode, Team } from '../../types/game';
import { sounds } from '../audio/soundManager';
import { setupMenuEnvironment } from '../world/menuScene';
import { buildLobbyWorld } from '../world/lobbyBuilder';
import { buildBedWarsArena } from '../world/arenaBuilder';
import { createCharacterModel } from '../graphics/characterModel';
import { BotOpponent } from '../entities/botOpponent';
import { hasShopsOnMap, normalizeMapId, resolveMapIdForMode } from '../../shared/arenaMaps';

export function clearEngineScene(engine: GameEngine) {
  engine.match?.clearRespawnTimer();
  engine.aimbot?.reset();
  engine.player.setFreeCam(false);
  engine.player.clearInputs();
  engine.interaction.stopBreak();
  engine.interaction.stopPlace();
  engine.particles.clear();
  engine.world.clear();
  engine.resources.clear();
  engine.npcs.clear();
  engine.menuAssets = null;
  if (engine.opponentMesh) {
    engine.scene.remove(engine.opponentMesh);
    engine.opponentMesh = null;
  }
  if (engine.freeCamBodyMesh) {
    engine.scene.remove(engine.freeCamBodyMesh);
    engine.freeCamBodyMesh = null;
  }
  engine.bot = null;
  engine.opponentHurtTimer = 0;
  engine.opponentSwingTimer = 0;
  engine.opponentLastMovedAt = 0;
  engine.opponentAlive = true;
  engine.opponentSneaking = false;
  engine.opponentPitch = 0;
  engine.opponentShieldUntil = 0;
  engine.opponentTargetPos = null;
  engine.opponentTargetYaw = 0;
  while (engine.scene.children.length > 0) engine.scene.remove(engine.scene.children[0]);
  engine.scene.add(engine.world.blockMeshGroup);
  engine.blockHighlightMesh.visible = false;
  engine.scene.add(engine.blockHighlightMesh);
  engine.visualizer.attachToScene(engine.scene);
  engine.scene.add(engine.camera);
}

export function startEngineMenu(engine: GameEngine) {
  engine.replay.isActive = false;
  engine.replay.isPlaying = false;
  engine.replay.clearCachedReplay();
  engine.state = 'menu';
  clearEngineScene(engine);
  engine.menuAssets = setupMenuEnvironment(engine.scene, engine.world);
  engine.applyQualityToActiveScene();
}

export function enterEngineLobby(engine: GameEngine) {
  sounds.playClick();
  engine.replay.isActive = false;
  engine.replay.isPlaying = false;
  engine.replay.clearCachedReplay();
  engine.state = 'lobby';
  engine.hotbar = [];
  engine.selectedSlot = 0;
  engine.inventory = { iron: 0, gold: 0, diamond: 0, emerald: 0 };
  clearEngineScene(engine);
  buildLobbyWorld(engine.scene, engine.world);
  engine.npcs.setupLobbyNPCs();
  engine.applyQualityToActiveScene();
  engine.network.leaveMatch();
  engine.player.teleport(new THREE.Vector3(0, 1, 8), Math.PI);
  engine.onSyncUI?.();
}

export function startEngineMatch(
  engine: GameEngine,
  roomId: string,
  myTeam: Team,
  opponentName: string,
  mapId?: MapId,
  mode?: QueueMode
) {
  sounds.playClick();
  engine.replay.isActive = false;
  engine.replay.isPlaying = false;
  engine.replay.clearCachedReplay();
  engine.state = 'match';
  clearEngineScene(engine);

  const isTestArena = roomId.startsWith('test_arena_');
  const isPractice = roomId.startsWith('practice_') || roomId.startsWith('rankedbot_');
  const resolvedMode: QueueMode = mode ?? 'classic';
  const resolvedMapId: MapId = mapId
    ? normalizeMapId(mapId)
    : isTestArena
      ? 'classic'
      : resolveMapIdForMode(resolvedMode);

  engine.arenaLocs = buildBedWarsArena(engine.scene, engine.world, resolvedMapId);
  engine.resources.setLocations(engine.arenaLocs);
  engine.match.initMatch(roomId, myTeam, opponentName, resolvedMapId, resolvedMode);
  engine.resetMatchLoadout();
  const spawn = myTeam === 'red' ? engine.arenaLocs.redSpawn : engine.arenaLocs.blueSpawn;
  const oppSpawn = myTeam === 'red' ? engine.arenaLocs.blueSpawn : engine.arenaLocs.redSpawn;
  engine.network.sendMatchStart(roomId, { x: spawn.x, y: spawn.y, z: spawn.z }, resolvedMapId, resolvedMode);
  engine.player.teleport(spawn, myTeam === 'red' ? 0 : Math.PI);

  const oppShirt = myTeam === 'red' ? 0x2563eb : 0xdc2626;
  const oppTeam: Team = myTeam === 'red' ? 'blue' : 'red';
  engine.opponentMesh = createCharacterModel(oppShirt, 0x1e293b, opponentName);
  engine.opponentMesh.userData.isSceneActor = true;
  engine.opponentMesh.position.copy(oppSpawn);
  engine.opponentTargetPos = oppSpawn.clone();
  engine.opponentTargetYaw = engine.opponentMesh.rotation.y;
  if (resolvedMapId === 'flat_stone') {
    engine.opponentMesh.setArmorTier?.(3);
    engine.opponentMesh.setHeldItem?.({ id: 'sword_diamond', type: 'weapon' }, oppTeam);
  }
  engine.scene.add(engine.opponentMesh);

  if (hasShopsOnMap(resolvedMapId)) {
    engine.npcs.setupArenaNPCs(
      engine.arenaLocs.redShopPos,
      engine.arenaLocs.blueShopPos,
      engine.arenaLocs.redUpgradePos,
      engine.arenaLocs.blueUpgradePos
    );
  }
  engine.applyQualityToActiveScene();
  engine.bot = (isTestArena || isPractice)
    ? new BotOpponent(engine.opponentMesh, isTestArena, resolvedMapId)
    : null;
  engine.onSyncUI?.();
}
