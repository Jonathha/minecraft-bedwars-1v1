import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GameState, HotbarItem, MapId, QueueMode, ResourceCounts, ShopItem, Team, TeamUpgrade } from '../types/game';
import { hasShopsOnMap, isItemAllowedOnMap } from '../shared/arenaMaps';
import type { MatchPerformanceStats } from '../types/ranking';
import { VoxelWorld } from './world/voxelWorld';
import { ArenaLocations } from './world/arenaBuilder';
import { setBlockMaterialQuality, type RenderQuality } from './graphics/textures';
import { applySceneVisualQuality } from './world/skyAtmosphere';
import { PlayerController } from './player/playerController';
import { ResourceManager } from './entities/resourceManager';
import { NPCManager } from './entities/npcManager';
import { CharacterMesh } from './graphics/characterModel';
import { BotOpponent } from './entities/botOpponent';
import { NetworkClient } from './network/networkClient';
import { createEngineNetwork } from './network/engineNetwork';
import { MatchManager } from './match/matchManager';
import { InteractionHandler } from './player/interactionHandler';
import { BlockBreakVisualizer } from './graphics/destroyStages';
import { BlockParticleManager } from './graphics/blockParticles';
import { syncResourcesToHotbar } from './player/hotbarSync';
import { AntiCheatEngine } from './anticheat/antiCheatEngine';
import { EspManager } from './anticheat/espManager';
import { AimbotManager } from './anticheat/aimbotManager';
import { AntiCheatTestSimulator } from './anticheat/testSimulator';
import {
  buyEngineItem,
  buyEngineUpgrade,
  addItemToEngineHotbar,
  resetEngineMatchLoadout,
  captureShopSnapshot,
  restoreShopSnapshot,
  ShopPurchaseSnapshot,
} from './player/engineInventoryShop';
import { startEngineMenu, enterEngineLobby, startEngineMatch } from './match/engineStateTransitions';
import { updateEngineFrame } from './engineUpdateLoop';
import { createEngineMatchManager, createEngineInteractionHandler } from './engineFactory';
import { FirstPersonHand } from './graphics/firstPersonHand';
import { ReplayManager } from './replay/replayManager';
import type { MenuEnvironmentAssets } from './world/menuScene';
import { sounds } from './audio/soundManager';

export class GameEngine {
  public renderer: THREE.WebGLRenderer;
  public scene = new THREE.Scene();
  public camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 200);
  public world: VoxelWorld;
  public player: PlayerController;
  public resources: ResourceManager;
  public npcs: NPCManager;
  public network: NetworkClient;
  public match: MatchManager;
  public interaction: InteractionHandler;
  public visualizer: BlockBreakVisualizer;
  public particles: BlockParticleManager;
  public antiCheat: AntiCheatEngine;
  public esp: EspManager;
  public aimbot = new AimbotManager();
  public testSimulator = new AntiCheatTestSimulator();
  public firstPersonHand: FirstPersonHand;
  public replay = new ReplayManager();
  public state: GameState = 'menu';
  public arenaLocs: ArenaLocations | null = null;
  public inventory: ResourceCounts = { iron: 0, gold: 0, diamond: 0, emerald: 0 };
  public hotbar: (HotbarItem | null)[] = [];
  public selectedSlot = 0;
  public opponentMesh: CharacterMesh | null = null;
  public freeCamBodyMesh: CharacterMesh | null = null;
  public blockHighlightMesh: THREE.LineSegments;
  public opponentHurtTimer = 0;
  public opponentSwingTimer = 0;
  public opponentLastMovedAt = 0;
  public opponentAlive = true;
  public opponentSneaking = false;
  public opponentPitch = 0;
  public opponentShieldUntil = 0;
  public opponentTargetPos: THREE.Vector3 | null = null;
  public opponentTargetYaw = 0;
  public bot: BotOpponent | null = null;
  public menuAssets: MenuEnvironmentAssets | null = null;
  public menuPointerTarget = { x: 0, y: 0 };
  public menuPointerCurrent = { x: 0, y: 0 };
  public renderQuality: RenderQuality = 'high';
  public onSyncUI?: () => void;
  public onOpenShop?: (shopType: 'item_shop' | 'upgrade_shop') => void;
  public onLocalMatchSummary?: (summary: { roomId: string; won: boolean; reason?: string; stats: MatchPerformanceStats }) => void;
  public pendingShopSnapshots: ShopPurchaseSnapshot[] = [];
  private clock = new THREE.Clock();
  private isDestroyed = false;
  private isContextLost = false;
  private loopAccumulator = { value: 0, uiSyncTimer: 0 };
  private canvasEl: HTMLCanvasElement;
  private isSoftwareGl = false;
  private maxAnisotropy = 4;
  private isTouchDevice = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  private fullResolutionScale = 1.0;
  private perfWindowTime = 0;
  private perfWindowFrames = 0;
  private perfHealthyWindows = 0;
  private shadowUpdateTimer = 0;
  private fullEnvRenderTarget: THREE.WebGLRenderTarget | null = null;
  private fullEnvTexture: THREE.Texture | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvasEl = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = this.isTouchDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    const gl = this.renderer.getContext();
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        this.isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererStr);
      }
    }
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 4);

    this.world = new VoxelWorld(this.scene);
    this.player = new PlayerController(this.camera);

    this.applySavedPreferences();

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene.add(this.camera);
    this.firstPersonHand = new FirstPersonHand();
    this.camera.add(this.firstPersonHand.group);

    const highlightGeom = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
    const highlightMat = new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.65 });
    this.blockHighlightMesh = new THREE.LineSegments(highlightGeom, highlightMat);
    this.blockHighlightMesh.visible = false;
    this.scene.add(this.blockHighlightMesh);

    this.resources = new ResourceManager(this.scene);
    this.npcs = new NPCManager(this.scene);
    this.visualizer = new BlockBreakVisualizer(this.scene);
    this.particles = new BlockParticleManager(this.scene);
    this.antiCheat = new AntiCheatEngine();
    this.esp = new EspManager();
    this.match = createEngineMatchManager(this);
    this.player.onLookUpdate = (yaw, pitch) => this.antiCheat.trackPlayerRotation(yaw, pitch);
    this.player.onManualLook = (dx, dy) => this.aimbot.notifyManualLook(dx, dy);
    this.player.onTeleport = (pos) => this.antiCheat.notifyTeleport(pos);
    this.player.onKnockback = () => this.antiCheat.notifyKnockback(950);

    this.interaction = createEngineInteractionHandler(this);
    this.network = createEngineNetwork(this);
    (this.interaction as unknown as { ctx: { network: NetworkClient } }).ctx.network = this.network;
    this.startMenu();
    this.animate();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.isContextLost = true;
  };

  private handleContextRestored = () => {
    this.isContextLost = false;
    this.handleResize();
  };

  private applySavedPreferences() {
    try {
      const savedFov = Number(localStorage.getItem('bw_fov'));
      if (Number.isFinite(savedFov) && savedFov >= 60 && savedFov <= 110) {
        this.camera.fov = savedFov;
        this.camera.updateProjectionMatrix();
      }
      const savedSens = Number(localStorage.getItem('bw_sensitivity'));
      if (Number.isFinite(savedSens) && savedSens >= 0.3 && savedSens <= 3.0) {
        this.player.mouseSensitivity = savedSens;
      }
      const savedQuality = localStorage.getItem('bw_quality');
      const parsedQuality: RenderQuality =
        savedQuality === 'balanced' || savedQuality === 'medium' || savedQuality === 'high'
          ? savedQuality
          : 'high';
      this.setQuality(parsedQuality);
      const savedSound = localStorage.getItem('bw_sound');
      if (savedSound === 'off' && sounds.isEnabled()) {
        sounds.toggleMute();
      }
    } catch {
      this.setQuality('high');
    }
  }

  public setMenuPointer(nx: number, ny: number) {
    this.menuPointerTarget.x = Math.max(-1, Math.min(1, nx));
    this.menuPointerTarget.y = Math.max(-1, Math.min(1, ny));
  }

  public setFov(fov: number) {
    const clamped = Math.max(60, Math.min(110, fov));
    this.camera.fov = clamped;
    this.camera.updateProjectionMatrix();
    try { localStorage.setItem('bw_fov', String(clamped)); } catch {}
  }

  public setSensitivity(sens: number) {
    const clamped = Math.max(0.3, Math.min(3.0, sens));
    this.player.mouseSensitivity = clamped;
    try { localStorage.setItem('bw_sensitivity', String(clamped)); } catch {}
  }

  private ensureFullEnvTexture(): THREE.Texture {
    if (this.fullEnvTexture) return this.fullEnvTexture;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this.fullEnvRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.fullEnvTexture = this.fullEnvRenderTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();
    return this.fullEnvTexture;
  }

  private computeTargetPixelRatio(quality: RenderQuality): number {
    const dpr = window.devicePixelRatio || 1;
    if (quality === 'high') {
      const baseMax = Math.min(dpr, this.isTouchDevice ? 1.75 : 2);
      return Math.max(1, Math.min(baseMax, baseMax * this.fullResolutionScale));
    }
    if (quality === 'medium') {
      return Math.max(0.75, Math.min(dpr, 1.75) * this.fullResolutionScale);
    }
    return Math.min(dpr, 1.35);
  }

  public applyQualityToActiveScene() {
    const q = this.renderQuality;
    const isPbr = q !== 'balanced';
    const shadowsOn = q === 'high' && !this.isSoftwareGl;

    this.renderer.shadowMap.enabled = shadowsOn;
    this.renderer.shadowMap.autoUpdate = false;
    if (shadowsOn) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowUpdateTimer = 0;
      this.world.shadowsDirty = false;
    }
    this.renderer.toneMapping = isPbr ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = q === 'high' ? 0.84 : q === 'medium' ? 0.88 : 1.0;

    if (isPbr) {
      this.scene.environment = this.ensureFullEnvTexture();
      this.scene.environmentIntensity = q === 'high' ? 0.26 : 0.22;
    } else {
      this.scene.environment = null;
    }

    this.world.applyQualityMode(q, shadowsOn);
    applySceneVisualQuality(this.scene, q, this.isSoftwareGl);
  }

  public setQuality(quality: RenderQuality) {
    this.renderQuality = quality;
    this.fullResolutionScale = 1.0;
    this.perfWindowTime = 0;
    this.perfWindowFrames = 0;
    this.perfHealthyWindows = 0;
    this.renderer.setPixelRatio(this.computeTargetPixelRatio(quality));
    this.handleResize();
    setBlockMaterialQuality(quality, this.maxAnisotropy);
    this.applyQualityToActiveScene();
    try { localStorage.setItem('bw_quality', quality); } catch {}
  }

  public updateFullPerformance(delta: number) {
    if (this.renderQuality !== 'high' && this.renderQuality !== 'medium') return;

    if (this.renderQuality === 'high' && !this.isSoftwareGl) {
      this.shadowUpdateTimer += delta;
      const shadowInterval = this.state === 'menu' ? 0.066 : 0.033;
      if (this.world.shadowsDirty || this.shadowUpdateTimer >= shadowInterval) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowUpdateTimer = 0;
        this.world.shadowsDirty = false;
      }
    }

    if (delta <= 0 || delta > 0.25) return;
    this.perfWindowTime += delta;
    this.perfWindowFrames += 1;
    if (this.perfWindowTime < 1.2) return;

    const avgDelta = this.perfWindowTime / this.perfWindowFrames;
    this.perfWindowTime = 0;
    this.perfWindowFrames = 0;

    let nextScale = this.fullResolutionScale;
    if (this.renderQuality === 'high') {
      if (avgDelta > 0.022) {
        this.perfHealthyWindows = 0;
        nextScale = Math.max(0.65, this.fullResolutionScale - 0.12);
      } else if (avgDelta < 0.0155 && this.fullResolutionScale < 1.0) {
        this.perfHealthyWindows += 1;
        if (this.perfHealthyWindows >= 2) {
          nextScale = Math.min(1.0, this.fullResolutionScale + 0.1);
          this.perfHealthyWindows = 0;
        }
      } else {
        this.perfHealthyWindows = 0;
      }
    } else {
      if (avgDelta > 0.020) {
        this.perfHealthyWindows = 0;
        nextScale = Math.max(0.75, this.fullResolutionScale - 0.10);
      } else if (avgDelta < 0.0155 && this.fullResolutionScale < 1.0) {
        this.perfHealthyWindows += 1;
        if (this.perfHealthyWindows >= 2) {
          nextScale = Math.min(1.0, this.fullResolutionScale + 0.08);
          this.perfHealthyWindows = 0;
        }
      } else {
        this.perfHealthyWindows = 0;
      }
    }

    if (Math.abs(nextScale - this.fullResolutionScale) >= 0.04) {
      const prevRatio = this.renderer.getPixelRatio();
      this.fullResolutionScale = nextScale;
      const nextRatio = this.computeTargetPixelRatio(this.renderQuality);
      if (Math.abs(nextRatio - prevRatio) >= 0.05) {
        this.renderer.setPixelRatio(nextRatio);
        this.handleResize();
      }
    }
  }

  public startMenu() { startEngineMenu(this); }
  public enterLobby() {
    this.pendingShopSnapshots = [];
    enterEngineLobby(this);
  }
  public startMatch(roomId: string, myTeam: Team, opponentName: string, mapId?: MapId, mode?: QueueMode) {
    this.pendingShopSnapshots = [];
    startEngineMatch(this, roomId, myTeam, opponentName, mapId, mode);
  }
  public syncResourcesToHotbar() { syncResourcesToHotbar(this.hotbar, this.inventory); }
  public resetMatchLoadout() {
    this.pendingShopSnapshots = [];
    this.selectedSlot = resetEngineMatchLoadout(
      this.inventory,
      this.hotbar,
      this.onSyncUI,
      this.match.matchInfo.mapId
    );
  }
  public addItemToHotbar(item: HotbarItem) { this.selectedSlot = addItemToEngineHotbar(this.hotbar, item); }
  public buyUpgrade(upgrade: TeamUpgrade): boolean {
    if (!hasShopsOnMap(this.match.matchInfo.mapId)) return false;
    return buyEngineUpgrade(upgrade, this.inventory, this.hotbar, this.onSyncUI);
  }
  public buyItem(item: ShopItem, myTeam: Team): boolean {
    if (!hasShopsOnMap(this.match.matchInfo.mapId) || !isItemAllowedOnMap(item.id, this.match.matchInfo.mapId)) {
      return false;
    }
    const snap = this.network.isConnected
      ? captureShopSnapshot(item.id, this.inventory, this.hotbar, this.match.armorTier, this.selectedSlot)
      : null;
    const res = buyEngineItem(item, myTeam, this.inventory, this.hotbar, this.match, this.network, this.onSyncUI);
    if (res.success && snap) {
      this.pendingShopSnapshots.push(snap);
    }
    if (res.selectedSlot !== undefined) this.selectedSlot = res.selectedSlot;
    return res.success;
  }

  public confirmShopPurchase(itemId?: string) {
    if (this.pendingShopSnapshots.length === 0) return;
    if (!itemId) {
      this.pendingShopSnapshots.shift();
      return;
    }
    const idx = this.pendingShopSnapshots.findIndex(s => s.itemId === itemId);
    if (idx !== -1) this.pendingShopSnapshots.splice(idx, 1);
  }

  public rejectShopPurchase(itemId?: string) {
    if (this.pendingShopSnapshots.length === 0) return;
    const idx = itemId
      ? this.pendingShopSnapshots.findIndex(s => s.itemId === itemId)
      : 0;
    const targetIdx = idx !== -1 ? idx : 0;
    const snap = this.pendingShopSnapshots.splice(targetIdx, 1)[0];
    if (snap) {
      this.selectedSlot = restoreShopSnapshot(snap, this.inventory, this.hotbar, this.match);
      this.onSyncUI?.();
    }
  }

  private animate = () => {
    if (this.isDestroyed) return;
    requestAnimationFrame(this.animate);
    if (this.isContextLost) return;
    updateEngineFrame(this, this.clock.getDelta(), this.clock.getElapsedTime(), this.loopAccumulator);
  };

  public handleResize() {
    this.canvasEl.style.width = '';
    this.canvasEl.style.height = '';
    const parent = this.canvasEl.parentElement;
    const width = Math.round(parent?.clientWidth || this.canvasEl.clientWidth || window.innerWidth);
    const height = Math.round(parent?.clientHeight || this.canvasEl.clientHeight || window.innerHeight);
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  public destroy() {
    this.isDestroyed = true;
    this.canvasEl.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvasEl.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.visualizer.destroy(this.scene);
    this.particles.destroy();
    this.fullEnvRenderTarget?.dispose();
    this.fullEnvRenderTarget = null;
    this.fullEnvTexture = null;
    this.renderer.dispose();
  }
}
