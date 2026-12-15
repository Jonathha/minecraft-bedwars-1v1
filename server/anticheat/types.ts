export interface Vector3D {
  x: number;
  y: number;
  z: number;
}

export type CheckCategory = 'FLY' | 'SPEED' | 'FAKE_LAG' | 'COMBAT' | 'PLACEMENT' | 'TELEPORT';

export interface ServerViolation {
  category: CheckCategory;
  rule: string;
  weight: number;
  details: string;
  timestamp: number;
  expiresAt?: number;
  file?: string;
  error?: string;
  cause?: string;
  playerPos?: Vector3D;
  blockSupport?: string;
  ping?: number;
  fps?: number;
  rttInfo?: string;
}

export interface CheckResult {
  allowed: boolean;
  violation?: ServerViolation;
  setbackPos?: Vector3D;
  rejectReason?: {
    rule: string;
    reason: string;
    file?: string;
    error?: string;
    cause?: string;
  };
}

export interface PositionHistoryEntry {
  pos: Vector3D;
  timestamp: number;
}

export interface ServerPlayerData {
  id: string;
  lastPos: Vector3D;
  lastPosTime: number;
  lastRot: number;
  violationLevel: number;
  violations: ServerViolation[];
  
  // Position History for Anti-TP (3s rolling buffer)
  posHistory: PositionHistoryEntry[];

  // Movement & Fly tracking
  airTicks: number;
  lastGroundY: number;
  lastLegitGroundedPos?: Vector3D;
  lastIllegalFlySpot?: { x: number; y: number; z: number; timestamp: number };
  recentPlacedBlocks?: Array<{ x: number; y: number; z: number; timestamp: number }>;
  
  // Fake Lag & Timer tracking
  packetTimestamps: number[];
  suspendedDuration: number;

  // Combat tracking
  lastAttackTime: number;
  nextAllowedAttackAt?: number;
  lastHitPacketTime?: number;
  attackCountWindow: number;
  lastAttackResetTime: number;
  rawAttackTimestamps?: number[];
  rawAttackIntervals?: number[];
  attackIntervals?: number[];
  autoClickerFlags?: number;
  aimbotFlags?: number;
  lastRejectedAttackTime?: number;

  // Placement tracking
  lastPlaceTime: number;
  placeCountWindow: number;
  lastPlaceResetTime: number;

  // Server-Authoritative Inventory & Resources
  blockInventory: Map<number, number>;
  resources: { iron: number; gold: number; diamond: number; emerald: number };
  maxWeaponDamage?: number;
  goldenApples?: number;
  enderPearls?: number;
  matchStartTime: number;
  lastResourceSyncTime: number;

  // Combat Knockback tracking
  knockbackUntil?: number;

  // Ballistic Jump & Authoritative Air Gravity Simulation tracking
  lastDY?: number;
  hoverTicks?: number;
  airSim?: {
    isAirborne: boolean;
    airStartGroundY: number;
    simY: number;
    simVelY: number;
    airCeilingY: number;
    forcedFallActive: boolean;
  };

  // First packet bypass flag to prevent spawn teleport/speed violations
  isFirstPacket?: boolean;

  // Grace period after a server teleport/setback to prevent cascading false positives
  teleportBypassUntil?: number;
  pendingSetback?: { pos: Vector3D; until: number };

  // Streak tracking for repeated illegal movement attempts
  lastSetbackTime?: number;
  setbackStreak?: number;

  // Lag-tolerant movement violation scores & GrimAC-style confidence buffers
  speedViolationScore?: number;
  speedSamples?: Array<{ dXZ: number; dt: number; timestamp: number }>;
  speedAbusePoints?: number;
  sneakViolationScore?: number;
  sneakStartTime?: number;
  lastUnsneakTime?: number;
  sneakSamples?: Array<{ dXZ: number; dt: number; timestamp: number }>;
  hoverBuffer?: number;
  fallBoostBuffer?: number;
  highJumpBuffer?: number;

  // Real-time telemetry & latency tracking
  lastPing?: number;
  lastLagTime?: number;
  lastFps?: number;
  lastClientGrounded?: boolean;

  // Server-authoritative Ender Pearl tracking
  activePearl?: { origin: Vector3D; throwTime: number; dir: Vector3D };

  // Morte/respawn e spawn definidos pelo servidor
  lastPitch?: number; // inclinação da mira (vem dos pacotes de movimento)
  lastSneaking?: boolean;
  health?: number;
  armorTier?: number;
  lastGravityTickTime?: number;
  airStallSimulated?: boolean;
  stallSimVelX?: number;
  stallSimVelZ?: number;
  lastHeldItem?: { id: string; type?: string; blockType?: number } | null;
  awaitingRespawn?: boolean;
  canRespawnOnDeath?: boolean;
  deathTime?: number;
  spawnAnchor?: Vector3D;
  spawnProtectionUntil?: number;

  // Taxa de quebra de blocos
  breakCountWindow?: number;
  lastBreakResetTime?: number;
  lastBreakTime?: number;

  // Proteção temporária de borda controlada pelo servidor (exclusiva para celular)
  isMobile?: boolean;
  edgeSafeActive?: boolean;
  edgeHoldStart?: number;
  edgeBroken?: boolean;
  edgeBrokenAt?: number;
  edgeDisableUntil?: number;

  // Análise pós-partidas e monitoramento por denúncia
  matchesPlayed?: number;
  cumulativeSuspicion?: number;
  underReportWatch?: {
    reportId: string;
    reason: string;
    reportedAt: number;
    monitorUntil: number;
    reporterId: string;
  };
  persistentWatchlist?: {
    strikes: number;
    suspicionScore: number;
    lastReportId?: string;
    reason?: string;
  };
}
