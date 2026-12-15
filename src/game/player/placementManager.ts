import * as THREE from 'three';
import { HotbarItem } from '../../types/game';
import { sounds } from '../audio/soundManager';
import { canPlaceBlock } from './blockRules';
import { findBridgePlacement } from './bridgeHelper';
import { InteractionContext } from './interactionHandler';
import { PlacementPredictionTracker } from './placementPredictionTracker';
import { evaluateAndSendBlockPlacement } from './placementExecutionHelper';
import { executeEnderPearlTeleport } from './enderPearlAction';
import { canPlaceBlocksOnMap, hasShopsOnMap } from '../../shared/arenaMaps';

export class PlacementManager {
  private ctx: InteractionContext;
  private raycaster = new THREE.Raycaster();
  public isPlacing = false;
  private placeCooldown = 0;
  private readonly INITIAL_PLACE_DELAY = 0.19;
  private readonly REPEAT_INTERVAL = 0.14;
  private tracker: PlacementPredictionTracker;
  private recentPlaced: Array<{ x: number; y: number; z: number; timestamp: number }> = [];

  constructor(ctx: InteractionContext) {
    this.ctx = ctx;
    this.tracker = new PlacementPredictionTracker(ctx);
  }

  public confirmPlacement(x: number, y: number, z: number) { this.tracker.confirmPlacement(x, y, z); }
  public rejectPlacement(x: number, y: number, z: number) { return this.tracker.rejectPlacement(x, y, z); }
  public isPlacementPending(x: number, y: number, z: number): boolean { return this.tracker.isPlacementPending(x, y, z); }
  public clearPending() {
    this.tracker.clearPending();
    this.recentPlaced = [];
  }

  public startPlace() {
    this.isPlacing = true;
    this.executePlace();
    if (!this.isPlacing) return;
    const currentItem = this.ctx.getHotbar()[this.ctx.getSelectedSlot()];
    if (!currentItem || currentItem.type !== 'block' || currentItem.count <= 0) {
      this.stopPlace();
      return;
    }
    this.placeCooldown = this.INITIAL_PLACE_DELAY;
  }

  public stopPlace() {
    this.isPlacing = false;
    this.placeCooldown = 0;
  }

  public update(delta: number) {
    if (!this.isPlacing) return;
    const currentItem = this.ctx.getHotbar()[this.ctx.getSelectedSlot()];
    if (!currentItem || currentItem.type !== 'block' || currentItem.count <= 0) {
      this.stopPlace();
      return;
    }
    this.placeCooldown -= delta;
    if (this.placeCooldown <= 0) {
      this.executePlace();
      this.placeCooldown = this.REPEAT_INTERVAL;
    }
  }

  public executePlace(): boolean {
    this.ctx.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.ctx.camera);
    const state = this.ctx.getState();

    const npcHit = this.ctx.npcs.checkInteraction(this.raycaster);
    if (npcHit === 'bedwars_1v1' && state === 'lobby') {
      this.stopPlace();
      sounds.playClick();
      this.ctx.network.joinQueue('Jogador', 'classic');
      return true;
    }
    if (npcHit === 'flat_bedwars' && state === 'lobby') {
      this.stopPlace();
      sounds.playClick();
      this.ctx.network.joinQueue('Jogador', 'flat');
      return true;
    }
    const activeMapId = this.ctx.getArenaLocs()?.mapId ?? this.ctx.getMatchInfo().mapId;
    if ((npcHit === 'item_shop' || npcHit === 'upgrade_shop') && state === 'match' && hasShopsOnMap(activeMapId)) {
      this.stopPlace();
      sounds.playClick();
      this.ctx.onOpenShop?.(npcHit);
      return true;
    }

    if (state !== 'match') {
      this.stopPlace();
      return false;
    }

    const hotbar = this.ctx.getHotbar();
    const slot = this.ctx.getSelectedSlot();
    const currentItem = hotbar[slot];
    if (!currentItem || currentItem.count <= 0) return false;

    if (currentItem.id === 'golden_apple') {
      this.stopPlace();
      sounds.playPickup();
      this.ctx.onHealPlayer?.(8);
      this.ctx.network?.send('player:heal', { itemId: 'golden_apple' });
      this.consumeItem(hotbar, slot, currentItem);
      this.ctx.getHand?.()?.swing();
      this.ctx.network?.sendSwing?.();
      return true;
    }

    if (currentItem.id === 'ender_pearl') {
      const teleported = executeEnderPearlTeleport(this.ctx);
      if (teleported) {
        this.stopPlace();
        this.consumeItem(hotbar, slot, currentItem);
        this.ctx.getHand?.()?.swing();
        this.ctx.network?.sendSwing?.();
        return true;
      }
    }

    if (currentItem.type !== 'block') return false;
    if (!canPlaceBlocksOnMap(activeMapId)) return false;
    if (!this.ctx.network.isConnected && !this.ctx.getBot()) return false;

    const isSneaking = this.ctx.player.isSneaking || this.ctx.player.keys.sneak || this.ctx.player.mobileSneak;
    const target = findBridgePlacement(
      this.raycaster,
      this.ctx.world,
      5.2,
      this.ctx.player.position,
      isSneaking
    );
    if (!target) return false;

    const pp = target.placePos;
    const eyeOffset = this.ctx.player.isSneaking ? 1.48 : 1.62;
    const bodyEyeDist = Math.hypot(
      pp.x - this.ctx.player.position.x,
      pp.y - (this.ctx.player.position.y + eyeOffset),
      pp.z - this.ctx.player.position.z
    );
    const feetDist = Math.hypot(
      pp.x - this.ctx.player.position.x,
      pp.y - this.ctx.player.position.y,
      pp.z - this.ctx.player.position.z
    );
    const allowOnlineFreeCamProbe = this.ctx.player.isFreeCamEnabled && this.ctx.network.isConnected;
    if (!allowOnlineFreeCamProbe && (bodyEyeDist > 5.8 || feetDist > 6.8)) {
      if (this.ctx.player.isFreeCamEnabled) {
        this.ctx.antiCheat?.triggerDirectViolation(
          `FreeCam Place Reach: tentativa de colocar bloco a ${Math.max(bodyEyeDist, feetDist).toFixed(2)}m do corpo real`
        );
      }
      return false;
    }
    if (this.ctx.world.isSolid(pp.x, pp.y, pp.z)) return false;
    if (!canPlaceBlock(state, pp, this.ctx.getArenaLocs(), this.ctx.player.position, this.ctx.getOtherPlayers?.())) return false;

    const success = evaluateAndSendBlockPlacement(this.ctx, target, currentItem, this.tracker);
    if (!success) return false;

    this.recentPlaced.push({ x: pp.x, y: pp.y, z: pp.z, timestamp: Date.now() });
    if (this.recentPlaced.length > 50) this.recentPlaced.shift();
    this.ctx.onRecordBlockPlaced?.();

    sounds.playBlockPlace();
    this.ctx.getHand?.()?.swing();
    this.ctx.network?.sendSwing?.();
    this.consumeItem(hotbar, slot, currentItem);
    return true;
  }

  private consumeItem(hotbar: (HotbarItem | null)[], slot: number, item: HotbarItem) {
    item.count--;
    if (item.count <= 0) hotbar[slot] = null;
    this.ctx.onSyncUI?.();
  }
}
