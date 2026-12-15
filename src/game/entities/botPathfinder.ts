import * as THREE from 'three';
import { VoxelWorld } from '../world/voxelWorld';
import { BlockType } from '../../types/game';
import { BotBridgeStyle, BotRouteLane } from './botBridging';

export type BotWaypointAction = 'walk' | 'jump' | 'bridge' | 'stair_bridge' | 'break';

export interface BotWaypoint {
  x: number;
  y: number; // ground block Y (bot feet stand at y + 0.5)
  z: number;
  action: BotWaypointAction;
  breakPos?: { x: number; y: number; z: number };
}

interface HeapNode {
  key: number;
  x: number;
  y: number;
  z: number;
  g: number;
  f: number;
}

const MIN_X = -23;
const MAX_X = 23;
const MIN_Y = 7;
const MAX_Y = 24;
const MIN_Z = -33;
const MAX_Z = 33;

function packCoords(x: number, y: number, z: number): number {
  // x: -23..23 (shift +32 -> 9..55, 6 bits)
  // y: 7..24 (5 bits, 0x1f)
  // z: -33..33 (shift +40 -> 7..73, 7 bits)
  return ((x + 32) << 12) | ((y & 0x1f) << 7) | (z + 40);
}

function inBounds(x: number, y: number, z: number): boolean {
  return x >= MIN_X && x <= MAX_X && y >= MIN_Y && y <= MAX_Y && z >= MIN_Z && z <= MAX_Z;
}

function isHeadBlocking(world: VoxelWorld, x: number, y: number, z: number): boolean {
  const t = world.getBlock(x, y, z);
  return t !== BlockType.AIR;
}

export function isStandableFloor(world: VoxelWorld, x: number, y: number, z: number): boolean {
  if (!world.isSolid(x, y, z)) return false;
  const floorType = world.getBlock(x, y, z);
  if (floorType === BlockType.BED_RED || floorType === BlockType.BED_BLUE) return false;
  return !isHeadBlocking(world, x, y + 1, z) && !isHeadBlocking(world, x, y + 2, z);
}

export function findClosestStandableNode(
  world: VoxelWorld,
  pos: THREE.Vector3
): { x: number; y: number; z: number } | null {
  const cx = THREE.MathUtils.clamp(Math.round(pos.x), MIN_X, MAX_X);
  const cy = THREE.MathUtils.clamp(Math.floor(pos.y - 0.1), MIN_Y, MAX_Y);
  const cz = THREE.MathUtils.clamp(Math.round(pos.z), MIN_Z, MAX_Z);

  if (isStandableFloor(world, cx, cy, cz)) {
    return { x: cx, y: cy, z: cz };
  }

  let best: { x: number; y: number; z: number } | null = null;
  let bestDistSq = Infinity;

  for (let dy = 1; dy >= -2; dy--) {
    const y = cy + dy;
    if (y < MIN_Y || y > MAX_Y) continue;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const x = cx + dx;
        const z = cz + dz;
        if (!inBounds(x, y, z)) continue;
        if (!isStandableFloor(world, x, y, z)) continue;
        const dSq = (x - pos.x) ** 2 + (y + 0.5 - pos.y) ** 2 + (z - pos.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { x, y, z };
        }
      }
    }
  }
  return best;
}

function findPlayerPlacedBlocker(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number
): { x: number; y: number; z: number } | null {
  if (world.isPlayerPlaced(x, y + 2, z)) return { x, y: y + 2, z };
  if (world.isPlayerPlaced(x, y + 1, z)) return { x, y: y + 1, z };
  return null;
}

function pushHeap(heap: HeapNode[], node: HeapNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p].f <= heap[i].f) break;
    const tmp = heap[p];
    heap[p] = heap[i];
    heap[i] = tmp;
    i = p;
  }
}

function popHeap(heap: HeapNode[]): HeapNode {
  const top = heap[0];
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const n = heap.length;
    while (true) {
      let smallest = i;
      const l = i * 2 + 1;
      const r = l + 1;
      if (l < n && heap[l].f < heap[smallest].f) smallest = l;
      if (r < n && heap[r].f < heap[smallest].f) smallest = r;
      if (smallest === i) break;
      const tmp = heap[i];
      heap[i] = heap[smallest];
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}

export interface PathfinderOptions {
  allowBridging: boolean;
  bridgeStyle: BotBridgeStyle;
  routeLane: BotRouteLane;
  stopDistanceToGoal?: number;
  maxIterations?: number;
}

/**
 * 3D voxel A* pathfinder over the BedWars arena.
 * Strongly prefers existing islands/bridges (cost 1.0) over placing new wool bridges (cost ~4.8),
 * routes cleanly around walls/pillars, avoids diagonal void corner-clipping,
 * and emits exact step-by-step actions ('walk' | 'jump' | 'bridge' | 'stair_bridge' | 'break').
 */
export function findBotPath(
  world: VoxelWorld,
  startPos: THREE.Vector3,
  goalPos: THREE.Vector3,
  options: PathfinderOptions
): BotWaypoint[] {
  const startNode = findClosestStandableNode(world, startPos);
  if (!startNode) return [];

  const goalNode = findClosestStandableNode(world, goalPos);
  const goalBx = goalNode ? goalNode.x : THREE.MathUtils.clamp(Math.round(goalPos.x), MIN_X, MAX_X);
  const goalBy = goalNode ? goalNode.y : THREE.MathUtils.clamp(Math.round(goalPos.y - 0.5), MIN_Y, MAX_Y);
  const goalBz = goalNode ? goalNode.z : THREE.MathUtils.clamp(Math.round(goalPos.z), MIN_Z, MAX_Z);

  const stopDist = options.stopDistanceToGoal ?? 1.25;
  const maxIter = options.maxIterations ?? 750;

  const laneTargetX =
    options.routeLane === 'left_flank' ? -5 : options.routeLane === 'right_flank' ? 5 : 0;

  const startKey = packCoords(startNode.x, startNode.y, startNode.z);
  const gScore = new Map<number, number>();
  const cameFrom = new Map<number, { prevKey: number; wp: BotWaypoint }>();
  const closed = new Set<number>();
  const heap: HeapNode[] = [];

  const heuristic = (x: number, y: number, z: number) => {
    const dXZ = Math.hypot(goalBx - x, goalBz - z);
    const heightScale = dXZ < 6 ? 1.3 : 0.45;
    return dXZ + Math.abs(goalBy - y) * heightScale;
  };

  gScore.set(startKey, 0);
  pushHeap(heap, {
    key: startKey,
    x: startNode.x,
    y: startNode.y,
    z: startNode.z,
    g: 0,
    f: heuristic(startNode.x, startNode.y, startNode.z),
  });

  let bestPartialKey = startKey;
  let bestPartialDist = heuristic(startNode.x, startNode.y, startNode.z);
  let goalKeyFound: number | null = null;

  const cardinalDirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const diagDirs: [number, number][] = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  let iter = 0;
  while (heap.length > 0 && iter < maxIter) {
    iter++;
    const cur = popHeap(heap);
    if (closed.has(cur.key)) continue;
    closed.add(cur.key);

    const hDist = Math.hypot(goalBx - cur.x, goalBz - cur.z);
    const dyGoal = Math.abs(goalBy - cur.y);
    if (hDist <= stopDist && dyGoal <= 1.5) {
      goalKeyFound = cur.key;
      break;
    }

    const totalH = hDist + dyGoal * 1.3;
    if (totalH < bestPartialDist) {
      bestPartialDist = totalH;
      bestPartialKey = cur.key;
    }

    const relax = (
      nx: number,
      ny: number,
      nz: number,
      stepCost: number,
      action: BotWaypointAction,
      breakPos?: { x: number; y: number; z: number }
    ) => {
      if (!inBounds(nx, ny, nz)) return;
      const nKey = packCoords(nx, ny, nz);
      if (closed.has(nKey)) return;
      const tentativeG = cur.g + stepCost;
      const prevG = gScore.get(nKey);
      if (prevG === undefined || tentativeG < prevG) {
        gScore.set(nKey, tentativeG);
        cameFrom.set(nKey, {
          prevKey: cur.key,
          wp: { x: nx, y: ny, z: nz, action, breakPos },
        });
        pushHeap(heap, {
          key: nKey,
          x: nx,
          y: ny,
          z: nz,
          g: tentativeG,
          f: tentativeG + heuristic(nx, ny, nz),
        });
      }
    };

    // 1. Cardinal transitions
    for (const [dx, dz] of cardinalDirs) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      if (!inBounds(nx, cur.y, nz)) continue;

      if (isStandableFloor(world, nx, cur.y, nz)) {
        // Normal flat walk onto existing solid block
        relax(nx, cur.y, nz, 1.0, 'walk');
      } else if (
        !world.isSolid(nx, cur.y + 1, nz) &&
        !world.isSolid(nx, cur.y + 2, nz) &&
        !world.isSolid(nx, cur.y, nz)
      ) {
        // Air gap: check safe drop-down (1..4 blocks) onto existing solid floor, else bridge over void
        let dropped = false;
        for (let drop = 1; drop <= 4; drop++) {
          const dropY = cur.y - drop;
          if (dropY < MIN_Y) break;
          if (world.isSolid(nx, dropY + 1, nz) || world.isSolid(nx, dropY + 2, nz)) break;
          if (isStandableFloor(world, nx, dropY, nz)) {
            relax(nx, dropY, nz, 1.15 + drop * 0.25, 'walk');
            dropped = true;
            break;
          }
        }

        if (!dropped && options.allowBridging && cur.y >= 8) {
          const inVoidZone = Math.abs(nz) < 13;
          const lanePenalty = inVoidZone ? Math.abs(nx - laneTargetX) * 0.65 : 0;
          const flatBridgeCost =
            options.bridgeStyle === 'staircase' && cur.y < 12 && Math.abs(nz) < 10 ? 6.2 : 4.5;
          relax(nx, cur.y, nz, flatBridgeCost + lanePenalty, 'bridge');

          // Staircase ascent over void (climbs up to y=13 in mid-void for high ground)
          if (
            options.bridgeStyle === 'staircase' &&
            cur.y < 13 &&
            Math.abs(nz) < 10 &&
            !world.isSolid(cur.x, cur.y + 3, cur.z) &&
            !world.isSolid(nx, cur.y + 3, nz)
          ) {
            relax(nx, cur.y + 1, nz, 4.1 + lanePenalty, 'stair_bridge');
          }
        }
      } else {
        // Blocked ahead at cur.y+1 or cur.y+2: try step-up onto solid cur.y+1, or break player-placed block
        if (
          !world.isSolid(cur.x, cur.y + 3, cur.z) &&
          isStandableFloor(world, nx, cur.y + 1, nz)
        ) {
          relax(nx, cur.y + 1, nz, 1.45, 'jump');
        } else {
          const blocker = findPlayerPlacedBlocker(world, nx, cur.y, nz);
          if (blocker && world.isSolid(nx, cur.y, nz)) {
            relax(nx, cur.y, nz, 6.2, 'break', blocker);
          }
        }
      }
    }

    // 2. Safe diagonal transitions ONLY when both flanking cardinal tiles are also standable (zero void corner-cutting)
    for (const [dx, dz] of diagDirs) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      if (!inBounds(nx, cur.y, nz)) continue;
      if (
        isStandableFloor(world, nx, cur.y, nz) &&
        isStandableFloor(world, cur.x + dx, cur.y, cur.z) &&
        isStandableFloor(world, cur.x, cur.y, cur.z + dz)
      ) {
        relax(nx, cur.y, nz, 1.414, 'walk');
      }
    }
  }

  const endKey = goalKeyFound ?? bestPartialKey;
  if (endKey === startKey) return [];

  const path: BotWaypoint[] = [];
  let traceKey = endKey;
  while (traceKey !== startKey) {
    const step = cameFrom.get(traceKey);
    if (!step) break;
    path.push(step.wp);
    traceKey = step.prevKey;
  }
  path.reverse();
  return path;
}
