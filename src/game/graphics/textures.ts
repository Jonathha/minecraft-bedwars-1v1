import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { loadBlockTexture } from './textureLoaderUtil';
import { getBedMaterials } from './bedMaterials';
import { getBlockTextureKey } from './textureLoader';
import {
  getModernBlockTexturePair,
  configureModernBlockTextures,
} from './modernBlockTextures';

export { loadBlockTexture, getBedMaterials };

export type RenderQuality = 'high' | 'medium' | 'balanced';

const normalMaterialCache = new Map<BlockType, THREE.Material | THREE.Material[]>();
const mediumMaterialCache = new Map<BlockType, THREE.Material | THREE.Material[]>();
const fullMaterialCache = new Map<BlockType, THREE.Material | THREE.Material[]>();

let currentQualityMode: RenderQuality = 'high';
let currentAnisotropy = 4;

interface PbrProfile {
  roughness: number;
  metalness: number;
  bumpScale: number;
  envMapIntensity: number;
  emissive?: number;
  emissiveIntensity?: number;
}

function getPbrProfile(type: BlockType, isFull: boolean): PbrProfile {
  const bumpBoost = isFull ? 1.55 : 0.95;
  const envBoost = isFull ? 1.0 : 0.75;

  switch (type) {
    case BlockType.GOLD_BLOCK:
      return { roughness: 0.25, metalness: 0.78, bumpScale: 0.036 * bumpBoost, envMapIntensity: 1.1 * envBoost };
    case BlockType.IRON_BLOCK:
      return { roughness: 0.30, metalness: 0.72, bumpScale: 0.032 * bumpBoost, envMapIntensity: 1.0 * envBoost };
    case BlockType.DIAMOND_BLOCK:
      return { roughness: 0.18, metalness: 0.34, bumpScale: 0.038 * bumpBoost, envMapIntensity: 1.15 * envBoost };
    case BlockType.EMERALD_BLOCK:
      return { roughness: 0.20, metalness: 0.30, bumpScale: 0.042 * bumpBoost, envMapIntensity: 1.1 * envBoost };
    case BlockType.OBSIDIAN:
      return { roughness: 0.32, metalness: 0.14, bumpScale: 0.040 * bumpBoost, envMapIntensity: 0.9 * envBoost };
    case BlockType.GLOWSTONE:
      return {
        roughness: 0.48,
        metalness: 0.04,
        bumpScale: 0.028 * bumpBoost,
        envMapIntensity: 0.45 * envBoost,
        emissive: 0xf59e0b,
        emissiveIntensity: isFull ? 0.32 : 0.24,
      };
    case BlockType.RED_WOOL:
    case BlockType.BLUE_WOOL:
    case BlockType.WHITE_WOOL:
      return { roughness: 0.94, metalness: 0.0, bumpScale: 0.030 * bumpBoost, envMapIntensity: 0.28 * envBoost };
    case BlockType.WOOD:
    case 18 as BlockType:
      return { roughness: 0.80, metalness: 0.0, bumpScale: 0.035 * bumpBoost, envMapIntensity: 0.36 * envBoost };
    case BlockType.BRICKS:
    case BlockType.STONE:
    case BlockType.COBBLESTONE:
    case BlockType.STONE_BRICKS:
      return { roughness: 0.86, metalness: 0.0, bumpScale: 0.040 * bumpBoost, envMapIntensity: 0.36 * envBoost };
    case BlockType.LEAVES:
    case 19 as BlockType:
      return { roughness: 0.84, metalness: 0.0, bumpScale: 0.036 * bumpBoost, envMapIntensity: 0.40 * envBoost };
    case BlockType.GRASS:
    case BlockType.DIRT:
    default:
      return { roughness: 0.90, metalness: 0.0, bumpScale: 0.032 * bumpBoost, envMapIntensity: 0.32 * envBoost };
  }
}

export function setBlockMaterialQuality(mode: RenderQuality, maxAnisotropy = 4): void {
  currentQualityMode = mode;
  currentAnisotropy =
    mode === 'high' ? Math.max(1, maxAnisotropy)
    : mode === 'medium' ? Math.min(4, Math.max(1, maxAnisotropy))
    : 1;
  configureModernBlockTextures(mode !== 'balanced', currentAnisotropy);
}

export function getBlockMaterialQuality(): RenderQuality {
  return currentQualityMode;
}

export function getGrassMaterials(quality: RenderQuality = currentQualityMode): THREE.Material[] {
  const topPair = getModernBlockTexturePair('grass_top', currentAnisotropy);
  const sidePair = getModernBlockTexturePair('grass_side', currentAnisotropy);
  const botPair = getModernBlockTexturePair('dirt', currentAnisotropy);

  if (quality === 'balanced') {
    const matTop = new THREE.MeshLambertMaterial({ map: topPair.map });
    const matSide = new THREE.MeshLambertMaterial({ map: sidePair.map });
    const matBot = new THREE.MeshLambertMaterial({ map: botPair.map });
    return [matSide, matSide, matTop, matBot, matSide, matSide];
  }

  const isFull = quality === 'high';
  const bumpMult = isFull ? 1.55 : 0.95;
  const envMult = isFull ? 0.35 : 0.25;

  const matTop = new THREE.MeshStandardMaterial({
    map: topPair.map,
    bumpMap: topPair.bumpMap,
    bumpScale: 0.030 * bumpMult,
    roughness: 0.86,
    metalness: 0.0,
    envMapIntensity: envMult,
  });
  const matSide = new THREE.MeshStandardMaterial({
    map: sidePair.map,
    bumpMap: sidePair.bumpMap,
    bumpScale: 0.032 * bumpMult,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: envMult,
  });
  const matBot = new THREE.MeshStandardMaterial({
    map: botPair.map,
    bumpMap: botPair.bumpMap,
    bumpScale: 0.032 * bumpMult,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: envMult * 0.85,
  });
  return [matSide, matSide, matTop, matBot, matSide, matSide];
}

export function getBlockMaterial(
  type: BlockType,
  pos?: { x: number; y: number; z: number },
  qualityOverride?: RenderQuality
): THREE.Material | THREE.Material[] {
  const quality = qualityOverride !== undefined ? qualityOverride : currentQualityMode;

  if (type === BlockType.BED_RED) {
    const isHead = pos ? (pos.z === 26 || pos.z === 30) : true;
    return getBedMaterials('red', isHead, quality);
  }
  if (type === BlockType.BED_BLUE) {
    const isHead = pos ? (pos.z === -26 || pos.z === -30) : true;
    return getBedMaterials('blue', isHead, quality);
  }

  const cache =
    quality === 'high' ? fullMaterialCache
    : quality === 'medium' ? mediumMaterialCache
    : normalMaterialCache;

  const cached = cache.get(type);
  if (cached) return cached;

  if (type === BlockType.GRASS) {
    const grassMats = getGrassMaterials(quality);
    cache.set(type, grassMats);
    return grassMats;
  }

  const texKey = getBlockTextureKey(type);
  const pair = getModernBlockTexturePair(texKey, currentAnisotropy);

  if (quality === 'balanced') {
    const mat = new THREE.MeshLambertMaterial({ map: pair.map });
    cache.set(type, mat);
    return mat;
  }

  const profile = getPbrProfile(type, quality === 'high');
  const mat = new THREE.MeshStandardMaterial({
    map: pair.map,
    bumpMap: pair.bumpMap,
    bumpScale: profile.bumpScale,
    roughness: profile.roughness,
    metalness: profile.metalness,
    envMapIntensity: profile.envMapIntensity,
    ...(profile.emissive !== undefined
      ? { emissive: profile.emissive, emissiveIntensity: profile.emissiveIntensity ?? 0.3 }
      : {}),
  });
  cache.set(type, mat);
  return mat;
}
