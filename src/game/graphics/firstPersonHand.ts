import * as THREE from 'three';
import { HotbarItem, Team, BlockType } from '../../types/game';
import { getOfficialSteveTexture } from './officialSteveSkin';
import { createBoxMaterials, STEVE_ARM_R_UV } from './officialSteveUV';
import { loadBlockTextureByType } from './textureLoader';

const sharedItemTexLoader = new THREE.TextureLoader();
const sharedItemTexCache = new Map<string, THREE.Texture>();

function getCachedItemTexture(path: string): THREE.Texture {
  const existing = sharedItemTexCache.get(path);
  if (existing) return existing;
  const tex = sharedItemTexLoader.load(path);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedItemTexCache.set(path, tex);
  return tex;
}

export class FirstPersonHand {
  public group = new THREE.Group();
  private armMesh: THREE.Mesh;
  private itemGroup = new THREE.Group();
  private currentItemMesh: THREE.Object3D | null = null;

  // Animation states
  private swingTime = 0;
  private swingDuration = 0.25; // 250ms for a punch/swing
  public isSwinging = false;

  // Active item tracking
  private activeItemId: string | null = null;
  private activeBlockType: BlockType | null = null;

  // Default positions (Right-handed, bottom-right of viewport)
  private defaultPos = new THREE.Vector3(0.38, -0.20, -0.22);
  private defaultRot = new THREE.Euler(-0.15, -0.85, 0.15);
  private barePos = new THREE.Vector3(0.34, -0.20, -0.24);
  private bareRot = new THREE.Euler(-0.25, -0.85, 0.10);

  constructor() {
    this.group.position.copy(this.defaultPos);
    this.group.rotation.copy(this.defaultRot);

    // Create the textured right arm using the official Steve skin
    const skinTexture = getOfficialSteveTexture();
    const armMaterials = createBoxMaterials(skinTexture, STEVE_ARM_R_UV);

    // Steve's right arm geometry
    const armGeom = new THREE.BoxGeometry(0.06, 0.22, 0.06);
    this.armMesh = new THREE.Mesh(armGeom, armMaterials);
    this.armMesh.position.set(0, -0.06, 0);
    this.armMesh.renderOrder = 9999; // Render on top of everything
    this.group.add(this.armMesh);

    // Container for held items
    this.itemGroup.position.set(0, 0, 0); // Position relative to group
    this.group.add(this.itemGroup);
  }

  // Triggers the sword swing or punch animation
  public swing() {
    this.isSwinging = true;
    this.swingTime = 0;
  }

  // Update loop for Bobbing, Swing physics, and item positioning
  public update(delta: number, isMoving: boolean, time: number) {
    // Determine target default position and rotation depending on if we hold an item
    const hasItem = this.activeItemId !== null;
    const targetPos = hasItem ? this.defaultPos : this.barePos;
    const targetRot = hasItem ? this.defaultRot : this.bareRot;

    // 1. Swing Animation (quadratic easing-out punch)
    if (this.isSwinging) {
      this.swingTime += delta;
      const progress = this.swingTime / this.swingDuration;

      if (progress >= 1) {
        this.isSwinging = false;
        this.swingTime = 0;
      } else {
        // Swing movement: swing down and inward, then return
        const swingFactor = Math.sin(progress * Math.PI);

        this.group.position.set(
          targetPos.x - swingFactor * 0.08,
          targetPos.y - swingFactor * 0.06,
          targetPos.z + swingFactor * 0.06
        );

        this.group.rotation.set(
          targetRot.x - swingFactor * 0.7,
          targetRot.y - swingFactor * 0.3,
          targetRot.z + swingFactor * 0.5
        );
        return;
      }
    }

    // 2. Smoothly damped View Bobbing / Idle breathing
    const damp = 1 - Math.exp(-Math.min(delta, 0.05) * 18);
    let desiredX = targetPos.x;
    let desiredY = targetPos.y;
    const desiredZ = targetPos.z;
    let desiredRotX = targetRot.x;
    let desiredRotY = targetRot.y;
    let desiredRotZ = targetRot.z;

    if (isMoving) {
      const bobX = Math.sin(time * 6) * 0.01;
      const bobY = Math.cos(time * 12) * 0.006;
      desiredX += bobX;
      desiredY += bobY;
      desiredRotY += bobX * 0.15;
      desiredRotZ += bobY * 0.08;
    } else {
      desiredY += Math.sin(time * 1.5) * 0.002;
    }

    this.group.position.x += (desiredX - this.group.position.x) * damp;
    this.group.position.y += (desiredY - this.group.position.y) * damp;
    this.group.position.z += (desiredZ - this.group.position.z) * damp;
    this.group.rotation.x += (desiredRotX - this.group.rotation.x) * damp;
    this.group.rotation.y += (desiredRotY - this.group.rotation.y) * damp;
    this.group.rotation.z += (desiredRotZ - this.group.rotation.z) * damp;
  }

  // Updates the item currently held in first person
  public setItem(item: HotbarItem | null, myTeam: Team) {
    const itemKey = item ? `${item.id}_${item.blockType || ''}` : 'null';
    const oldKey = this.activeItemId ? `${this.activeItemId}_${this.activeBlockType || ''}` : 'null';

    if (itemKey === oldKey) return; // Prevent redundant re-creations

    this.activeItemId = item ? item.id : null;
    this.activeBlockType = item ? (item.blockType || null) : null;

    // Clear old held item mesh
    if (this.currentItemMesh) {
      this.itemGroup.remove(this.currentItemMesh);
      this.currentItemMesh = null;
    }

    if (!item) {
      // Bare hand: show arm mesh
      this.armMesh.visible = true;
      this.armMesh.scale.set(1.1, 1.1, 1.1);
      return;
    }

    // Hide arm mesh when holding any item or block to match original Minecraft first-person view
    this.armMesh.visible = false;

    if (item.type === 'weapon' || item.type === 'tool') {
      let texPath = '';
      if (item.id === 'sword_wood') texPath = '/textures/items/swordWood.png';
      else if (item.id === 'sword_stone') texPath = '/textures/items/swordStone.png';
      else if (item.id === 'sword_iron') texPath = '/textures/items/swordIron.png';
      else if (item.id === 'sword_diamond') texPath = '/textures/items/swordDiamond.png';
      else if (item.id.includes('pickaxe')) texPath = '/textures/items/pickaxeDiamond.png';
      else if (item.id.includes('axe')) texPath = '/textures/items/hatchetDiamond.png';
      else if (item.id.includes('shears')) texPath = '/textures/items/shears.png';
      else texPath = '/textures/items/swordWood.png';

      const tex = getCachedItemTexture(texPath);
      const geom = new THREE.PlaneGeometry(0.24, 0.24);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.1,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: true,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(-0.02, 0.08, -0.02);
      mesh.rotation.set(0, -0.1, Math.PI / 4 + 0.15);
      mesh.renderOrder = 9999;

      this.currentItemMesh = mesh;
      this.itemGroup.add(mesh);
    } else if (item.type === 'block') {
      const tex = loadBlockTextureByType(item.blockType || BlockType.WOOD);
      const blockGeom = new THREE.BoxGeometry(0.11, 0.11, 0.11);
      const blockMat = new THREE.MeshBasicMaterial({
        map: tex,
        depthTest: true,
        depthWrite: true,
      });

      const mesh = new THREE.Mesh(blockGeom, blockMat);
      mesh.position.set(-0.02, 0.05, -0.02);
      mesh.rotation.set(0.25, 0.45, 0.15);
      mesh.renderOrder = 9999;

      this.currentItemMesh = mesh;
      this.itemGroup.add(mesh);
    } else if (item.type === 'utility') {
      let utilTexPath = '/textures/items/ender_pearl.png';
      if (item.id === 'golden_apple') utilTexPath = '/textures/items/appleGold.png';
      else if (item.id === 'fireball') utilTexPath = '/textures/items/fireball.png';

      const tex = getCachedItemTexture(utilTexPath);
      const geom = new THREE.PlaneGeometry(0.18, 0.18);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.1,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: true,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(-0.02, 0.05, -0.02);
      mesh.renderOrder = 9999;
      this.currentItemMesh = mesh;
      this.itemGroup.add(mesh);
    }
  }
}
