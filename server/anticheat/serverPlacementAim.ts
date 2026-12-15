import { ServerPlayerData } from './types';
import { BlockPlacePayload } from './placementDetector';
import { isSolidBlockOnServer } from './serverWorldBlocks';
import { getServerBlockTopY } from './groundCheck';

type Cell = { x: number; y: number; z: number };
type Blocks = Array<Cell> | undefined;

const FACES: Cell[] = [
  { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 },
  { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
];
const EYE_HEIGHT_STAND = 1.62;
const EYE_HEIGHT_SNEAK = 1.48;
const MAX_RAY = 6.2;

// O bloco novo precisa encostar numa FACE de um bloco sólido (diagonal não vale)
export function hasFaceSupport(b: Cell, roomBlocks: Blocks): boolean {
  return FACES.some(f => isSolidBlockOnServer(b.x + f.x, b.y + f.y, b.z + f.z, roomBlocks));
}

export function hasAnyNeighbor(b: Cell, roomBlocks: Blocks): boolean {
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        if (isSolidBlockOnServer(b.x + dx, b.y + dy, b.z + dz, roomBlocks)) return true;
      }
  return false;
}

function rayIntersectAABB(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  minX: number, maxX: number,
  minY: number, maxY: number,
  minZ: number, maxZ: number
): { t: number; nx: number; ny: number; nz: number } | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  let nx = 0, ny = 0, nz = 0;

  if (Math.abs(dx) > 1e-8) {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = s; ny = 0; nz = 0; }
    if (t2 < tmax) tmax = t2;
  } else if (ox < minX || ox > maxX) {
    return null;
  }

  if (Math.abs(dy) > 1e-8) {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = s; nz = 0; }
    if (t2 < tmax) tmax = t2;
  } else if (oy < minY || oy > maxY) {
    return null;
  }

  if (Math.abs(dz) > 1e-8) {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = s; }
    if (t2 < tmax) tmax = t2;
  } else if (oz < minZ || oz > maxZ) {
    return null;
  }

  if (tmax < Math.max(0, tmin) || tmin < 0) return null;
  return { t: tmin, nx, ny, nz };
}

// Célula onde um bloco cairia se o jogador clicasse com essa mira (DDA exata igual ao VoxelWorld.raycast)
function expectedPlaceCell(ox: number, oy: number, oz: number, yaw: number, pitch: number, roomBlocks: Blocks): Cell | null {
  const dx = -Math.sin(yaw) * Math.cos(pitch);
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * Math.cos(pitch);

  const sx = ox + 0.5;
  const sy = oy + 0.5;
  const sz = oz + 0.5;

  let ix = Math.floor(sx);
  let iy = Math.floor(sy);
  let iz = Math.floor(sz);

  const stepX = dx > 0 ? 1 : (dx < 0 ? -1 : 0);
  const stepY = dy > 0 ? 1 : (dy < 0 ? -1 : 0);
  const stepZ = dz > 0 ? 1 : (dz < 0 ? -1 : 0);

  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX = dx > 0 ? (ix + 1 - sx) * tDeltaX : (dx < 0 ? (sx - ix) * tDeltaX : Infinity);
  let tMaxY = dy > 0 ? (iy + 1 - sy) * tDeltaY : (dy < 0 ? (sy - iy) * tDeltaY : Infinity);
  let tMaxZ = dz > 0 ? (iz + 1 - sz) * tDeltaZ : (dz < 0 ? (sz - iz) * tDeltaZ : Infinity);

  let t = 0;
  for (let iter = 0; iter < 64 && t <= MAX_RAY; iter++) {
    if (isSolidBlockOnServer(ix, iy, iz, roomBlocks)) {
      const topY = getServerBlockTopY(ix, iy, iz, roomBlocks);
      const hit = rayIntersectAABB(
        ox, oy, oz,
        dx, dy, dz,
        ix - 0.5, ix + 0.5,
        iy - 0.5, topY,
        iz - 0.5, iz + 0.5
      );
      if (hit && hit.t <= MAX_RAY) {
        return { x: ix + hit.nx, y: iy + hit.ny, z: iz + hit.nz };
      }
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        ix += stepX;
        tMaxX += tDeltaX;
      } else {
        t = tMaxZ;
        iz += stepZ;
        tMaxZ += tDeltaZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        t = tMaxY;
        iy += stepY;
        tMaxY += tDeltaY;
      } else {
        t = tMaxZ;
        iz += stepZ;
        tMaxZ += tDeltaZ;
      }
    }
  }
  return null;
}

function matchesBridgeAssistRay(
  ox: number,
  oy: number,
  oz: number,
  pos: { x: number; y: number; z: number },
  cyaw: number,
  cpitch: number,
  b: Cell,
  roomBlocks: Blocks
): boolean {
  if (cpitch > -0.32) return false;
  const feetY = Math.round(pos.y - 0.5);
  if (b.y !== feetY && b.y !== feetY - 1) return false;

  const bx = Math.floor(pos.x + 0.5);
  const bz = Math.floor(pos.z + 0.5);
  const dx = -Math.sin(cyaw) * Math.cos(cpitch);
  const dy = Math.sin(cpitch);
  const dz = -Math.cos(cyaw) * Math.cos(cpitch);
  const horizLen = Math.hypot(dx, dz);
  if (horizLen <= 0.03 || dy >= -0.1) return false;

  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const s = { x: b.x + sx, y: b.y, z: b.z + sz };
    if (Math.abs(s.x - bx) > 1 || Math.abs(s.z - bz) > 1) continue;
    if (!isSolidBlockOnServer(s.x, s.y, s.z, roomBlocks)) continue;

    const supportTopY = getServerBlockTopY(s.x, s.y, s.z, roomBlocks);
    const t = (supportTopY - oy) / dy;
    if (t <= 0 || t > MAX_RAY) continue;

    const hitX = ox + dx * t;
    const hitZ = oz + dz * t;
    const dirX = -sx;
    const dirZ = -sz;
    const lookDot = (dx * dirX + dz * dirZ) / horizLen;
    if (lookDot < 0.50) continue;

    const along = (hitX - s.x) * dirX + (hitZ - s.z) * dirZ;
    const perp = Math.abs((hitX - b.x) * dirZ - (hitZ - b.z) * dirX);
    if (along >= 0.14 && along <= 1.65 && perp <= 0.68) return true;
  }
  return false;
}

// Confere, pela rotação conhecida pelo servidor, se o jogador está mirando onde está colocando o bloco
export function isAimingAtPlacement(
  player: ServerPlayerData,
  b: Cell | BlockPlacePayload,
  roomBlocks: Blocks
): boolean {
  const pos = player.lastPos;
  const yaw = player.lastRot || 0;
  const pitch = player.lastPitch || 0;

  // Pequena compensação entre pacotes de movimento (50ms) na direção recente do deslocamento
  const originPositions: Array<{ x: number; y: number; z: number }> = [pos];
  const hist = player.posHistory;
  if (hist && hist.length >= 2) {
    const prev = hist[hist.length - 2];
    const dt = Math.max(0.02, (player.lastPosTime - prev.timestamp) / 1000);
    if (dt <= 0.15) {
      const stepScale = Math.min(0.05, dt) / dt;
      const sx = (pos.x - prev.pos.x) * stepScale;
      const sy = (pos.y - prev.pos.y) * stepScale;
      const sz = (pos.z - prev.pos.z) * stepScale;
      if (Math.hypot(sx, sy, sz) > 0.01 && Math.hypot(sx, sy, sz) <= 0.35) {
        originPositions.push(
          { x: pos.x + sx * 0.5, y: pos.y + sy * 0.5, z: pos.z + sz * 0.5 },
          { x: pos.x + sx, y: pos.y + sy, z: pos.z + sz }
        );
      }
    }
  }

  // Altura dos olhos considerando agachamento (1.48) e transição suave até em pé (1.62)
  const eyeHeights = player.lastSneaking
    ? [EYE_HEIGHT_SNEAK, 1.55, EYE_HEIGHT_STAND]
    : [EYE_HEIGHT_STAND, 1.55, EYE_HEIGHT_SNEAK];

  // (a) o raio exato da mira (com pequena tolerância angular para giros dentro da janela de 50ms) deve atingir a célula do bloco
  const offsets = [-0.18, -0.09, 0, 0.09, 0.18];
  for (const basePos of originPositions) {
    for (const eyeH of eyeHeights) {
      const ox = basePos.x, oy = basePos.y + eyeH, oz = basePos.z;
      for (const dyaw of offsets) {
        for (const dpitch of offsets) {
          const testPitch = Math.max(-1.5708, Math.min(1.5708, pitch + dpitch));
          const cell = expectedPlaceCell(ox, oy, oz, yaw + dyaw, testPitch, roomBlocks);
          if (cell && cell.x === b.x && cell.y === b.y && cell.z === b.z) return true;
        }
      }
    }
  }

  // (b) auxílio de ponte do jogo: olhando para baixo, na direção da borda alvo e após o centro do bloco de suporte
  if (pitch < -0.20) {
    const yawOffsets = [-0.10, 0, 0.10];
    const pitchOffsets = [-0.14, -0.04, 0, 0.03];

    for (const basePos of originPositions) {
      for (const eyeH of eyeHeights) {
        const ox = basePos.x, oy = basePos.y + eyeH, oz = basePos.z;
        for (const dyaw of yawOffsets) {
          const cyaw = yaw + dyaw;
          for (const dpitch of pitchOffsets) {
            const cpitch = Math.max(-1.5708, Math.min(1.5708, pitch + dpitch));
            if (matchesBridgeAssistRay(ox, oy, oz, pos, cyaw, cpitch, b, roomBlocks)) {
              return true;
            }
          }
        }
      }
    }
  }

  // (c) giro rápido legítimo dentro de um único tick (<50ms): cameraDir/cameraPos só são aceitos se próximos da mira/olho do servidor
  const payload = b as BlockPlacePayload;
  if (payload.cameraDir && payload.cameraPos) {
    const cLen = Math.hypot(payload.cameraDir.x, payload.cameraDir.y, payload.cameraDir.z);
    if (cLen > 0.01) {
      const cdx = payload.cameraDir.x / cLen;
      const cdy = payload.cameraDir.y / cLen;
      const cdz = payload.cameraDir.z / cLen;

      const slx = -Math.sin(yaw) * Math.cos(pitch);
      const sly = Math.sin(pitch);
      const slz = -Math.cos(yaw) * Math.cos(pitch);
      const serverLookDot = cdx * slx + cdy * sly + cdz * slz;

      const eyeY = pos.y + (player.lastSneaking ? EYE_HEIGHT_SNEAK : EYE_HEIGHT_STAND);
      const eyeDist = Math.hypot(
        payload.cameraPos.x - pos.x,
        payload.cameraPos.y - eyeY,
        payload.cameraPos.z - pos.z
      );

      if (serverLookDot >= 0.72 && eyeDist <= 0.85) {
        const flickYaw = Math.atan2(-cdx, -cdz);
        const flickPitch = Math.asin(Math.max(-1, Math.min(1, cdy)));
        const cell = expectedPlaceCell(payload.cameraPos.x, payload.cameraPos.y, payload.cameraPos.z, flickYaw, flickPitch, roomBlocks);
        if (cell && cell.x === b.x && cell.y === b.y && cell.z === b.z) return true;
        if (matchesBridgeAssistRay(payload.cameraPos.x, payload.cameraPos.y, payload.cameraPos.z, pos, flickYaw, flickPitch, b, roomBlocks)) {
          return true;
        }
      }
    }
  }

  return false;
}
