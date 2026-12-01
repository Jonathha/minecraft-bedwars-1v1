export type ReplayTeam = 'red' | 'blue';

export interface ReplayHeldItem {
  id: string;
  type?: string;
  blockType?: number;
}

export type ReplayEvent =
  | {
      t: number;
      type: 'move';
      team: ReplayTeam;
      pos: { x: number; y: number; z: number };
      yaw: number;
      pitch: number;
      sneaking?: boolean;
      heldItem?: ReplayHeldItem | null;
      armorTier?: number;
    }
  | { t: number; type: 'swing'; team: ReplayTeam }
  | {
      t: number;
      type: 'hit';
      attackerTeam: ReplayTeam;
      targetTeam: ReplayTeam;
      damage: number;
      yaw: number;
      pitch: number;
      pos?: { x: number; y: number; z: number };
    }
  | {
      t: number;
      type: 'damage';
      targetTeam: ReplayTeam;
      damage: number;
      dir?: { x: number; y: number; z: number };
    }
  | { t: number; type: 'death'; team: ReplayTeam }
  | { t: number; type: 'respawn'; team: ReplayTeam; pos: { x: number; y: number; z: number } }
  | { t: number; type: 'teleport'; team: ReplayTeam; pos: { x: number; y: number; z: number } }
  | { t: number; type: 'block_place'; block: { x: number; y: number; z: number; type: number } }
  | { t: number; type: 'block_break'; pos: { x: number; y: number; z: number } }
  | { t: number; type: 'bed_break'; team: ReplayTeam; by: ReplayTeam };

export interface ClientReplayData {
  roomId: string;
  durationMs: number;
  finalKillAtMs: number;
  winnerTeam?: ReplayTeam;
  reason: string;
  myTeam: ReplayTeam;
  killerTeam: ReplayTeam;
  alreadyReported: boolean;
  players: {
    red: { name: string };
    blue: { name: string };
  };
  events: ReplayEvent[];
}

export type ReplayCameraMode = 'killer' | 'victim';

export interface ReplayUiState {
  active: boolean;
  roomId: string;
  isPlaying: boolean;
  playbackMs: number;
  durationMs: number;
  finalKillAtMs: number;
  speed: 0.5 | 1 | 2;
  cameraMode: ReplayCameraMode;
  focusedPlayerName: string;
  killerName: string;
  victimName: string;
}
