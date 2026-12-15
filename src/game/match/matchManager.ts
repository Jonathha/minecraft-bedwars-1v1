import * as THREE from 'three';
import { MapId, MatchInfo, QueueMode, Team } from '../../types/game';
import { MatchPerformanceStats } from '../../types/ranking';
import { sounds } from '../audio/soundManager';
import { ArenaLocations } from '../world/arenaBuilder';
import { PlayerController } from '../player/playerController';
import { BotOpponent } from '../entities/botOpponent';
import { hasBedsOnMap } from '../../shared/arenaMaps';

export const PLAYER_RESPAWN_DELAY_MS = 3000;

export class MatchManager {
  public matchInfo: MatchInfo = {
    roomId: '', myTeam: 'red', opponentName: 'Player 2',
    redBed: true, blueBed: true, redAlive: true, blueAlive: true
  };
  public health = 20;
  public armorTier = 0; // 0: none, 1: chain (20%), 2: iron (40%), 3: diamond (60%)
  public hurtFlashUntil = 0;
  public isRespawning = false;
  public respawnUntil = 0;
  public spawnShieldUntil = 0;
  public matchStartedAt = Date.now();
  public stats: MatchPerformanceStats = {
    durationSec: 0,
    kills: 0,
    deaths: 0,
    bedsBroken: 0,
    ownBedLost: false,
    damageDealt: 0,
    damageTaken: 0,
    blocksPlaced: 0,
    blocksBroken: 0,
    finalKill: false,
  };
  private respawnTimer: number | null = null;
  private player: PlayerController;
  private getArenaLocs: () => ArenaLocations | null;
  private onGameOver: (won: boolean, reason?: string) => void;
  private onSyncUI?: () => void;
  private onPlayerRespawn?: () => void;
  private onPlayerDeath?: () => void;

  constructor(
    player: PlayerController,
    getArenaLocs: () => ArenaLocations | null,
    onGameOver: (won: boolean, reason?: string) => void,
    onSyncUI?: () => void,
    onPlayerRespawn?: () => void,
    onPlayerDeath?: () => void
  ) {
    this.player = player;
    this.getArenaLocs = getArenaLocs;
    this.onGameOver = onGameOver;
    this.onSyncUI = onSyncUI;
    this.onPlayerRespawn = onPlayerRespawn;
    this.onPlayerDeath = onPlayerDeath;
  }

  public activateSpawnShield(durationMs = 500) {
    this.spawnShieldUntil = performance.now() + durationMs;
  }

  public hasSpawnShield(): boolean {
    return performance.now() < this.spawnShieldUntil;
  }

  public clearRespawnTimer() {
    if (this.respawnTimer !== null) {
      clearTimeout(this.respawnTimer);
      this.respawnTimer = null;
    }
    this.isRespawning = false;
    this.respawnUntil = 0;
    this.spawnShieldUntil = 0;
  }

  public initMatch(
    roomId: string,
    myTeam: Team,
    opponentName: string,
    mapId: MapId = 'classic',
    mode: QueueMode = 'classic'
  ) {
    this.clearRespawnTimer();
    const hasBeds = hasBedsOnMap(mapId);
    this.matchInfo = {
      roomId, myTeam, opponentName,
      redBed: hasBeds, blueBed: hasBeds, redAlive: true, blueAlive: true,
      mapId, mode,
    };
    this.health = 20;
    this.armorTier = mapId === 'flat_stone' ? 3 : 0;
    this.hurtFlashUntil = 0;
    this.spawnShieldUntil = 0;
    this.matchStartedAt = Date.now();
    this.stats = {
      durationSec: 0,
      kills: 0,
      deaths: 0,
      bedsBroken: 0,
      ownBedLost: false,
      damageDealt: 0,
      damageTaken: 0,
      blocksPlaced: 0,
      blocksBroken: 0,
      finalKill: false,
    };
  }

  public recordBlockPlaced() {
    this.stats.blocksPlaced += 1;
  }

  public recordBlockBroken() {
    this.stats.blocksBroken += 1;
  }

  public recordDamageDealt(amount: number) {
    this.stats.damageDealt += Math.max(0, Math.round(amount));
  }

  public getFinalStatsSnapshot(): MatchPerformanceStats {
    const durationSec = Math.max(1, Math.round((Date.now() - this.matchStartedAt) / 1000));
    const ownBedAlive = this.matchInfo.myTeam === 'red' ? this.matchInfo.redBed : this.matchInfo.blueBed;
    return {
      ...this.stats,
      durationSec,
      ownBedLost: this.stats.ownBedLost || !ownBedAlive,
    };
  }

  public takeDamage(amount: number, dir: THREE.Vector3) {
    if (this.isRespawning || this.health <= 0 || this.hasSpawnShield()) return;
    sounds.playHit();
    this.player.breakMobileEdgeSafety(1000);
    const reduction = this.armorTier === 3 ? 0.6 : this.armorTier === 2 ? 0.4 : this.armorTier === 1 ? 0.2 : 0;
    const finalDamage = Math.max(1, Math.round(amount * (1 - reduction)));
    this.stats.damageTaken += finalDamage;
    this.health = Math.max(0, this.health - finalDamage);
    this.hurtFlashUntil = performance.now() + 260;
    this.player.applyKnockback(dir, 7.2);
    this.onSyncUI?.();
    if (this.health <= 0) this.handlePlayerDeath();
  }

  public handlePlayerDeath() {
    if (this.isRespawning) return;
    sounds.playHit();
    this.stats.deaths += 1;
    this.spawnShieldUntil = 0;
    this.player.setFreeCam(false);
    this.player.clearInputs();
    this.onPlayerDeath?.();
    const myTeam = this.matchInfo.myTeam;
    const bedIntact = myTeam === 'red' ? this.matchInfo.redBed : this.matchInfo.blueBed;

    if (bedIntact) {
      if (this.player.position.y < 8) {
        this.player.position.y = 12;
      }
      this.isRespawning = true;
      this.respawnUntil = performance.now() + PLAYER_RESPAWN_DELAY_MS;
      this.onSyncUI?.();
      this.respawnTimer = window.setTimeout(() => {
        this.respawnTimer = null;
        this.isRespawning = false;
        this.respawnUntil = 0;
        const locs = this.getArenaLocs();
        if (locs) {
          const spawn = myTeam === 'red' ? locs.redSpawn : locs.blueSpawn;
          this.player.teleport(spawn, myTeam === 'red' ? 0 : Math.PI);
          this.health = 20;
          this.onPlayerRespawn?.();
          this.onSyncUI?.();
        }
      }, PLAYER_RESPAWN_DELAY_MS);
    } else {
      if (myTeam === 'red') this.matchInfo.redAlive = false;
      else this.matchInfo.blueAlive = false;
      this.matchInfo.winner = myTeam === 'red' ? 'blue' : 'red';
      sounds.playBedBreak();
      this.onGameOver(false, 'final_kill');
      this.onSyncUI?.();
    }
  }

  public handleOpponentDeath(bot: BotOpponent | null) {
    this.stats.kills += 1;
    const oppTeam: Team = this.matchInfo.myTeam === 'red' ? 'blue' : 'red';
    const bedIntact = oppTeam === 'red' ? this.matchInfo.redBed : this.matchInfo.blueBed;

    if (bedIntact) {
      if (bot) {
        const locs = this.getArenaLocs();
        if (locs) {
          setTimeout(() => bot.respawn(oppTeam === 'red' ? locs.redSpawn : locs.blueSpawn), 3000);
        }
      }
    } else {
      this.stats.finalKill = true;
      if (oppTeam === 'red') this.matchInfo.redAlive = false;
      else this.matchInfo.blueAlive = false;
      this.handleOpponentWin('final_kill');
    }
  }

  public handleBedDestroyed(team: Team, by?: Team) {
    sounds.playBedBreak();
    if (team === 'red') this.matchInfo.redBed = false;
    if (team === 'blue') this.matchInfo.blueBed = false;
    if (team === this.matchInfo.myTeam) {
      this.stats.ownBedLost = true;
    } else if (!by || by === this.matchInfo.myTeam) {
      this.stats.bedsBroken += 1;
    }
    this.onSyncUI?.();
  }

  public handleOpponentWin(reason = 'final_kill') {
    this.clearRespawnTimer();
    this.matchInfo.winner = this.matchInfo.myTeam;
    sounds.playVictory();
    this.onGameOver(true, reason);
    this.onSyncUI?.();
  }
}
