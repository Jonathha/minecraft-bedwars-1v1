import { WebSocket } from 'ws';
import { ServerPlayerData, CheckResult, Vector3D } from './types';
import { CombatHitPayload } from './combatDetector';
import { BlockPlacePayload } from './placementDetector';
import { SERVER_SHOP_CATALOG, ServerShopItem, validateAndProcessShopBuy } from './serverShopValidator';
import { validateBedBreak, validateBlockBreak } from './serverBlockInteractionValidator';
import { createInitialPlayerData, resetPlayerMatch, resetPlayerRespawn } from './serverPlayerStateManager';
import { runMovementCheck, runCombatCheck, runPlacementCheck } from './serverGameplayCheckers';
import { handleServerViolation } from './serverViolationHandler';
import { ServerAimbotDetector } from './serverAimbotDetector';
import { PredictionAntiCheat } from './predictionAntiCheat';
import type { MapId } from '../../src/shared/arenaMaps';

export { SERVER_SHOP_CATALOG };
export type { ServerShopItem };

export class ServerAntiCheatEngine {
  private players: Map<string, ServerPlayerData> = new Map();
  private decayInterval: NodeJS.Timeout | null = null;
  public static readonly KICK_VL_THRESHOLD = 20.0;
  private static readonly VL_DECAY_PER_SEC = 0.5;

  constructor() {
    this.decayInterval = setInterval(() => {
      const now = Date.now();
      for (const player of this.players.values()) {
        if (player.violations && player.violations.length > 0) {
          // Remove apenas as infrações cujo tempo individual expirou (não afeta as outras)
          player.violations = player.violations.filter(v => (v.expiresAt || (v.timestamp + 8000)) > now);
          player.violationLevel = player.violations.reduce((sum, v) => sum + v.weight, 0);
        } else {
          player.violationLevel = 0;
        }
      }
    }, 500);
  }

  public registerPlayer(id: string): ServerPlayerData {
    const data = createInitialPlayerData(id);
    this.players.set(id, data);
    return data;
  }

  public resetPlayerMatchState(id: string, initialPos?: Vector3D, mapId?: MapId): void {
    const player = this.players.get(id);
    if (player) resetPlayerMatch(player, initialPos, mapId);
  }

  public resetPlayerDeathState(id: string): void {
    const player = this.players.get(id);
    if (player) {
      player.blockInventory.clear();
      player.resources = { iron: 18, gold: 4, diamond: 0, emerald: 0 };
      player.maxWeaponDamage = 4;
      player.goldenApples = 0;
      player.enderPearls = 0;
      player.lastResourceSyncTime = Date.now();
      player.health = 0;
      player.violations = [];
      player.violationLevel = 0;
      player.setbackStreak = 0;
      player.lastSetbackTime = undefined;
      player.pendingSetback = undefined;
      player.teleportBypassUntil = 0;
      player.knockbackUntil = undefined;
      player.airTicks = 0;
      player.lastDY = 0;
      player.hoverTicks = 0;
      player.hoverBuffer = 0;
      player.fallBoostBuffer = 0;
      player.highJumpBuffer = 0;
      player.speedSamples = [];
      player.speedViolationScore = 0;
      player.speedAbusePoints = 0;
      player.sneakViolationScore = 0;
      player.sneakStartTime = undefined;
      player.sneakSamples = [];
      player.airSim = undefined;
      player.lastGravityTickTime = undefined;
      player.airStallSimulated = false;
      player.stallSimVelX = 0;
      player.stallSimVelZ = 0;
      player.lastIllegalFlySpot = undefined;
      player.posHistory = [];
      player.lastSneaking = false;
      PredictionAntiCheat.handleDisconnect(id);
    }
  }

  public resetPlayerRespawnState(id: string, initialPos?: Vector3D): void {
    const player = this.players.get(id);
    if (player) resetPlayerRespawn(player, initialPos);
  }

  public unregisterPlayer(id: string): void {
    this.players.delete(id);
    ServerAimbotDetector.clearState(id);
  }
  public getPlayerData(id: string): ServerPlayerData | undefined { return this.players.get(id); }
  public restorePlayerData(id: string, data: ServerPlayerData): void {
    data.id = id;
    data.isFirstPacket = false;
    data.pendingSetback = undefined;
    data.teleportBypassUntil = 0;
    this.players.set(id, data);
  }

  public processShopBuy(ws: WebSocket & { id?: string; team?: 'red' | 'blue' }, purchase: { itemId: string; costType?: string; costAmount?: number; count?: number; blockType?: number }, mapId?: MapId): CheckResult {
    if (!ws.id) return { allowed: false };
    const player = this.players.get(ws.id) || this.registerPlayer(ws.id);
    const res = validateAndProcessShopBuy(ws, player, purchase, mapId);
    if (!res.allowed && res.violation) handleServerViolation(ws, player, res.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return res;
  }

  public processMovement(
    ws: WebSocket & { id?: string },
    pos: Vector3D,
    rot: number,
    roomBlocks?: Array<{ x: number; y: number; z: number }>,
    keys?: { forward?: boolean; backward?: boolean; left?: boolean; right?: boolean; jump?: boolean; sneak?: boolean },
    isGroundedClient?: boolean
  ): CheckResult {
    if (!ws.id) return { allowed: true };
    const player = this.players.get(ws.id) || this.registerPlayer(ws.id);
    return runMovementCheck(player, pos, rot, roomBlocks, keys, isGroundedClient);
  }

  public processCombatHit(
    ws: WebSocket & { id?: string; team?: 'red' | 'blue' },
    hitData: CombatHitPayload,
    targetPlayerPos?: Vector3D,
    targetPlayerId?: string,
    roomBlocks?: Array<{ x: number; y: number; z: number }>,
    targetPlayerOverride?: ServerPlayerData
  ): CheckResult {
    if (!ws.id) return { allowed: true };
    const player = this.players.get(ws.id) || this.registerPlayer(ws.id);
    const targetPlayer = targetPlayerOverride || (targetPlayerId ? this.players.get(targetPlayerId) : undefined);
    const res = runCombatCheck(player, hitData, ws.team, targetPlayerPos, targetPlayer, roomBlocks);
    if (!res.allowed && res.violation) handleServerViolation(ws, player, res.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return res;
  }

  public processBedBreak(ws: WebSocket & { id?: string; team?: 'red' | 'blue' }, targetTeam: 'red' | 'blue', match: { redBed: boolean; blueBed: boolean; blocks?: Array<{ x: number; y: number; z: number }>; mapId?: MapId }): CheckResult {
    if (!ws.id) return { allowed: false };
    const player = this.players.get(ws.id);
    if (!player) return { allowed: false };
    const res = validateBedBreak(ws, player, targetTeam, match);
    if (!res.allowed && res.violation) handleServerViolation(ws, player, res.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return res;
  }

  public processBlockBreak(ws: WebSocket & { id?: string }, pos: Vector3D, roomBlocks?: Array<{ x: number; y: number; z: number }>): CheckResult {
    if (!ws.id) return { allowed: false };
    const player = this.players.get(ws.id);
    if (!player) return { allowed: false };
    const res = validateBlockBreak(player, pos, roomBlocks);
    if (!res.allowed && res.violation) handleServerViolation(ws, player, res.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return res;
  }

  public processBlockPlace(
    ws: WebSocket & { id?: string },
    block: BlockPlacePayload,
    roomBlocks?: Array<{ x: number; y: number; z: number }>,
    matchPlayers?: Array<{ id: string; data: ServerPlayerData }>
  ): CheckResult {
    if (!ws.id) return { allowed: true };
    const player = this.players.get(ws.id) || this.registerPlayer(ws.id);
    const res = runPlacementCheck(player, block, roomBlocks, matchPlayers);
    if (!res.allowed && res.violation) handleServerViolation(ws, player, res.violation, ServerAntiCheatEngine.KICK_VL_THRESHOLD);
    return res;
  }

  public destroy(): void {
    if (this.decayInterval) clearInterval(this.decayInterval);
  }
}
