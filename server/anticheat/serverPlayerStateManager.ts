import { ServerPlayerData, Vector3D } from './types';
import { TeleportDetector } from './tpDetector';
import { ServerAimbotDetector } from './serverAimbotDetector';
import type { MapId } from '../../src/shared/arenaMaps';

export function createInitialPlayerData(id: string): ServerPlayerData {
  const now = Date.now();
  return {
    id,
    lastPos: { x: 0, y: 0, z: 0 },
    lastPosTime: now,
    lastRot: 0,
    violationLevel: 0,
    violations: [],
    posHistory: [],
    airTicks: 0,
    lastGroundY: 0,
    packetTimestamps: [],
    suspendedDuration: 0,
    lastAttackTime: 0,
    attackCountWindow: 0,
    lastAttackResetTime: now,
    lastPlaceTime: 0,
    placeCountWindow: 0,
    lastPlaceResetTime: now,
    blockInventory: new Map(),
    resources: { iron: 18, gold: 4, diamond: 0, emerald: 0 },
    maxWeaponDamage: 4,
    goldenApples: 0,
    enderPearls: 0,
    matchStartTime: now,
    lastResourceSyncTime: now,
    health: 20,
    armorTier: 0,
    isFirstPacket: true,
    matchesPlayed: 0,
    cumulativeSuspicion: 0,
  };
}

export function resetPlayerMatch(player: ServerPlayerData, initialPos?: Vector3D, mapId?: MapId): void {
  const now = Date.now();
  const isFlatArena = mapId === 'flat_stone';
  player.matchesPlayed = (player.matchesPlayed || 0) + 1;
  player.blockInventory.clear();
  player.resources = isFlatArena
    ? { iron: 0, gold: 0, diamond: 0, emerald: 0 }
    : { iron: 18, gold: 4, diamond: 0, emerald: 0 };
  player.maxWeaponDamage = isFlatArena ? 7 : 4;
  player.goldenApples = 0;
  player.enderPearls = 0;
  player.matchStartTime = now;
  player.lastResourceSyncTime = now;
  player.health = 20;
  player.armorTier = isFlatArena ? 3 : 0;
  player.airTicks = 0;
  player.lastDY = 0;
  player.violationLevel = 0;
  player.violations = [];
  player.setbackStreak = 0;
  player.lastSetbackTime = undefined;
  player.speedSamples = [];
  player.speedViolationScore = 0;
  player.speedAbusePoints = 0;
  player.sneakViolationScore = 0;
  player.sneakStartTime = undefined;
  player.sneakSamples = [];
  player.sneakStartTime = undefined;
  player.sneakSamples = [];
  player.knockbackUntil = undefined;
  player.pendingSetback = undefined;
  player.teleportBypassUntil = now + 650;
  player.hoverTicks = 0;
  player.hoverBuffer = 0;
  player.fallBoostBuffer = 0;
  player.highJumpBuffer = 0;
  player.airSim = undefined;
  player.lastGravityTickTime = undefined;
  player.airStallSimulated = false;
  player.stallSimVelX = 0;
  player.stallSimVelZ = 0;
  player.lastIllegalFlySpot = undefined;
  player.recentPlacedBlocks = [];
  player.lastSneaking = false;
  player.isFirstPacket = true;
  player.packetTimestamps = [];
  player.placeCountWindow = 0;
  player.breakCountWindow = 0;
  player.lastBreakResetTime = now;
  player.lastBreakTime = 0;
  player.lastAttackTime = 0;
  player.nextAllowedAttackAt = 0;
  player.lastHitPacketTime = 0;
  player.attackCountWindow = 0;
  player.rawAttackTimestamps = [];
  player.rawAttackIntervals = [];
  player.attackIntervals = [];
  player.autoClickerFlags = 0;
  player.aimbotFlags = 0;
  player.lastRejectedAttackTime = undefined;
  player.canRespawnOnDeath = false;
  player.underReportWatch = undefined;
  ServerAimbotDetector.clearState(player.id);
  player.edgeSafeActive = false;
  player.edgeHoldStart = undefined;
  player.edgeBroken = false;
  player.edgeBrokenAt = undefined;
  player.edgeDisableUntil = undefined;
  if (initialPos) {
    player.lastPos = { ...initialPos };
    player.lastGroundY = initialPos.y;
    player.lastLegitGroundedPos = { ...initialPos };
    player.lastPosTime = now;
  }
  TeleportDetector.clearHistory(player);
  if (initialPos) {
    player.posHistory = [{ pos: { ...initialPos }, timestamp: now }];
  }
}

export function resetPlayerRespawn(player: ServerPlayerData, initialPos?: Vector3D): void {
  const now = Date.now();
  player.blockInventory.clear();
  player.resources = {
    iron: Math.max(player.resources.iron, 18),
    gold: Math.max(player.resources.gold, 4),
    diamond: player.resources.diamond,
    emerald: player.resources.emerald,
  };
  player.maxWeaponDamage = 4;
  player.goldenApples = 0;
  player.enderPearls = 0;
  player.lastResourceSyncTime = now;
  player.health = 20;
  player.airTicks = 0;
  player.lastDY = 0;
  player.violationLevel = 0;
  player.violations = [];
  player.setbackStreak = 0;
  player.lastSetbackTime = undefined;
  player.speedSamples = [];
  player.speedViolationScore = 0;
  player.speedAbusePoints = 0;
  player.sneakViolationScore = 0;
  player.knockbackUntil = undefined;
  player.pendingSetback = undefined;
  player.teleportBypassUntil = now + 650;
  player.hoverTicks = 0;
  player.hoverBuffer = 0;
  player.fallBoostBuffer = 0;
  player.highJumpBuffer = 0;
  player.airSim = undefined;
  player.lastGravityTickTime = undefined;
  player.airStallSimulated = false;
  player.stallSimVelX = 0;
  player.stallSimVelZ = 0;
  player.lastIllegalFlySpot = undefined;
  player.recentPlacedBlocks = [];
  player.lastSneaking = false;
  player.isFirstPacket = true;
  player.packetTimestamps = [];
  player.placeCountWindow = 0;
  player.breakCountWindow = 0;
  player.lastBreakResetTime = now;
  player.lastBreakTime = 0;
  player.lastAttackTime = 0;
  player.nextAllowedAttackAt = 0;
  player.lastHitPacketTime = 0;
  player.rawAttackTimestamps = [];
  player.rawAttackIntervals = [];
  player.attackIntervals = [];
  player.edgeSafeActive = false;
  player.edgeHoldStart = undefined;
  player.edgeBroken = false;
  player.edgeBrokenAt = undefined;
  player.edgeDisableUntil = undefined;
  if (initialPos) {
    player.lastPos = { ...initialPos };
    player.lastGroundY = initialPos.y;
    player.lastLegitGroundedPos = { ...initialPos };
    player.lastPosTime = now;
  }
  TeleportDetector.clearHistory(player);
  if (initialPos) {
    player.posHistory = [{ pos: { ...initialPos }, timestamp: now }];
  }
}
