import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { VoxelWorld } from './voxelWorld';
import { buildLobbyLights } from './lobbyLights';

const B = BlockType;

function put(world: VoxelWorld, x: number, y: number, z: number, type: BlockType) {
  world.setBlock(x, y, z, type);
}

function fillDisc(world: VoxelWorld, cx: number, cz: number, radius: number, y: number, type: BlockType) {
  for (let x = -radius; x <= radius; x++) {
    for (let z = -radius; z <= radius; z++) {
      if (x * x + z * z <= radius * radius) put(world, cx + x, y, cz + z, type);
    }
  }
}

function buildIslandBase(world: VoxelWorld) {
  const radius = 54;
  for (let x = -radius; x <= radius; x++) {
    for (let z = -radius; z <= radius; z++) {
      const d = Math.hypot(x, z);
      if (d > radius) continue;

      let surface = B.GRASS;
      if (d > 50) surface = B.STONE;
      else if (d > 46) surface = B.BRICKS;
      else if (d < 9) surface = B.STONE;
      else if (d < 12) surface = B.WHITE_WOOL;
      else if (d < 14) surface = B.WOOD;

      const mainPath = (Math.abs(x) <= 2 && Math.abs(z) <= 43) || (Math.abs(z) <= 2 && Math.abs(x) <= 43);
      const diagonalPath = Math.abs(Math.abs(x) - Math.abs(z)) <= 1 && Math.abs(x) >= 13 && Math.abs(x) <= 34;
      if (mainPath) surface = (Math.abs(x) === 2 || Math.abs(z) === 2) ? B.STONE : B.WOOD;
      if (diagonalPath && d < 48) surface = B.STONE;

      put(world, x, 0, z, surface);

      // One stepped underside shell per column keeps the larger island affordable on mobile.
      const shellY = d < 18 ? -5 : d < 36 ? -3 : -1;
      const shellType = d < 18 ? B.OBSIDIAN : d < 36 ? B.STONE : B.DIRT;
      put(world, x, shellY, z, shellType);
    }
  }
}

function buildPlaza(world: VoxelWorld) {
  fillDisc(world, 0, 0, 8, 0, B.STONE);
  fillDisc(world, 0, 0, 6, 0, B.WHITE_WOOL);
  fillDisc(world, 0, 0, 2, 0, B.GOLD_BLOCK);
  for (let a = 0; a < 16; a++) {
    const angle = (a / 16) * Math.PI * 2;
    const x = Math.round(Math.cos(angle) * 7);
    const z = Math.round(Math.sin(angle) * 7);
    put(world, x, 1, z, B.WOOD);
    put(world, x, 2, z, B.GLOWSTONE);
  }
  for (const sign of [-1, 1]) {
    for (let offset = -4; offset <= 4; offset++) {
      put(world, offset, 1, sign * 10, B.BRICKS);
      put(world, sign * 10, 1, offset, B.BRICKS);
    }
  }
}

function buildGateway(world: VoxelWorld, x: number, z: number, accent: BlockType) {
  const y = 1;
  for (let h = 0; h <= 10; h++) {
    put(world, x - 4, y + h, z, B.OBSIDIAN);
    put(world, x + 4, y + h, z, B.OBSIDIAN);
  }
  for (let dx = -4; dx <= 4; dx++) {
    put(world, x + dx, y + 10, z, B.OBSIDIAN);
    put(world, x + dx, y + 11, z, B.STONE);
  }
  for (let dx = -3; dx <= 3; dx++) {
    for (let h = 1; h <= 9; h++) put(world, x + dx, y + h, z, accent);
  }
  for (const side of [-1, 1]) {
    put(world, x + side * 5, y + 2, z, B.GLOWSTONE);
    put(world, x + side * 5, y + 3, z, B.GLOWSTONE);
    put(world, x + side * 5, y + 4, z, B.WOOD);
  }
}

function buildPavilion(world: VoxelWorld, cx: number, cz: number) {
  for (const dx of [-4, 4]) {
    for (const dz of [-4, 4]) {
      for (let y = 1; y <= 7; y++) put(world, cx + dx, y, cz + dz, B.BRICKS);
      put(world, cx + dx, 8, cz + dz, B.STONE);
    }
  }
  for (let x = -4; x <= 4; x++) {
    put(world, cx + x, 8, cz - 4, B.WOOD);
    put(world, cx + x, 8, cz + 4, B.WOOD);
  }
  for (let z = -3; z <= 3; z++) {
    put(world, cx - 4, 8, cz + z, B.WOOD);
    put(world, cx + 4, 8, cz + z, B.WOOD);
  }
  fillDisc(world, cx, cz, 3, 0, B.WHITE_WOOL);
  put(world, cx, 1, cz, B.GOLD_BLOCK);
  for (const dx of [-2, 2]) {
    for (const dz of [-2, 2]) put(world, cx + dx, 9, cz + dz, B.GLOWSTONE);
  }
}

function buildTree(world: VoxelWorld, x: number, z: number, height = 6, spread = 3) {
  for (let y = 1; y <= height; y++) put(world, x, y, z, B.WOOD);
  for (let y = height - 1; y <= height + 2; y++) {
    const r = y === height + 2 ? spread - 1 : spread;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.hypot(dx, dz) <= r + 0.25 && world.getBlock(x + dx, y, z + dz) === B.AIR) {
          put(world, x + dx, y, z + dz, B.LEAVES);
        }
      }
    }
  }
  for (const [dx, dz] of [[spread, 0], [-spread, 0], [0, spread], [0, -spread]] as const) {
    put(world, x + dx, height, z + dz, B.LEAVES);
  }
}

function buildGarden(world: VoxelWorld, cx: number, cz: number) {
  fillDisc(world, cx, cz, 10, 0, B.GRASS);
  fillDisc(world, cx, cz, 7, 0, B.DIRT);
  fillDisc(world, cx, cz, 6, 0, B.GRASS);
  for (const [dx, dz] of [[-6, -5], [6, -5], [-6, 5], [6, 5], [0, -8], [0, 8]] as const) {
    buildTree(world, cx + dx, cz + dz, 5, 2);
  }
  for (let i = -7; i <= 7; i++) {
    put(world, cx + i, 1, cz - 10, B.STONE);
    put(world, cx + i, 1, cz + 10, B.STONE);
    put(world, cx - 10, 1, cz + i, B.STONE);
    put(world, cx + 10, 1, cz + i, B.STONE);
  }
}

function buildLookout(world: VoxelWorld, cx: number, cz: number) {
  fillDisc(world, cx, cz, 8, 0, B.BRICKS);
  fillDisc(world, cx, cz, 6, 2, B.WHITE_WOOL);
  fillDisc(world, cx, cz, 3, 2, B.STONE);
  put(world, cx, 1, cz + 8, B.STONE);
  put(world, cx, 2, cz + 7, B.STONE);
  for (let y = 2; y <= 12; y++) {
    for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]] as const) {
      put(world, cx + dx, y, cz + dz, y % 3 === 0 ? B.STONE : B.BRICKS);
    }
  }
  for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]] as const) {
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        if (Math.abs(ox) === 1 || Math.abs(oz) === 1) put(world, cx + dx + ox, 13, cz + dz + oz, B.STONE);
      }
    }
    put(world, cx + dx, 12, cz + dz, B.GLOWSTONE);
  }
}

function buildParkour(world: VoxelWorld) {
  const course: [number, number, number, BlockType][] = [
    [23, 1, 17, B.STONE], [26, 2, 19, B.WOOD], [29, 3, 22, B.BRICKS],
    [32, 4, 20, B.STONE], [35, 5, 17, B.GOLD_BLOCK], [38, 6, 19, B.BRICKS],
    [41, 7, 22, B.STONE], [44, 8, 19, B.DIAMOND_BLOCK], [46, 9, 15, B.GLOWSTONE],
    [43, 10, 12, B.STONE], [39, 11, 10, B.GOLD_BLOCK],
  ];
  for (const [x, y, z, type] of course) {
    put(world, x, y, z, type);
    if (y > 3) put(world, x, y - 1, z, B.OBSIDIAN);
  }
  fillDisc(world, 39, 7, 3, 12, B.STONE);
}

function buildWayfinding(world: VoxelWorld) {
  const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
  for (const [dx, dz] of directions) {
    for (let distance = 15; distance <= 42; distance += 3) {
      const x = dx * distance;
      const z = dz * distance;
      put(world, x, 0, z, B.GLOWSTONE);
      put(world, x + (dx === 0 ? 1 : 0), 0, z + (dz === 0 ? 1 : 0), B.STONE);
    }
  }
}

export function buildLobbyWorld(scene: THREE.Scene, world: VoxelWorld) {
  buildLobbyLights(scene);
  buildIslandBase(world);
  buildPlaza(world);

  // Central match gateway and side gateways for training & flat arena keep NPC interaction points.
  buildGateway(world, 0, -19, B.BLUE_WOOL);
  buildGateway(world, 15, -7, B.EMERALD_BLOCK);
  buildGateway(world, -15, -7, B.STONE_BRICKS);
  fillDisc(world, 0, -7, 3, 1, B.GOLD_BLOCK);
  fillDisc(world, 9, -2, 3, 2, B.DIAMOND_BLOCK);
  fillDisc(world, -9, -2, 3, 2, B.COBBLESTONE);

  // Four distinct districts replace the previous repeated corner-tower layout.
  buildPavilion(world, -29, -25);
  buildGarden(world, -31, 24);
  buildLookout(world, 34, -28);
  buildGarden(world, 25, 25);
  buildParkour(world);
  buildWayfinding(world);

  // A continuous outer promenade makes the expanded island readable from every approach.
  for (let x = -48; x <= 48; x++) {
    for (const z of [-47, 47]) {
      if (Math.hypot(x, z) <= 54) put(world, x, 1, z, B.WOOD);
    }
  }
  for (let z = -46; z <= 46; z++) {
    for (const x of [-47, 47]) {
      if (Math.hypot(x, z) <= 54) put(world, x, 1, z, B.WOOD);
    }
  }

  world.bakeLobbyInstancedMeshes();
}
