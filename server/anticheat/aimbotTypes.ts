import type { Vector3D } from './types';

export interface ServerRotationSample {
  yaw: number;
  timestamp: number;
  deltaYaw: number;
  accelYaw: number;
}

export interface AimbotTrackingSample {
  offset: number;
  attackerPos: Vector3D;
  targetPos: Vector3D;
  yaw: number;
}

export interface ServerAimbotState {
  samples: ServerRotationSample[];
  suspicionBuffer: number;
  lastAnalysisTime: number;
  totalAnalyses: number;
  flagCount: number;
  centerOffsets: number[];
  trackingSamples?: AimbotTrackingSample[];
  lastConfirmedAimbotTime?: number;
}

export interface AimbotAnalysisResult {
  detected: boolean;
  confidence: number;
  suspicionScore: number;
  reason: string;
  metrics: {
    gcdError?: number;
    snapRatio?: number;
    trackingStdDev?: number;
  };
}

export const AIMBOT_BUFFER_THRESHOLD = 6.0;
export const AIMBOT_BUFFER_DECAY = 0.12;
export const AIMBOT_SAMPLE_WINDOW = 20;
