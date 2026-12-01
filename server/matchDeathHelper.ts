import { ServerAntiCheatEngine } from './anticheat/serverAntiCheat';
import type { ServerPlayerData } from './anticheat/types';
import { ClientSocket, MatchRoom, broadcastMatch, endMatchRoom } from './matchmaking';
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

  antiCheat.resetPlayerDeathState(victimId);
  victimData.blockInventory.clear();
  victimData.resources = { iron: 18, gold: 4, diamond: 0, emerald: 0 };
  victimData.lastResourceSyncTime = Date.now();
  victimData.health = 0;
  victimData.airSim = undefined;
  victimData.airStallSimulated = false;
  victimData.stallSimVelX = 0;
  victimData.stallSimVelZ = 0;

  recordReplayEvent(roomId, { type: 'death', team: victimTeam });

  const exclude = excludeVictimBroadcast ? victimWs : undefined;

  if (!ownBedAlive) {
    const oppTeam: 'red' | 'blue' = victimTeam === 'red' ? 'blue' : 'red';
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
