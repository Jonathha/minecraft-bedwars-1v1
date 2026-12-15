import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { createBedPartTexture } from './bedTextures';
import { getModernBlockTexturePair } from './modernBlockTextures';
import type { RenderQuality } from './textures';

const bedMaterialCache = new Map<string, THREE.Material[]>();

function makeBedMat(tex: THREE.Texture, quality: RenderQuality, roughness = 0.88): THREE.Material {
  if (quality === 'balanced') {
    return new THREE.MeshLambertMaterial({ map: tex });
  }
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness,
    metalness: 0.0,
    envMapIntensity: quality === 'high' ? 0.38 : 0.28,
  });
}

export function getBedMaterials(
  team: 'red' | 'blue',
  isHead: boolean,
  quality: RenderQuality | boolean = 'high'
): THREE.Material[] {
  const q: RenderQuality =
    typeof quality === 'boolean' ? (quality ? 'high' : 'balanced') : quality;
  const cacheKey = `bed_mats_${team}_${isHead ? 'head' : 'feet'}_${q}`;
  const cached = bedMaterialCache.get(cacheKey);
  if (cached) return cached;

  const woodPair = getModernBlockTexturePair(`tex_${BlockType.WOOD}`);
  const matWood = q === 'balanced'
    ? new THREE.MeshLambertMaterial({ map: woodPair.map })
    : new THREE.MeshStandardMaterial({
        map: woodPair.map,
        bumpMap: woodPair.bumpMap,
        bumpScale: q === 'high' ? 0.042 : 0.025,
        roughness: 0.8,
        metalness: 0.0,
        envMapIntensity: q === 'high' ? 0.36 : 0.28,
      });

  if (isHead) {
    const topTex = createBedPartTexture('head_top', team);
    const sidePosX = createBedPartTexture('head_side_posX', team);
    const sideNegX = createBedPartTexture('head_side_negX', team);
    const endTex = createBedPartTexture('head_end', team);

    const matTop = makeBedMat(topTex, q, 0.90);
    const matSidePosX = makeBedMat(sidePosX, q, 0.88);
    const matSideNegX = makeBedMat(sideNegX, q, 0.88);
    const matEnd = makeBedMat(endTex, q, 0.88);

    const mats = team === 'red'
      ? [matSidePosX, matSideNegX, matTop, matWood, matEnd, matWood]
      : [matSidePosX, matSideNegX, matTop, matWood, matWood, matEnd];

    bedMaterialCache.set(cacheKey, mats);
    return mats;
  } else {
    const topTex = createBedPartTexture('feet_top', team);
    const sidePosX = createBedPartTexture('feet_side_posX', team);
    const sideNegX = createBedPartTexture('feet_side_negX', team);
    const endTex = createBedPartTexture('feet_end', team);

    const matTop = makeBedMat(topTex, q, 0.90);
    const matSidePosX = makeBedMat(sidePosX, q, 0.88);
    const matSideNegX = makeBedMat(sideNegX, q, 0.88);
    const matEnd = makeBedMat(endTex, q, 0.88);

    const mats = team === 'red'
      ? [matSidePosX, matSideNegX, matTop, matWood, matWood, matEnd]
      : [matSidePosX, matSideNegX, matTop, matWood, matEnd, matWood];

    bedMaterialCache.set(cacheKey, mats);
    return mats;
  }
}
