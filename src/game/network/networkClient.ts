import { BlockType, MapId, QueueMode, Team } from '../../types/game';
import { resolveMapIdForMode } from '../../shared/arenaMaps';
import { routeIncomingNetworkMessage } from './networkMessageRouter';
import type { NetworkCallbacks } from './networkTypes';

export type { NetworkCallbacks };

function getOrCreateTabSessionId(): string {
  const fallback = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  if (typeof window === 'undefined') return fallback;
  try {
    const existing = window.sessionStorage.getItem('bw_tab_session_id');
    if (existing) return existing;
    window.sessionStorage.setItem('bw_tab_session_id', fallback);
    return fallback;
  } catch {
    return fallback;
  }
}

function getOrCreateClientId(): string {
  const fallback = `cli_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  if (typeof window === 'undefined') return fallback;
  try {
    const existing = window.localStorage.getItem('bw_client_id');
    if (existing) return existing;
    window.localStorage.setItem('bw_client_id', fallback);
    return fallback;
  } catch {
    return fallback;
  }
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  public callbacks: NetworkCallbacks = {};
  private queueTimer: number | null = null;
  private pingInterval: number | null = null;
  public isConnected = false;
  private pendingMatchStart: { roomId: string; spawnPos?: { x: number; y: number; z: number }; mapId?: MapId; mode?: QueueMode } | null = null;
  private currentPing = 0;
  private currentFps = 60;
  private readonly sessionId = getOrCreateTabSessionId();
  private readonly clientId = getOrCreateClientId();
  private activeRoomId: string | null = null;
  private activeTeam: Team | null = null;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.connect();
    this.startPingLoop();
  }

  public getClientId(): string { return this.clientId; }
  public getPing(): number { return this.currentPing; }
  public getFps(): number { return this.currentFps; }
  public setFps(fps: number) { if (fps > 0) this.currentFps = Math.round(fps); }

  private startPingLoop() {
    if (typeof window === 'undefined') return;
    if (this.pingInterval) clearInterval(this.pingInterval);
    this.pingInterval = window.setInterval(() => {
      if (this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send('ping:check', { clientTime: performance.now() });
      }
    }, 1500);
  }

  public connect() {
    if (typeof window === 'undefined') return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host || 'localhost:3000';
    try {
      this.ws = new WebSocket(`${protocol}//${host}/ws`);
      this.ws.onopen = () => {
        this.isConnected = true;
        this.callbacks.onConnectionChange?.(true);
        let savedName = 'Jogador';
        try {
          savedName = window.localStorage.getItem('bw_player_name') || 'Jogador';
        } catch {}
        this.send('session:init', {
          sessionId: this.sessionId,
          clientId: this.clientId,
          name: savedName,
        });
        if (this.pendingMatchStart) {
          this.send('match:start', { ...this.pendingMatchStart, sessionId: this.sessionId, clientId: this.clientId });
          this.pendingMatchStart = null;
        } else if (this.activeRoomId) {
          this.send('match:rejoin', {
            roomId: this.activeRoomId,
            team: this.activeTeam,
            sessionId: this.sessionId,
            clientId: this.clientId,
          });
        }
        // Send instant ping check on connect
        this.send('ping:check', { clientTime: performance.now() });
      };
      this.ws.onmessage = (event) => {
        try {
          this.handleMessage(JSON.parse(event.data));
        } catch {}
      };
      this.ws.onclose = () => {
        this.isConnected = false;
        this.callbacks.onConnectionChange?.(false);
        setTimeout(() => this.connect(), 2000);
      };
    } catch {
      this.isConnected = false;
      this.callbacks.onConnectionChange?.(false);
    }
  }

  private handleMessage(msg: Record<string, unknown>) {
    if ((window as any).addGameLog) (window as any).addGameLog(`[RECV] ${msg.type} ${JSON.stringify(msg)}`);
    if (msg.type === 'ping:reply' && typeof msg.clientTime === 'number') {
      const samplePing = Math.max(1, Math.round(performance.now() - msg.clientTime));
      this.currentPing = this.currentPing === 0 ? samplePing : Math.round(this.currentPing * 0.6 + samplePing * 0.4);
      this.callbacks.onPingUpdate?.(this.currentPing);
    }
    if (msg.type === 'match:found') {
      this.activeRoomId = typeof msg.roomId === 'string' ? msg.roomId : null;
      this.activeTeam = msg.team === 'red' || msg.team === 'blue' ? msg.team : null;
    } else if (msg.type === 'opponent:left' || msg.type === 'match:aborted' || msg.type === 'match:ended') {
      this.activeRoomId = null;
      this.activeTeam = null;
    } else if (msg.type === 'anticheat:ban' || msg.type === 'anticheat:kick') {
      this.clearQueueTimer();
      this.activeRoomId = null;
      this.activeTeam = null;
      this.callbacks.onQueueStatus?.({ inQueue: false });
    }
    routeIncomingNetworkMessage(msg, this.callbacks, () => {
      if (this.queueTimer) clearTimeout(this.queueTimer);
    });
  }

  public send(type: string, data: Record<string, unknown> = {}) {
    if ((window as any).addGameLog) (window as any).addGameLog(`[SEND] ${type} ${JSON.stringify(data)}`);
    if (this.ws && this.isConnected && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, ...data }));
    }
  }

  private clearQueueTimer() {
    if (this.queueTimer) {
      clearInterval(this.queueTimer);
      this.queueTimer = null;
    }
  }

  public joinQueue(playerName = 'Jogador', mode: QueueMode = 'classic') {
    this.clearQueueTimer();
    this.activeRoomId = null;
    this.activeTeam = null;
    if (this.isConnected) {
      this.send('queue:join', { name: playerName, mode, sessionId: this.sessionId, clientId: this.clientId });
      this.callbacks.onQueueStatus?.({
        inQueue: true,
        phase: 'waiting',
        waitRemainingMs: 8000,
        totalWaitMs: 8000,
        opponentFound: false,
        position: 1,
      });
      return;
    }

    // Offline fallback only if WebSocket is unavailable
    const startedAt = performance.now();
    const waitMs = 20000 + Math.floor(Math.random() * 6000);
    const startMs = 1200;
    const offlineMapId = resolveMapIdForMode(mode);
    this.callbacks.onQueueStatus?.({
      inQueue: true,
      phase: 'waiting',
      waitRemainingMs: waitMs,
      totalWaitMs: waitMs,
      opponentFound: false,
    });
    this.queueTimer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      if (elapsed < waitMs) {
        this.callbacks.onQueueStatus?.({
          inQueue: true,
          phase: 'waiting',
          waitRemainingMs: Math.max(0, waitMs - elapsed),
          totalWaitMs: waitMs,
          opponentFound: false,
        });
      } else if (elapsed < waitMs + startMs) {
        this.callbacks.onQueueStatus?.({
          inQueue: true,
          phase: 'starting',
          waitRemainingMs: Math.max(0, waitMs + startMs - elapsed),
          totalWaitMs: startMs,
          opponentFound: false,
          opponentName: 'Alex (Bot)',
        });
      } else {
        this.clearQueueTimer();
        this.callbacks.onQueueStatus?.({ inQueue: false });
        this.callbacks.onMatchFound?.(`practice_${Date.now()}`, 'red', 'Alex (Bot)', offlineMapId, mode);
      }
    }, 200);
  }

  public leaveQueue() {
    this.clearQueueTimer();
    this.send('queue:leave');
    this.callbacks.onQueueStatus?.({ inQueue: false });
  }

  public sendMove(
    pos: { x: number; y: number; z: number },
    rot: number,
    keys?: { forward: boolean; backward: boolean; left: boolean; right: boolean; jump: boolean; sneak: boolean; flyKey: boolean },
    isGrounded?: boolean,
    dt?: number,
    velocity?: { x: number; y: number; z: number },
    isTeleport?: boolean,
    pitch?: number,
    heldItem?: { id: string; type?: string; blockType?: number } | null,
    armorTier?: number,
    isMobile?: boolean
  ) {
    this.send('player:move', {
      pos,
      rot,
      keys,
      isGrounded,
      dt,
      velocity,
      isTeleport,
      pitch,
      heldItem,
      armorTier,
      isMobile,
      ping: this.currentPing,
      fps: this.currentFps
    });
  }
  public sendSwing() { this.send('player:swing'); }
  public sendTeleport(pos: { x: number; y: number; z: number }) { this.send('player:teleport', { pos }); }
  public sendBlockPlace(block: {
    x: number;
    y: number;
    z: number;
    type: BlockType;
    isVisual?: boolean;
    faceNormal?: { x: number; y: number; z: number };
    cameraDir?: { x: number; y: number; z: number };
    cameraPos?: { x: number; y: number; z: number };
  }) { this.send('block:place', { block }); }
  public sendShopBuy(purchase: { itemId: string; costType: string; costAmount: number; count: number; blockType?: number }) { this.send('shop:buy', { purchase }); }
  public sendRespawn(spawnPos?: { x: number; y: number; z: number }) { this.send('player:respawn', { spawnPos }); }
  public sendBlockBreak(pos: { x: number; y: number; z: number }) { this.send('block:break', { pos }); }
  public sendBedBreak(team: Team) { this.send('bed:break', { team }); }
  public sendHit(
    targetTeam: Team,
    damage: number,
    dir: { x: number; y: number; z: number },
    targetPos?: { x: number; y: number; z: number },
    lookDir?: { x: number; y: number; z: number },
    yaw?: number,
    pitch?: number
  ) {
    this.send('combat:hit', { targetTeam, damage, dir, targetPos, lookDir, yaw, pitch });
  }
  public sendDeath() { this.send('player:death'); }
  public sendReport(reason: string, details = '', roomId?: string) {
    this.send('match:report', { reason, details, roomId });
  }
  public requestReplay(roomId: string) {
    this.send('replay:request', { roomId });
  }
  public sendReplayReport(roomId: string, reason: string, details = '') {
    this.send('replay:report', { roomId, reason, details });
  }
  public requestMailbox() {
    this.send('mailbox:request');
  }
  public markMailboxRead() {
    this.send('mailbox:mark_read');
  }
  public requestRanking(playerName?: string) {
    this.send('rank:request', playerName ? { name: playerName } : {});
  }
  public sendRankedBotEnd(won: boolean, stats: Record<string, unknown>) {
    this.send('match:bot_end', { won, stats });
  }
  public leaveMatch() {
    if (this.queueTimer) clearTimeout(this.queueTimer);
    this.activeRoomId = null;
    this.activeTeam = null;
    this.pendingMatchStart = null;
    this.send('match:leave');
  }
  public sendMatchStart(
    roomId: string,
    spawnPos?: { x: number; y: number; z: number },
    mapId?: MapId,
    mode?: QueueMode
  ) {
    this.activeRoomId = roomId;
    if (this.ws && this.isConnected && this.ws.readyState === WebSocket.OPEN) {
      this.send('match:start', { roomId, spawnPos, mapId, mode, sessionId: this.sessionId, clientId: this.clientId });
    } else {
      this.pendingMatchStart = { roomId, spawnPos, mapId, mode };
    }
  }
}
