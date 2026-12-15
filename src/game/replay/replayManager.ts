import * as THREE from 'three';
import { BlockType, HotbarItem, Team } from '../../types/game';
import { ClientReplayData, ReplayCameraMode, ReplayEvent, ReplayHeldItem, ReplayTeam, ReplayUiState } from '../../types/replay';
import { CharacterMesh, createCharacterModel } from '../graphics/characterModel';
import { clearEngineScene } from '../match/engineStateTransitions';
import { buildBedWarsArena } from '../world/arenaBuilder';
import { getBedCellsForTeam } from '../../shared/arenaMaps';
import { sounds } from '../audio/soundManager';
import type { GameEngine } from '../gameEngine';

interface ReplayActorState {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  sneaking: boolean;
  alive: boolean;
  isMoving: boolean;
  hurtTimer: number;
  swingTimer: number;
  heldItem: ReplayHeldItem | null;
  armorTier: number;
}

const DEFAULT_SPAWN_RED = { x: 0, y: 10.5, z: 21 };
const DEFAULT_SPAWN_BLUE = { x: 0, y: 10.5, z: -21 };

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a);
  return a + diff * t;
}

function toFirstPersonHotbarItem(item: ReplayHeldItem | null): HotbarItem | null {
  if (!item) return null;
  const type =
    item.type === 'weapon' || item.type === 'tool' || item.type === 'block' || item.type === 'utility'
      ? item.type
      : item.blockType !== undefined
        ? 'block'
        : 'weapon';
  return {
    id: item.id,
    name: item.id,
    type,
    blockType: item.blockType as BlockType | undefined,
    count: 1,
  };
}

export class ReplayManager {
  public data: ClientReplayData | null = null;
  public isActive = false;
  public isPlaying = false;
  public playbackMs = 0;
  public speed: 0.5 | 1 | 2 = 1;
  public cameraMode: ReplayCameraMode = 'killer';
  public watchedOnce = false;

  private redMesh: CharacterMesh | null = null;
  private blueMesh: CharacterMesh | null = null;
  private actors: Record<ReplayTeam, ReplayActorState> = {
    red: this.makeInitialActor('red'),
    blue: this.makeInitialActor('blue'),
  };
  private moveEventsByTeam: Record<ReplayTeam, Array<Extract<ReplayEvent, { type: 'move' }>>> = {
    red: [],
    blue: [],
  };
  private hitEventsByTeam: Record<ReplayTeam, Array<Extract<ReplayEvent, { type: 'hit' }>>> = {
    red: [],
    blue: [],
  };
  private lastAppliedEventIdx = -1;
  private animElapsed = 0;
  private cachedRoomId: string | null = null;

  private makeInitialActor(team: ReplayTeam): ReplayActorState {
    const sp = team === 'red' ? DEFAULT_SPAWN_RED : DEFAULT_SPAWN_BLUE;
    return {
      pos: new THREE.Vector3(sp.x, sp.y, sp.z),
      yaw: team === 'red' ? 0 : Math.PI,
      pitch: 0,
      sneaking: false,
      alive: true,
      isMoving: false,
      hurtTimer: 0,
      swingTimer: 0,
      heldItem: { id: 'sword_wood', type: 'weapon' },
      armorTier: 0,
    };
  }

  public getCachedReplay(roomId: string): ClientReplayData | null {
    return this.data && this.cachedRoomId === roomId ? this.data : null;
  }

  public clearCachedReplay(): void {
    this.data = null;
    this.cachedRoomId = null;
    this.watchedOnce = false;
  }

  public start(data: ClientReplayData, engine: GameEngine): void {
    this.data = data;
    this.cachedRoomId = data.roomId;
    this.isActive = true;
    this.watchedOnce = true;
    this.speed = 1;
    this.cameraMode = 'killer';
    this.animElapsed = 0;

    this.moveEventsByTeam = { red: [], blue: [] };
    this.hitEventsByTeam = { red: [], blue: [] };
    for (const ev of data.events) {
      if (ev.type === 'move') {
        this.moveEventsByTeam[ev.team].push(ev);
      } else if (ev.type === 'hit') {
        this.hitEventsByTeam[ev.attackerTeam].push(ev);
      }
    }

    document.exitPointerLock?.();
    engine.state = 'replay';
    const startAt = data.finalKillAtMs > 9000 ? Math.max(0, data.finalKillAtMs - 8000) : 0;
    this.rebuildAndSeek(startAt, engine);
    this.isPlaying = true;
    engine.onSyncUI?.();
  }

  public togglePlayPause(engine: GameEngine): void {
    if (!this.isActive || !this.data) return;
    if (!this.isPlaying && this.playbackMs >= this.data.durationMs - 50) {
      const startAt = this.data.finalKillAtMs > 9000 ? Math.max(0, this.data.finalKillAtMs - 8000) : 0;
      this.rebuildAndSeek(startAt, engine);
      this.isPlaying = true;
    } else {
      this.isPlaying = !this.isPlaying;
    }
    engine.onSyncUI?.();
  }

  public restart(engine: GameEngine, fromStart = true): void {
    if (!this.isActive || !this.data) return;
    const target = fromStart ? 0 : Math.max(0, this.data.finalKillAtMs - 8000);
    this.rebuildAndSeek(target, engine);
    this.isPlaying = true;
    engine.onSyncUI?.();
  }

  public jumpToFinalKill(engine: GameEngine): void {
    if (!this.isActive || !this.data) return;
    const target = Math.max(0, this.data.finalKillAtMs - 8000);
    this.rebuildAndSeek(target, engine);
    this.isPlaying = true;
    engine.onSyncUI?.();
  }

  public seekTo(ms: number, engine: GameEngine): void {
    if (!this.isActive || !this.data) return;
    const clamped = Math.max(0, Math.min(this.data.durationMs, ms));
    if (clamped < this.playbackMs) {
      this.rebuildAndSeek(clamped, engine);
    } else {
      this.advanceTo(clamped, engine, true);
    }
    engine.onSyncUI?.();
  }

  public setSpeed(speed: 0.5 | 1 | 2, engine: GameEngine): void {
    this.speed = speed;
    engine.onSyncUI?.();
  }

  public setCameraMode(mode: ReplayCameraMode, engine: GameEngine): void {
    this.cameraMode = mode;
    this.applyCameraAndModels(engine, 0);
    engine.onSyncUI?.();
  }

  public exit(engine: GameEngine): void {
    this.isActive = false;
    this.isPlaying = false;
    this.cleanupMeshes(engine);
    engine.firstPersonHand.group.visible = false;
    engine.state = 'ended';
    engine.onSyncUI?.();
  }

  private cleanupMeshes(engine: GameEngine): void {
    if (this.redMesh) {
      engine.scene.remove(this.redMesh);
      this.redMesh = null;
    }
    if (this.blueMesh) {
      engine.scene.remove(this.blueMesh);
      this.blueMesh = null;
    }
  }

  private rebuildAndSeek(targetMs: number, engine: GameEngine): void {
    if (!this.data) return;
    this.cleanupMeshes(engine);
    clearEngineScene(engine);
    engine.arenaLocs = buildBedWarsArena(engine.scene, engine.world);

    this.redMesh = createCharacterModel(0xdc2626, 0x1e293b, this.data.players.red.name);
    this.redMesh.userData.isSceneActor = true;
    this.blueMesh = createCharacterModel(0x2563eb, 0x1e293b, this.data.players.blue.name);
    this.blueMesh.userData.isSceneActor = true;
    engine.scene.add(this.redMesh);
    engine.scene.add(this.blueMesh);
    engine.applyQualityToActiveScene();

    this.actors = {
      red: this.makeInitialActor('red'),
      blue: this.makeInitialActor('blue'),
    };
    this.lastAppliedEventIdx = -1;
    this.playbackMs = 0;

    this.advanceTo(targetMs, engine, true);
    this.sampleTeamPose('red', targetMs);
    this.sampleTeamPose('blue', targetMs);
    this.applyCameraAndModels(engine, 0);
  }

  public update(delta: number, engine: GameEngine): void {
    if (!this.isActive || !this.data) return;
    const dt = Math.min(delta, 0.05);
    this.animElapsed += dt;

    if (this.isPlaying) {
      const nextMs = Math.min(this.data.durationMs, this.playbackMs + dt * 1000 * this.speed);
      this.advanceTo(nextMs, engine, false);
      if (nextMs >= this.data.durationMs) {
        this.isPlaying = false;
        engine.onSyncUI?.();
      }
    }

    this.sampleTeamPose('red', this.playbackMs);
    this.sampleTeamPose('blue', this.playbackMs);
    this.applyCameraAndModels(engine, dt);
  }

  private advanceTo(targetMs: number, engine: GameEngine, silent: boolean): void {
    if (!this.data) return;
    const events = this.data.events;
    const focusedTeam = this.getFocusedTeam();

    while (this.lastAppliedEventIdx + 1 < events.length) {
      const ev = events[this.lastAppliedEventIdx + 1];
      if (ev.t > targetMs) break;
      this.lastAppliedEventIdx++;

      if (ev.type === 'block_place') {
        engine.world.setBlock(ev.block.x, ev.block.y, ev.block.z, ev.block.type as BlockType);
      } else if (ev.type === 'block_break') {
        engine.world.removeBlock(ev.pos.x, ev.pos.y, ev.pos.z);
      } else if (ev.type === 'bed_break') {
        const cells = getBedCellsForTeam(engine.arenaLocs?.mapId, ev.team);
        for (const c of cells) {
          engine.world.removeBlock(c.x, c.y, c.z);
        }
        if (!silent) sounds.playBedBreak();
      } else if (ev.type === 'death') {
        this.actors[ev.team].alive = false;
        this.actors[ev.team].hurtTimer = 0;
        if (!silent) sounds.playHit();
      } else if (ev.type === 'respawn') {
        this.actors[ev.team].alive = true;
        this.actors[ev.team].pos.set(ev.pos.x, ev.pos.y, ev.pos.z);
        this.actors[ev.team].hurtTimer = 0;
      } else if (ev.type === 'teleport') {
        this.actors[ev.team].pos.set(ev.pos.x, ev.pos.y, ev.pos.z);
        if (!silent) sounds.playTeleport();
      } else if (ev.type === 'swing') {
        this.actors[ev.team].swingTimer = 0.25;
        if (!silent && ev.team === focusedTeam) {
          engine.firstPersonHand.swing();
        }
      } else if (ev.type === 'hit') {
        this.actors[ev.attackerTeam].swingTimer = 0.25;
        this.actors[ev.attackerTeam].yaw = ev.yaw;
        this.actors[ev.attackerTeam].pitch = ev.pitch;
        if (!silent) {
          sounds.playHit();
          if (ev.attackerTeam === focusedTeam) {
            engine.firstPersonHand.swing();
          }
        }
      } else if (ev.type === 'damage') {
        this.actors[ev.targetTeam].hurtTimer = 0.42;
      } else if (ev.type === 'move') {
        const actor = this.actors[ev.team];
        if (ev.heldItem !== undefined) actor.heldItem = ev.heldItem;
        if (ev.armorTier !== undefined) actor.armorTier = ev.armorTier;
        actor.sneaking = Boolean(ev.sneaking);
      }
    }

    this.playbackMs = targetMs;
  }

  private sampleTeamPose(team: ReplayTeam, timeMs: number): void {
    const actor = this.actors[team];
    const moves = this.moveEventsByTeam[team];
    if (moves.length === 0) return;

    // Binary search for latest move event <= timeMs
    let lo = 0;
    let hi = moves.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (moves[mid].t <= timeMs) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    const curr = moves[idx];
    const next = idx + 1 < moves.length ? moves[idx + 1] : null;

    let posX = curr.pos.x;
    let posY = curr.pos.y;
    let posZ = curr.pos.z;
    let yaw = curr.yaw;
    let pitch = curr.pitch;
    let moving = false;

    if (next && next.t > curr.t && next.t - curr.t <= 350) {
      const jumpDist = Math.hypot(next.pos.x - curr.pos.x, next.pos.y - curr.pos.y, next.pos.z - curr.pos.z);
      if (jumpDist < 4.5) {
        const alpha = Math.max(0, Math.min(1, (timeMs - curr.t) / (next.t - curr.t)));
        posX = curr.pos.x + (next.pos.x - curr.pos.x) * alpha;
        posY = curr.pos.y + (next.pos.y - curr.pos.y) * alpha;
        posZ = curr.pos.z + (next.pos.z - curr.pos.z) * alpha;
        yaw = lerpAngle(curr.yaw, next.yaw, alpha);
        pitch = curr.pitch + (next.pitch - curr.pitch) * alpha;
        moving = jumpDist > 0.02;
      }
    }

    // Override with exact server-recorded hit aim right around hit moments so aim snaps are 100% accurate
    const hits = this.hitEventsByTeam[team];
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (h.t <= timeMs && timeMs - h.t <= 90) {
        yaw = h.yaw;
        pitch = h.pitch;
        break;
      }
    }

    actor.pos.set(posX, posY, posZ);
    actor.yaw = yaw;
    actor.pitch = pitch;
    actor.sneaking = Boolean(curr.sneaking);
    actor.isMoving = moving;
    if (curr.heldItem !== undefined) actor.heldItem = curr.heldItem;
    if (curr.armorTier !== undefined) actor.armorTier = curr.armorTier;
  }

  private getFocusedTeam(): ReplayTeam {
    if (!this.data) return 'blue';
    if (this.cameraMode === 'killer') {
      return this.data.myTeam === 'red' ? 'blue' : 'red';
    }
    return this.data.myTeam;
  }

  private applyCameraAndModels(engine: GameEngine, dt: number): void {
    const focusedTeam = this.getFocusedTeam();
    const focusedActor = this.actors[focusedTeam];

    const eyeOffset = focusedActor.sneaking ? 1.48 : 1.62;
    engine.camera.position.set(focusedActor.pos.x, focusedActor.pos.y + eyeOffset, focusedActor.pos.z);
    const quatY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), focusedActor.yaw);
    const quatX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), focusedActor.pitch);
    engine.camera.quaternion.copy(quatY).multiply(quatX);

    if (engine.firstPersonHand) {
      engine.firstPersonHand.group.visible = focusedActor.alive;
      engine.firstPersonHand.setItem(toFirstPersonHotbarItem(focusedActor.heldItem), focusedTeam);
      engine.firstPersonHand.update(dt, focusedActor.isMoving, this.animElapsed);
    }

    const teamPairs: Array<[ReplayTeam, CharacterMesh | null]> = [
      ['red', this.redMesh],
      ['blue', this.blueMesh],
    ];
    for (const [team, mesh] of teamPairs) {
      if (!mesh) continue;
      const actor = this.actors[team];
      if (actor.hurtTimer > 0) actor.hurtTimer = Math.max(0, actor.hurtTimer - dt);
      if (actor.swingTimer > 0) actor.swingTimer = Math.max(0, actor.swingTimer - dt);

      const isFocused = team === focusedTeam;
      mesh.visible = actor.alive && !isFocused;
      if (mesh.visible) {
        mesh.position.copy(actor.pos);
        mesh.rotation.y = actor.yaw + Math.PI;
        mesh.setHeldItem?.(actor.heldItem, team);
        mesh.setArmorTier?.(actor.armorTier);
        mesh.updateAnimation(this.animElapsed, actor.isMoving, 8, {
          hurtProgress: actor.hurtTimer > 0 ? 1 - actor.hurtTimer / 0.42 : 0,
          swingProgress: actor.swingTimer > 0 ? 1 - actor.swingTimer / 0.25 : 0,
          isSneaking: actor.sneaking,
          headPitch: -actor.pitch,
        });
      }
    }
  }

  public getUiState(): ReplayUiState {
    if (!this.data || !this.isActive) {
      return {
        active: false,
        roomId: '',
        isPlaying: false,
        playbackMs: 0,
        durationMs: 0,
        finalKillAtMs: 0,
        speed: 1,
        cameraMode: 'killer',
        focusedPlayerName: '',
        killerName: '',
        victimName: '',
      };
    }
    const killerTeam = this.data.killerTeam;
    const victimTeam: ReplayTeam = killerTeam === 'red' ? 'blue' : 'red';
    const focusedTeam = this.getFocusedTeam();
    return {
      active: true,
      roomId: this.data.roomId,
      isPlaying: this.isPlaying,
      playbackMs: this.playbackMs,
      durationMs: this.data.durationMs,
      finalKillAtMs: this.data.finalKillAtMs,
      speed: this.speed,
      cameraMode: this.cameraMode,
      focusedPlayerName: this.data.players[focusedTeam].name,
      killerName: this.data.players[killerTeam].name,
      victimName: this.data.players[victimTeam].name,
    };
  }
}
