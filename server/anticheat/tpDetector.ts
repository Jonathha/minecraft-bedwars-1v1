import { ServerPlayerData, Vector3D, CheckResult } from './types';

/**
 * Server-Side Anti-Teleport Detector (Anti-TP)
 * Maintains a 3-second rolling position history buffer per player.
 * Validates whether a player moved an impossible distance in under 2 seconds.
 * Includes lag & network jitter protection to prevent false positives for legitimate players.
 */
export class TeleportDetector {
  private static readonly HISTORY_WINDOW_MS = 3500; // Keep player states for 3.5 seconds
  private static readonly CHECK_WINDOW_MS = 3000; // Validate teleports within a 3-second window

  public static checkTeleport(player: ServerPlayerData, newPos: Vector3D, now: number): CheckResult {
    if (player.teleportBypassUntil && now < player.teleportBypassUntil) {
      player.posHistory = [{ pos: { ...newPos }, timestamp: now }];
      return { allowed: true };
    }

    if (!player.posHistory) {
      player.posHistory = [];
    }

    const prevPos = player.lastPos;
    const timeSinceLastPacket = now - player.lastPosTime;
    const isKnockbackActive = Boolean(player.knockbackUntil && now < player.knockbackUntil);

    // Only bypass genuine downward falls into the arena void (never lobby movement or horizontal/upward teleports)
    if (prevPos) {
      const gapHoriz = Math.hypot(newPos.x - prevPos.x, newPos.z - prevPos.z);
      const gapY = newPos.y - prevPos.y;
      const isDownwardVoidFall = prevPos.y < 3 && newPos.y < prevPos.y && gapHoriz < 5.0 && gapY <= 0.5;
      if (isDownwardVoidFall) {
        player.posHistory = [{ pos: { ...newPos }, timestamp: now }];
        return { allowed: true };
      }

      // Direct check when a long Fake Lag pause exceeded the history buffer
      if (timeSinceLastPacket > this.CHECK_WINDOW_MS && !isKnockbackActive) {
        if (gapHoriz > 7.5 || gapY > 2.2) {
          return {
            allowed: false,
            setbackPos: { ...prevPos },
            violation: {
              category: 'TELEPORT',
              rule: 'Fake Lag / Delayed Teleport',
              weight: 10.0,
              details: `Teleporte após pausa longa (${(timeSinceLastPacket / 1000).toFixed(2)}s): Horizontal=${gapHoriz.toFixed(1)}m, dY=${gapY.toFixed(1)}m`,
              timestamp: now,
            },
          };
        }
      }
    }

    // 1. Maintain rolling history buffer
    player.posHistory.push({ pos: { ...newPos }, timestamp: now });
    player.posHistory = player.posHistory.filter((entry) => now - entry.timestamp <= this.HISTORY_WINDOW_MS);

    if (player.posHistory.length < 2) {
      return { allowed: true };
    }

    const pingMargin = player.lastPing ? Math.min(2.4, (player.lastPing / 1000) * 6.0) : 0;

    // 2. Analyze position delta against states recorded within the 3-second window
    for (const pastEntry of player.posHistory) {
      const elapsedMs = now - pastEntry.timestamp;

      if (elapsedMs >= 120 && elapsedMs <= this.CHECK_WINDOW_MS) {
        const dX = newPos.x - pastEntry.pos.x;
        const dY = newPos.y - pastEntry.pos.y;
        const dZ = newPos.z - pastEntry.pos.z;
        const elapsedSec = elapsedMs / 1000;

        const distHoriz = Math.hypot(dX, dZ);
        const maxAllowedHoriz = Math.max(8.5 * elapsedSec + 3.2 + pingMargin, 6.2 + pingMargin);

        const maxAllowedUpward = Math.max(8.0 * elapsedSec + 2.8 + pingMargin * 0.5, 4.0);
        const isUpwardTP = dY > maxAllowedUpward && !isKnockbackActive;
        const isHorizTP = distHoriz > maxAllowedHoriz;

        if (isHorizTP || isUpwardTP) {
          const violationDist = isHorizTP ? distHoriz : dY;
          return {
            allowed: false,
            setbackPos: prevPos ? { ...prevPos } : undefined,
            violation: {
              category: 'TELEPORT',
              rule: 'Auto-TP / Illegal Teleportation',
              weight: 12.0,
              details: `Auto-TP / Teleporte Ilícito: Movimentou ${violationDist.toFixed(1)}m em ${elapsedSec.toFixed(2)}s (Horizontal: ${distHoriz.toFixed(1)}m, dY: ${dY.toFixed(1)}m)`,
              timestamp: now,
            },
          };
        }
      }
    }

    return { allowed: true };
  }

  /**
   * Clears position history for a player when a legitimate server teleport occurs (e.g., match start, respawn)
   */
  public static clearHistory(player: ServerPlayerData): void {
    player.posHistory = [];
  }
}
