import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { getModernBlockTexturePair } from './modernBlockTextures';

export function getBlockTextureKey(type: BlockType): string {
  switch (type) {
    case BlockType.DIRT:
      return 'dirt';
    case 18 as BlockType:
      return 'tex_18';
    case 19 as BlockType:
      return 'tex_19';
    case BlockType.STONE:
    case BlockType.WOOD:
    case BlockType.LEAVES:
    case BlockType.RED_WOOL:
    case BlockType.BLUE_WOOL:
    case BlockType.WHITE_WOOL:
    case BlockType.BRICKS:
    case BlockType.DIAMOND_BLOCK:
    case BlockType.EMERALD_BLOCK:
    case BlockType.GOLD_BLOCK:
    case BlockType.IRON_BLOCK:
    case BlockType.OBSIDIAN:
    case BlockType.GLOWSTONE:
    case BlockType.COBBLESTONE:
    case BlockType.STONE_BRICKS:
      return `tex_${type}`;
    default:
      return 'default_stone';
  }
}

export function loadBlockTextureByType(type: BlockType): THREE.Texture {
  return getModernBlockTexturePair(getBlockTextureKey(type)).map;
}
