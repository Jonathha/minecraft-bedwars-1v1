import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import type { ServerPlayerData } from './anticheat/types';
import { ClientSocket, MatchRoom, broadcastMatch, endMatchRoom, ensureMatchStats } from './matchmaking';
import { recordReplayEvent } from './replayRecorder';

export function resolveAuthoritativePlayerDeath(params: {
  roomId: string;
  match: MatchRoom;
  victimId: string;
  victimTeam: 'red' | 'blue';
  victimData: ServerPlayerData;
  victimWs?: ClientSocket;
  antiCheat: ServerAntiCheatEngine;
  excludeVictimBroadcast?: boolean;
}): void {
  const {
    roomId,
    match,
    victimId,
    victimTeam,
    victimData,
    victimWs,
    antiCheat,
    excludeVictimBroadcast,
  } = params;

  if (match.ended || victimData.awaitingRespawn) return;

  const ownBedAlive = victimTeam === 'blue' ? match.blueBed : match.redBed;
  const oppTeam: 'red' | 'blue' = victimTeam === 'red' ? 'blue' : 'red';
  const stats = ensureMatchStats(match);
  stats[victimTeam].deaths += 1;
  const recentHit = match.lastDamagedBy?.[victimTeam];
  if (recentHit && recentHit.by === oppTeam && Date.now() - recentHit.at <= 9000) {
    stats[oppTeam].kills += 1;
    if (!ownBedAlive) stats[oppTeam].finalKill = true;
    delete match.lastDamagedBy?.[victimTeam];
  }

  antiCheat.resetPlayerDeathState(victimId);
  victimData.blockInventory.clear();
  victimData.resources = match.mapId === 'flat_stone'
    ? { iron: 0, gold: 0, diamond: 0, emerald: 0 }
    : { iron: 18, gold: 4, diamond: 0, emerald: 0 };
  victimData.lastResourceSyncTime = Date.now();
  victimData.health = 0;
  victimData.airSim = undefined;
  victimData.airStallSimulated = false;
  victimData.stallSimVelX = 0;
  victimData.stallSimVelZ = 0;

  recordReplayEvent(roomId, { type: 'death', team: victimTeam });

  const exclude = excludeVictimBroadcast ? victimWs : undefined;

  if (!ownBedAlive) {
    victimData.awaitingRespawn = false;
    victimData.canRespawnOnDeath = false;
    broadcastMatch(roomId, 'player:died', { id: victimId, team: victimTeam }, exclude);
    endMatchRoom(roomId, oppTeam, 'final_kill');
    return;
  }

  victimData.awaitingRespawn = true;
  victimData.canRespawnOnDeath = true;
  victimData.deathTime = Date.now();
  victimData.spawnProtectionUntil = 0;
  broadcastMatch(roomId, 'player:died', { id: victimId, team: victimTeam }, exclude);
}
