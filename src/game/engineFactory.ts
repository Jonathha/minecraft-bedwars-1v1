import * as THREE from 'three';
import { GameEngine } from './gameEngine';
import { MatchManager } from './match/matchManager';
import { InteractionHandler } from './player/interactionHandler';
import { NetworkClient } from './network/networkClient';
import type { MatchPerformanceStats } from '../types/ranking';

export function createEngineMatchManager(engine: GameEngine): MatchManager {
  return new MatchManager(
    engine.player,
    () => engine.arenaLocs,
    (won, reason) => {
      engine.state = 'ended';
      engine.interaction?.stopBreak();
      engine.interaction?.stopPlace();
      engine.interaction?.clearPendingPlacements();
      engine.player.clearInputs();
      engine.player.setFreeCam(false);
      engine.player.velocity.set(0, 0, 0);
      engine.blockHighlightMesh.visible = false;
      document.exitPointerLock?.();
      const snapshot: MatchPerformanceStats = engine.match.getFinalStatsSnapshot();
      const roomId = engine.match.matchInfo.roomId || '';
      if (roomId.startsWith('rankedbot_') && engine.network?.isConnected) {
        engine.network.sendRankedBotEnd(won, { ...snapshot });
      }
      engine.onLocalMatchSummary?.({
        roomId,
        won,
        reason,
        stats: snapshot,
      });
    },
    () => engine.onSyncUI?.(),
    () => {
      engine.resetMatchLoadout();
      const spawn = engine.match.matchInfo.myTeam === 'red' ? engine.arenaLocs?.redSpawn : engine.arenaLocs?.blueSpawn;
      if (spawn) engine.network?.sendRespawn({ x: spawn.x, y: spawn.y, z: spawn.z });
      if (!engine.network?.isConnected) {
        engine.match.activateSpawnShield(500);
      }
    },
    () => {
      engine.interaction?.clearPendingPlacements();
      engine.network?.sendDeath();
    }
  );
}

export function createEngineInteractionHandler(engine: GameEngine): InteractionHandler {
  return new InteractionHandler({
    camera: engine.camera,
    world: engine.world,
    npcs: engine.npcs,
    player: engine.player,
    network: null as unknown as NetworkClient,
    visualizer: engine.visualizer,
    particles: engine.particles,
    antiCheat: engine.antiCheat,
    getHotbar: () => engine.hotbar,
    getSelectedSlot: () => engine.selectedSlot,
    getState: () => engine.state,
    getMatchInfo: () => engine.match.matchInfo,
    getArenaLocs: () => engine.arenaLocs,
    getOpponentMesh: () => engine.opponentMesh,
    getBot: () => engine.bot,
    getOtherPlayers: () => {
      const others: Array<{ x: number; y: number; z: number }> = [];
      if (engine.bot) {
        if (engine.bot.isAlive) {
          others.push({ x: engine.bot.position.x, y: engine.bot.position.y, z: engine.bot.position.z });
        }
      } else if (engine.opponentAlive) {
        if (engine.opponentMesh && engine.opponentMesh.position.y > -100) {
          others.push({
            x: engine.opponentMesh.position.x,
            y: engine.opponentMesh.position.y,
            z: engine.opponentMesh.position.z,
          });
        }
        if (engine.opponentTargetPos && engine.opponentTargetPos.y > -100) {
          others.push({
            x: engine.opponentTargetPos.x,
            y: engine.opponentTargetPos.y,
            z: engine.opponentTargetPos.z,
          });
        }
      }
      return others;
    },
    onStartTestArena: () => engine.startMatch('test_arena_' + Date.now(), 'red', 'Bot de Teste'),
    onOpenShop: (t) => engine.onOpenShop?.(t),
    onBedDestroyed: (tm, by) => engine.match.handleBedDestroyed(tm, by),
    onOpponentDeath: () => engine.match.handleOpponentDeath(engine.bot),
    onHealPlayer: (amt) => { engine.match.health = Math.min(20, engine.match.health + amt); engine.onSyncUI?.(); },
    onDamagePlayer: (amt) => {
      engine.match.takeDamage(amt, new THREE.Vector3());
      engine.onSyncUI?.();
    },
    onRecordBlockPlaced: () => engine.match.recordBlockPlaced(),
    onRecordBlockBroken: () => engine.match.recordBlockBroken(),
    onRecordDamageDealt: (dmg) => engine.match.recordDamageDealt(dmg),
    onBeforeMeleeAttack: () => engine.aimbot.onAttackPulse(engine, false),
    isAimbotLockingTarget: () => engine.aimbot.isLockingMeleeTarget(engine),
    onSyncUI: () => engine.onSyncUI?.(),
    isRespawning: () => engine.match.isRespawning,
    getHand: () => engine.firstPersonHand,
    scene: engine.scene
  });
}
