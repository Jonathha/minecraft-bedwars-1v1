import { WebSocket } from 'ws';
import { ServerPlayerData, CheckResult, Vector3D } from './types';
import { getRoomBlocksMapId, isServerRayBlockedByVoxels, isSolidBlockOnServer } from './serverWorldBlocks';
import { getBedCellsForTeam, MapId } from '../../src/shared/arenaMaps';

const EYE_HEIGHT = 1.62;
const BLOCK_FACES: Array<[number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function isAimingAtTargetBox3D(
  player: ServerPlayerData,
  targetX: number,
  targetY: number,
  targetZ: number,
  minDistThreshold: number,
  maxAngleDeg = 46
): boolean {
  const eyeX = player.lastPos.x;
  const eyeY = player.lastPos.y + EYE_HEIGHT;
  const eyeZ = player.lastPos.z;

  const dX = targetX - eyeX;
  const dZ = targetZ - eyeZ;
  const horizDist = Math.hypot(dX, dZ);
  if (horizDist <= minDistThreshold && Math.abs(targetY - eyeY) <= 1.6) return true;

  const yaw = player.lastRot || 0;
  if (player.lastPitch === undefined) {
    if (horizDist <= minDistThreshold) return true;
    const lookX = -Math.sin(yaw);
    const lookZ = -Math.cos(yaw);
    const dot2D = lookX * (dX / horizDist) + lookZ * (dZ / horizDist);
    return dot2D >= Math.cos((maxAngleDeg * Math.PI) / 180);
  }

  const pitch = player.lastPitch;
  const cosPitch = Math.cos(pitch);
  const lx = -Math.sin(yaw) * cosPitch;
  const ly = Math.sin(pitch);
  const lz = -Math.cos(yaw) * cosPitch;

  // Test center + 6 face centers of the target block so corner aiming never false-positives
  const samplePoints: Array<[number, number, number]> = [
    [targetX, targetY, targetZ],
    [targetX + 0.45, targetY, targetZ],
    [targetX - 0.45, targetY, targetZ],
    [targetX, targetY + 0.45, targetZ],
    [targetX, targetY - 0.45, targetZ],
    [targetX, targetY, targetZ + 0.45],
    [targetX, targetY, targetZ - 0.45],
  ];

  let bestDot = -1;
  for (const [sx, sy, sz] of samplePoints) {
    const vx = sx - eyeX;
    const vy = sy - eyeY;
    const vz = sz - eyeZ;
    const vLen = Math.hypot(vx, vy, vz);
    if (vLen < 0.01) return true;
    const dot3 = (lx * vx + ly * vy + lz * vz) / vLen;
    if (dot3 > bestDot) bestDot = dot3;
  }

  return bestDot >= Math.cos((maxAngleDeg * Math.PI) / 180);
}

function distEyeToBlockAABB(
  eye: { x: number; y: number; z: number },
  bx: number,
  by: number,
  bz: number,
  topOffset = 0.5
): number {
  const cx = Math.max(bx - 0.5, Math.min(eye.x, bx + 0.5));
  const cy = Math.max(by - 0.5, Math.min(eye.y, by + topOffset));
  const cz = Math.max(bz - 0.5, Math.min(eye.z, bz + 0.5));
  return Math.hypot(cx - eye.x, cy - eye.y, cz - eye.z);
}

export function validateBedBreak(
  ws: WebSocket & { id?: string; team?: 'red' | 'blue' },
  player: ServerPlayerData,
  targetTeam: 'red' | 'blue',
  match: { redBed: boolean; blueBed: boolean; blocks?: Array<{ x: number; y: number; z: number }>; mapId?: MapId }
): CheckResult {
  if (targetTeam !== 'red' && targetTeam !== 'blue') return { allowed: false };
  if (ws.team && ws.team === targetTeam) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Friendly Bed Destruction / Self Bed Break',
        weight: 3.0,
        details: `Attempted to break own team bed (${targetTeam})`,
        timestamp: Date.now(),
      },
    };
  }

  const bedIntact = targetTeam === 'red' ? match.redBed : match.blueBed;
  if (!bedIntact) {
    return { allowed: false };
  }

  const sign = targetTeam === 'red' ? 1 : -1;
  const mapId = getRoomBlocksMapId(match.blocks, match.mapId);
  const halves = getBedCellsForTeam(mapId, targetTeam);
  const eye = {
    x: player.lastPos.x,
    y: player.lastPos.y + EYE_HEIGHT,
    z: player.lastPos.z,
  };

  let closerHalf = halves[0];
  let minEyeDist = Infinity;
  for (const half of halves) {
    const d = distEyeToBlockAABB(eye, half.x, half.y, half.z, 0.0625);
    if (d < minEyeDist) {
      minEyeDist = d;
      closerHalf = half;
    }
  }

  if (minEyeDist > 5.65) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Bed Break Reach / Far Distance',
        weight: 5.0,
        details: `Attempted to break bed from ${minEyeDist.toFixed(2)}m away (max: 5.65m)`,
        timestamp: Date.now(),
      },
    };
  }

  const aimingAtEitherHalf = halves.some((half) =>
    isAimingAtTargetBox3D(player, half.x, half.y - 0.2, half.z, 0.75, 48)
  );
  if (!aimingAtEitherHalf) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Bed Break Angle / No-Look',
        weight: 2.5,
        details: `Tentativa de quebrar a cama em (${closerHalf.x}, ${closerHalf.y}, ${closerHalf.z}) sem olhar na direção dela.`,
        timestamp: Date.now(),
      },
    };
  }

  // A cama só pode ser quebrada se ao menos uma face estiver exposta e com linha de visão desobstruída
  const bedHalvesFaces: Array<{ half: { x: number; y: number; z: number }; faces: Array<[number, number, number]> }> = [
    {
      half: halves[0],
      faces: [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -sign]],
    },
    {
      half: halves[1],
      faces: [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, sign]],
    },
  ];

  let hasVisibleExposedFace = false;
  for (const entry of bedHalvesFaces) {
    for (const [fx, fy, fz] of entry.faces) {
      const nx = entry.half.x + fx;
      const ny = entry.half.y + fy;
      const nz = entry.half.z + fz;
      if (isSolidBlockOnServer(nx, ny, nz, match.blocks)) continue;
      const facePoint = {
        x: entry.half.x + fx * 0.52,
        y: entry.half.y + fy * 0.52,
        z: entry.half.z + fz * 0.52,
      };
      if (!isServerRayBlockedByVoxels(eye, facePoint, match.blocks)) {
        hasVisibleExposedFace = true;
        break;
      }
    }
    if (hasVisibleExposedFace) break;
  }

  if (!hasVisibleExposedFace) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Bed Break Occluded / Through Wall',
        weight: 2.0,
        details: 'Tentativa de quebrar cama sem face exposta ou bloqueada por blocos.',
        timestamp: Date.now(),
      },
    };
  }

  return { allowed: true };
}

export function validateBlockBreak(
  player: ServerPlayerData,
  pos: Vector3D,
  roomBlocks?: Array<{ x: number; y: number; z: number }>
): CheckResult {
  const now = Date.now();
  if (!player.lastBreakResetTime || now - player.lastBreakResetTime > 1000) {
    player.lastBreakResetTime = now;
    player.breakCountWindow = 0;
  }
  player.breakCountWindow = (player.breakCountWindow || 0) + 1;

  // Intervalo mínimo físico entre quebras (bloco mais rápido é lã com tesoura = 150ms; 95ms absorve jitter sem permitir Nuker/FastBreak)
  const breakDeltaMs = player.lastBreakTime ? now - player.lastBreakTime : 9999;
  if (breakDeltaMs < 95 || player.breakCountWindow > 8) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Nuker / FastBreak Burst',
        weight: 3.0,
        details: `Quebra rápida anômala (${player.breakCountWindow} blocos/s, intervalo=${breakDeltaMs}ms)`,
        timestamp: now,
      },
    };
  }

  const rx = Math.round(pos.x);
  const ry = Math.round(pos.y);
  const rz = Math.round(pos.z);

  const eye = {
    x: player.lastPos.x,
    y: player.lastPos.y + EYE_HEIGHT,
    z: player.lastPos.z,
  };
  const dist = distEyeToBlockAABB(eye, rx, ry, rz, 0.5);

  if (dist > 5.65) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Block Break Reach / Far Mining',
        weight: 3.5,
        details: `Attempted to break block at (${rx}, ${ry}, ${rz}) from ${dist.toFixed(2)}m away`,
        timestamp: now,
      },
    };
  }

  // Só blocos colocados por jogadores (os do servidor) podem ser quebrados
  if (!roomBlocks) return { allowed: false };
  const idx = roomBlocks.findIndex(
    b => Math.round(b.x) === rx && Math.round(b.y) === ry && Math.round(b.z) === rz
  );
  if (idx === -1) return { allowed: false };

  if (!isAimingAtTargetBox3D(player, rx, ry, rz, 0.8, 46)) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Block Break Angle / No-Look',
        weight: 2.0,
        details: `Tentativa de quebrar bloco em (${rx}, ${ry}, ${rz}) sem olhar para ele.`,
        timestamp: now,
      },
    };
  }

  let hasVisibleExposedFace = false;
  for (const [fx, fy, fz] of BLOCK_FACES) {
    if (isSolidBlockOnServer(rx + fx, ry + fy, rz + fz, roomBlocks)) continue;
    const facePoint = {
      x: rx + fx * 0.52,
      y: ry + fy * 0.52,
      z: rz + fz * 0.52,
    };
    if (!isServerRayBlockedByVoxels(eye, facePoint, roomBlocks)) {
      hasVisibleExposedFace = true;
      break;
    }
  }

  if (!hasVisibleExposedFace) {
    return {
      allowed: false,
      violation: {
        category: 'PLACEMENT',
        rule: 'Block Break Occluded / Through Wall',
        weight: 1.5,
        details: `Tentativa de quebrar bloco obstruído em (${rx}, ${ry}, ${rz}).`,
        timestamp: now,
      },
    };
  }

  player.lastBreakTime = now;
  roomBlocks.splice(idx, 1);
  return { allowed: true };
}
