import * as THREE from 'three';
import { BlockType, Team } from '../../types/game';
import type { CharacterMesh } from './characterModel';

export interface SyncedHeldItem {
  id: string;
  type?: string;
  blockType?: number;
}

const textureCache = new Map<string, THREE.Texture>();
const textureLoader = new THREE.TextureLoader();

function getCachedTexture(path: string): THREE.Texture {
  let tex = textureCache.get(path);
  if (!tex) {
    tex = textureLoader.load(path);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    textureCache.set(path, tex);
  }
  return tex;
}

function getBlockTexturePath(blockType?: number): string {
  if (blockType === BlockType.RED_WOOL) return '/textures/blocks/red_wool.png';
  if (blockType === BlockType.BLUE_WOOL) return '/textures/blocks/blue_wool.png';
  if (blockType === BlockType.WHITE_WOOL) return '/textures/blocks/white_wool.png';
  if (blockType === (18 as BlockType)) return '/textures/blocks/cherry_log.png';
  if (blockType === (19 as BlockType)) return '/textures/blocks/cherry_leaves.png';
  if (blockType === BlockType.WOOD) return '/textures/blocks/wood.png';
  if (blockType === BlockType.STONE) return '/textures/blocks/stone.png';
  if (blockType === BlockType.GRASS) return '/textures/blocks/grass_side.png';
  if (blockType === BlockType.DIRT) return '/textures/blocks/dirt.png';
  if (blockType === BlockType.LEAVES) return '/textures/blocks/leaves.png';
  if (blockType === BlockType.GLOWSTONE) return '/textures/blocks/lightgem.png';
  if (blockType === BlockType.OBSIDIAN) return '/textures/blocks/obsidian.png';
  if (blockType === BlockType.DIAMOND_BLOCK) return '/textures/blocks/blockDiamond.png';
  if (blockType === BlockType.EMERALD_BLOCK) return '/textures/blocks/blockEmerald.png';
  if (blockType === BlockType.GOLD_BLOCK) return '/textures/blocks/blockGold.png';
  if (blockType === BlockType.IRON_BLOCK) return '/textures/blocks/blockIron.png';
  if (blockType === BlockType.BRICKS) return '/textures/blocks/brick.png';
  return '/textures/blocks/wood.png';
}

function getItemTexturePath(id: string): string | null {
  if (id === 'sword_wood') return '/textures/items/swordWood.png';
  if (id === 'sword_stone') return '/textures/items/swordStone.png';
  if (id === 'sword_iron') return '/textures/items/swordIron.png';
  if (id === 'sword_diamond') return '/textures/items/swordDiamond.png';
  if (id === 'pickaxe_wood') return '/textures/items/pickaxeWood.png';
  if (id === 'pickaxe_iron') return '/textures/items/pickaxeIron.png';
  if (id === 'pickaxe_diamond') return '/textures/items/pickaxeDiamond.png';
  if (id.includes('pickaxe')) return '/textures/items/pickaxeWood.png';
  if (id.includes('axe')) return '/textures/items/hatchetDiamond.png';
  if (id.includes('shears')) return '/textures/items/shears.png';
  if (id === 'golden_apple') return '/textures/items/appleGold.png';
  if (id === 'ender_pearl') return '/textures/items/ender_pearl.png';
  if (id === 'fireball') return '/textures/items/fireball.png';
  if (id === 'iron_ingot') return '/textures/items/ingotIron.png';
  if (id === 'gold_ingot') return '/textures/items/ingotGold.png';
  if (id === 'diamond') return '/textures/items/diamond.png';
  if (id === 'emerald') return '/textures/items/emerald.png';
  return null;
}

export function buildHeldItemMesh(item: SyncedHeldItem | null, _team?: Team): THREE.Object3D | null {
  if (!item) return null;

  if (item.type === 'block' || item.blockType !== undefined) {
    const tex = getCachedTexture(getBlockTexturePath(item.blockType));
    const geom = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(0, -0.66, 0.17);
    mesh.rotation.set(0.2, 0.45, 0.1);
    mesh.userData.skipHurtTint = true;
    return mesh;
  }

  const texPath = getItemTexturePath(item.id);
  if (!texPath) return null;

  const tex = getCachedTexture(texPath);
  const isToolOrWeapon = item.type === 'weapon' || item.type === 'tool' || item.id.includes('sword') || item.id.includes('pickaxe') || item.id.includes('axe') || item.id.includes('shears');
  const size = isToolOrWeapon ? 0.58 : 0.36;
  const geom = new THREE.PlaneGeometry(size, size);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geom, mat);
  if (isToolOrWeapon) {
    mesh.position.set(0, -0.64, 0.26);
    mesh.rotation.set(0, -Math.PI / 2, -0.18);
  } else {
    mesh.position.set(0, -0.64, 0.18);
    mesh.rotation.set(0, -Math.PI / 2, 0);
  }
  mesh.userData.skipHurtTint = true;
  return mesh;
}

export interface CharacterArmorVisual {
  setTier: (tier: number) => void;
}

export function attachArmorVisuals(model: CharacterMesh): CharacterArmorVisual {
  const mat = new THREE.MeshLambertMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.92,
  });

  const pieces: THREE.Mesh[] = [];
  const register = (mesh: THREE.Mesh) => {
    mesh.visible = false;
    mesh.userData.skipHurtTint = true;
    mesh.raycast = () => {};
    pieces.push(mesh);
    return mesh;
  };

  // Helmet cap
  const helmet = register(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), mat));
  helmet.position.set(0, 0.26, 0);
  model.head.add(helmet);

  // Chestplate
  const chest = register(new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, 0.3), mat));
  chest.position.set(0, 0.02, 0);
  model.body.add(chest);

  // Pauldrons (upper arms)
  const leftPauldron = register(new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.32, 0.29), mat));
  leftPauldron.position.set(0, -0.16, 0);
  model.leftArm.add(leftPauldron);

  const rightPauldron = register(new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.32, 0.29), mat));
  rightPauldron.position.set(0, -0.16, 0);
  model.rightArm.add(rightPauldron);

  // Boots
  const leftBoot = register(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.28), mat));
  leftBoot.position.set(0, -0.61, 0);
  model.leftLeg.add(leftBoot);

  const rightBoot = register(new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.28), mat));
  rightBoot.position.set(0, -0.61, 0);
  model.rightLeg.add(rightBoot);

  let currentTier = 0;
  return {
    setTier: (tier: number) => {
      const normalized = Math.max(0, Math.min(3, Math.round(tier)));
      if (normalized === currentTier) return;
      currentTier = normalized;

      const visible = normalized > 0;
      for (const p of pieces) p.visible = visible;

      if (normalized === 1) mat.color.setHex(0x94a3b8); // Chain
      else if (normalized === 2) mat.color.setHex(0xe2e8f0); // Iron
      else if (normalized === 3) mat.color.setHex(0x38bdf8); // Diamond
    },
  };
}

export function createShieldAuraMesh(): THREE.Group {
  const group = new THREE.Group();
  group.position.set(0, 0.96, 0);
  group.visible = false;
  group.userData.isShield = true;
  group.userData.skipHurtTint = true;

  const shellGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.98, 16, 1, true);
  const shellMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  shellMesh.userData.isShield = true;
  shellMesh.userData.skipHurtTint = true;
  shellMesh.raycast = () => {};

  const ringGeo = new THREE.TorusGeometry(0.68, 0.022, 6, 20);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const topRing = new THREE.Mesh(ringGeo, ringMat);
  topRing.rotation.x = Math.PI / 2;
  topRing.position.y = 0.96;
  topRing.userData.isShield = true;
  topRing.userData.skipHurtTint = true;
  topRing.raycast = () => {};

  const bottomRing = new THREE.Mesh(ringGeo, ringMat);
  bottomRing.rotation.x = Math.PI / 2;
  bottomRing.position.y = -0.96;
  bottomRing.userData.isShield = true;
  bottomRing.userData.skipHurtTint = true;
  bottomRing.raycast = () => {};

  group.add(shellMesh, topRing, bottomRing);
  return group;
}
