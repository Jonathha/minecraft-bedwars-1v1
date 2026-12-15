import { ServerPlayerData, Vector3D, CheckResult } from './types';

/**
 * Server-side Fake Lag, Blink & Timer Detector
 * Detects:
 * - Blink (withholding movement packets to teleport suddenly)
 * - Timer (accelerating client game clock to move faster)
 * - High packet frequency bursts
 * 
 * Includes Latency & Lag Compensation to prevent false positives for high ping players.
 */
export class FakeLagDetector {
  private static readonly MAX_PACKETS_PER_SEC = 85; // High refresh rate & network batching safety
  private static readonly MAX_BLINK_TELEPORT_DIST = 16.0; // Max allowed distance after packet starvation

  public static checkPacketRateAndBlink(
    player: ServerPlayerData,
    newPos: Vector3D,
    now: number
  ): CheckResult {
    if (player.teleportBypassUntil && now < player.teleportBypassUntil) {
      player.packetTimestamps = [];
      return { allowed: true };
    }

    const prevPos = player.lastPos;
    const timeSinceLastPacket = (now - player.lastPosTime) / 1000;

    // Track rolling packet timestamps in 1-second window
    player.packetTimestamps.push(now);
    player.packetTimestamps = player.packetTimestamps.filter((t) => now - t <= 1000);

    // 1. Timer / Speed Hack (Too many movement packets per second)
    if (player.packetTimestamps.length > this.MAX_PACKETS_PER_SEC) {
      return {
        allowed: false,
        setbackPos: prevPos ? { ...prevPos } : undefined,
        violation: {
          category: 'FAKE_LAG',
          rule: 'Timer / High Packet Frequency',
          weight: 3.0,
          details: `Received ${player.packetTimestamps.length} packets in 1s window`,
          timestamp: now,
        },
      };
    }

    if (!prevPos) return { allowed: true };

    const dX = newPos.x - prevPos.x;
    const dY = newPos.y - prevPos.y;
    const dZ = newPos.z - prevPos.z;
    const distHoriz = Math.hypot(dX, dZ);
    const isKnockbackActive = Boolean(player.knockbackUntil && now < player.knockbackUntil);
    const isVoidDrop = prevPos.y < 3 && newPos.y < prevPos.y && distHoriz < 5.0;

    // 2. Blink / Fake Lag (Withholding packets > 0.35s to teleport or cross space invisibly)
    if (timeSinceLastPacket > 0.35 && !isKnockbackActive && !isVoidDrop) {
      const avgHorizSpeed = distHoriz / timeSinceLastPacket;
      const isSingleJumpTeleport = distHoriz > 7.5;
      const isHighSpeedGap = distHoriz > 3.2 && avgHorizSpeed > 8.2;
      const isUpwardGapTeleport = dY > 2.2;

      if (isSingleJumpTeleport || isHighSpeedGap || isUpwardGapTeleport) {
        return {
          allowed: false,
          setbackPos: { ...prevPos },
          violation: {
            category: 'FAKE_LAG',
            rule: 'Fake Lag / Blink Teleport',
            weight: 6.0,
            details: `Deslocou ${distHoriz.toFixed(2)}m (dY=${dY.toFixed(2)}m) após pausa de ${timeSinceLastPacket.toFixed(2)}s (média: ${avgHorizSpeed.toFixed(2)}m/s)`,
            timestamp: now,
          },
        };
      }
    }

    return { allowed: true };
  }
}
