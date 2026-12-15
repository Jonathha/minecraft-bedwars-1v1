import * as THREE from 'three';
import { BlockType, GameState, HotbarItem, MatchInfo, Team } from '../../types/game';
import { NPCManager } from '../entities/npcManager';
import { CharacterMesh } from '../graphics/characterModel';
import { BotOpponent } from '../entities/botOpponent';
import { NetworkClient } from '../network/networkClient';
import { VoxelWorld } from '../world/voxelWorld';
import { PlayerController } from './playerController';
import { BlockBreakVisualizer } from '../graphics/destroyStages';
import { BlockParticleManager } from '../graphics/blockParticles';
import { ArenaLocations } from '../world/arenaBuilder';
import { AntiCheatEngine } from '../anticheat/antiCheatEngine';
import { MiningManager } from './miningManager';
import { PlacementManager } from './placementManager';
import { updateEnderPearls, clearEnderPearls } from './enderPearlAction';

export interface InteractionContext {
  camera: THREE.PerspectiveCamera;
  world: VoxelWorld;
  npcs: NPCManager;
  player: PlayerController;
  network: NetworkClient;
  visualizer: BlockBreakVisualizer;
  particles: BlockParticleManager;
  antiCheat?: AntiCheatEngine;
  getHotbar: () => (HotbarItem | null)[];
  getSelectedSlot: () => number;
  getState: () => GameState;
  getMatchInfo: () => MatchInfo;
  getArenaLocs: () => ArenaLocations | null;
  getOpponentMesh: () => CharacterMesh | null;
  getBot: () => BotOpponent | null;
  getOtherPlayers?: () => Array<{ x: number; y: number; z: number }>;
  onStartTestArena?: () => void;
  onOpenShop?: (shopType: 'item_shop' | 'upgrade_shop') => void;
  onBedDestroyed: (team: Team, by: Team) => void;
  onOpponentDeath: () => void;
  onHealPlayer?: (amount: number) => void;
  onDamagePlayer?: (amount: number) => void;
  onRecordBlockPlaced?: () => void;
  onRecordBlockBroken?: () => void;
  onRecordDamageDealt?: (damage: number) => void;
  onBeforeMeleeAttack?: () => void;
  isAimbotLockingTarget?: () => boolean;
  onSyncUI?: () => void;
  isRespawning?: () => boolean;
  getHand?: () => any;
  scene?: THREE.Scene;
}

export class InteractionHandler {
  public ctx: InteractionContext;
  private mining: MiningManager;
  private placement: PlacementManager;

  constructor(ctx: InteractionContext) {
    this.ctx = ctx;
    this.mining = new MiningManager(ctx);
    this.placement = new PlacementManager(ctx);
  }

  private isInactive(): boolean {
    const s = this.ctx.getState();
    return s === 'ended' || s === 'menu';
  }

  public startBreak() {
    if (this.isInactive() || this.ctx.isRespawning?.()) return;
    this.mining.startBreak(true);
  }

  public stopBreak() {
    this.mining.stopBreak();
  }

  public handleAttackOrBreak(): boolean {
    if (this.isInactive() || this.ctx.isRespawning?.()) return false;
    return this.mining.startBreak(false);
  }

  public tryAimedCombatAttack(): boolean {
    if (this.isInactive() || this.ctx.isRespawning?.()) return false;
    return this.mining.tryAimedCombatAttack();
  }

  public startPlace() {
    if (this.isInactive() || this.ctx.isRespawning?.()) return;
    this.placement.startPlace();
  }

  public stopPlace() {
    this.placement.stopPlace();
  }

  public handlePlaceBlock(): boolean {
    if (this.isInactive() || this.ctx.isRespawning?.()) return false;
    return this.placement.executePlace();
  }

  public confirmPlacement(x: number, y: number, z: number) {
    this.placement.confirmPlacement(x, y, z);
  }

  public rejectPlacement(x: number, y: number, z: number) {
    return this.placement.rejectPlacement(x, y, z);
  }

  public clearPendingPlacements() {
    this.placement.clearPending();
    clearEnderPearls();
  }

  public update(delta: number) {
    if (this.isInactive()) return;
    this.mining.update(delta);
    this.placement.update(delta);
    updateEnderPearls(delta, this.ctx);
  }
}
