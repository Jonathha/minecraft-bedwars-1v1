import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { getBlockMaterial, type RenderQuality } from '../graphics/textures';

export interface BlockIntersection {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  blockPos: THREE.Vector3;
  placePos: THREE.Vector3;
  type: BlockType;
}

export class VoxelWorld {
  public scene: THREE.Scene;
  public blocks = new Map<string, { type: BlockType; mesh?: THREE.Mesh }>();
  public fakeGhostBlocks = new Map<string, { type: BlockType; mesh: THREE.Mesh }>();
  public playerPlaced = new Set<string>();
  private boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  private bedGeometry = new THREE.BoxGeometry(1, 0.5625, 1);
  public blockMeshGroup = new THREE.Group();
  public instancedMeshes: THREE.InstancedMesh[] = [];
  public qualityMode: RenderQuality = 'high';
  public shadowsEnabled = true;
  public shadowsDirty = false;

  private instancedBuildMode: 'arena' | 'lobby' | null = null;
  private lastLodAnchor = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, Number.POSITIVE_INFINITY);
  private distantMaterialCache = new Map<string, THREE.Material | THREE.Material[]>();
  private static readonly LOD_NEAR_DISTANCE = 38;
  private static readonly LOD_UPDATE_DISTANCE = 8;

  private createDistantMaterial(type: BlockType): THREE.Material | THREE.Material[] {
    const key = `${this.qualityMode}:${type}`;
    const cached = this.distantMaterialCache.get(key);
    if (cached) return cached;

    const source = getBlockMaterial(type, undefined, this.qualityMode);
    const simplify = (material: THREE.Material): THREE.Material => {
      const sourceMaterial = material as THREE.MeshStandardMaterial;
      return new THREE.MeshLambertMaterial({
        map: sourceMaterial.map || null,
        color: sourceMaterial.color?.clone(),
        emissive: sourceMaterial.emissive?.clone(),
        emissiveMap: sourceMaterial.emissiveMap || null,
        emissiveIntensity: sourceMaterial.emissiveIntensity,
        alphaMap: sourceMaterial.alphaMap || null,
        alphaTest: sourceMaterial.alphaTest,
        transparent: sourceMaterial.transparent,
        opacity: sourceMaterial.opacity,
        side: sourceMaterial.side,
        vertexColors: sourceMaterial.vertexColors,
        depthWrite: sourceMaterial.depthWrite,
      });
    };
    const distant = Array.isArray(source) ? source.map(simplify) : simplify(source);
    this.distantMaterialCache.set(key, distant);
    return distant;
  }

  private rebuildDistanceBatches(anchor: THREE.Vector3): void {
    if (!this.instancedBuildMode) return;

    const groups = new Map<string, { type: BlockType; distant: boolean; positions: { x: number; y: number; z: number }[] }>();
    for (const [key, entry] of this.blocks) {
      if (entry.mesh) continue;
      if (this.instancedBuildMode === 'arena' &&
          (this.playerPlaced.has(key) || entry.type === BlockType.BED_RED || entry.type === BlockType.BED_BLUE)) continue;

      const parts = key.split(',');
      if (parts.length !== 3) continue;
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (!this.hasExposedFace(x, y, z)) continue;

      const distant = Math.hypot(x - anchor.x, z - anchor.z) > VoxelWorld.LOD_NEAR_DISTANCE;
      const groupKey = `${entry.type}:${distant ? 1 : 0}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = { type: entry.type, distant, positions: [] };
        groups.set(groupKey, group);
      }
      group.positions.push({ x, y, z });
    }

    for (const mesh of this.instancedMeshes) this.blockMeshGroup.remove(mesh);
    this.instancedMeshes = [];

    const dummy = new THREE.Object3D();
    for (const group of groups.values()) {
      if (group.positions.length === 0) continue;
      const isBed = group.type === BlockType.BED_RED || group.type === BlockType.BED_BLUE;
      const material = group.distant ? this.createDistantMaterial(group.type) : getBlockMaterial(group.type, undefined, this.qualityMode);
      const mesh = new THREE.InstancedMesh(isBed ? this.bedGeometry : this.boxGeometry, material, group.positions.length);
      mesh.castShadow = this.shadowsEnabled && !group.distant;
      mesh.receiveShadow = this.shadowsEnabled && !group.distant;
      mesh.userData = { isWorldBlock: true, blockType: group.type, isDistantLod: group.distant };

      for (let i = 0; i < group.positions.length; i++) {
        const { x, y, z } = group.positions[i];
        dummy.position.set(x, isBed ? y - 0.21875 : y, z);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.blockMeshGroup.add(mesh);
      this.instancedMeshes.push(mesh);
    }

    this.lastLodAnchor.set(anchor.x, 0, anchor.z);
  }

  public updateDistanceLod(position: THREE.Vector3): void {
    if (!this.instancedBuildMode) return;
    const dx = position.x - this.lastLodAnchor.x;
    const dz = position.z - this.lastLodAnchor.z;
    if (dx * dx + dz * dz < VoxelWorld.LOD_UPDATE_DISTANCE * VoxelWorld.LOD_UPDATE_DISTANCE) return;
    this.rebuildDistanceBatches(position);
  }

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scene.add(this.blockMeshGroup);
  }

  public key(x: number, y: number, z: number): string {
    return `${Math.round(x)},${Math.round(y)},${Math.round(z)}`;
  }

  public setBlock(x: number, y: number, z: number, type: BlockType, isPlayerPlaced = false): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rz = Math.round(z);
    const k = this.key(rx, ry, rz);

    if (type === BlockType.AIR) {
      this.removeBlock(rx, ry, rz);
      return;
    }

    if (this.blocks.has(k)) {
      this.removeBlock(rx, ry, rz);
    }

    const isBed = type === BlockType.BED_RED || type === BlockType.BED_BLUE;
    const posObj = { x: rx, y: ry, z: rz };
    const material = getBlockMaterial(type, posObj, this.qualityMode);
    const mesh = new THREE.Mesh(isBed ? this.bedGeometry : this.boxGeometry, material);
    mesh.position.set(rx, isBed ? ry - 0.21875 : ry, rz);
    mesh.castShadow = this.shadowsEnabled;
    mesh.receiveShadow = this.shadowsEnabled;
    mesh.userData = { isBlock: true, isWorldBlock: true, pos: posObj, type };
    this.blockMeshGroup.add(mesh);
    this.blocks.set(k, { type, mesh });
    if (isPlayerPlaced) {
      this.playerPlaced.add(k);
    } else {
      this.playerPlaced.delete(k);
    }
    this.shadowsDirty = true;
  }

  public isPlayerPlaced(x: number, y: number, z: number): boolean {
    return this.playerPlaced.has(this.key(x, y, z));
  }

  public setFakeGhostBlock(x: number, y: number, z: number, type: BlockType = BlockType.GLOWSTONE): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rz = Math.round(z);
    const k = this.key(rx, ry, rz);

    if (this.fakeGhostBlocks.has(k)) {
      const old = this.fakeGhostBlocks.get(k);
      if (old) this.blockMeshGroup.remove(old.mesh);
      this.fakeGhostBlocks.delete(k);
    }

    const material = getBlockMaterial(type, { x: rx, y: ry, z: rz }, this.qualityMode);
    const mesh = new THREE.Mesh(this.boxGeometry, material);
    mesh.position.set(rx, ry, rz);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData = { isBlock: true, pos: { x: rx, y: ry, z: rz }, type, isFakeGhostBlock: true };
    this.blockMeshGroup.add(mesh);
    this.fakeGhostBlocks.set(k, { type, mesh });
  }

  public getBlock(x: number, y: number, z: number): BlockType {
    const k = this.key(x, y, z);
    const entry = this.blocks.get(k) || this.fakeGhostBlocks.get(k);
    return entry ? entry.type : BlockType.AIR;
  }

  public getRealBlock(x: number, y: number, z: number): BlockType {
    const k = this.key(x, y, z);
    const entry = this.blocks.get(k);
    return entry ? entry.type : BlockType.AIR;
  }

  public isSolid(x: number, y: number, z: number): boolean {
    const type = this.getBlock(x, y, z);
    return type !== BlockType.AIR;
  }

  public isRealSolid(x: number, y: number, z: number): boolean {
    const type = this.getRealBlock(x, y, z);
    return type !== BlockType.AIR;
  }

  public removeBlock(x: number, y: number, z: number): BlockType {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rz = Math.round(z);
    const k = this.key(rx, ry, rz);
    const entry = this.blocks.get(k);
    if (!entry) return BlockType.AIR;

    if (entry.mesh) {
      this.blockMeshGroup.remove(entry.mesh);
    }
    this.blocks.delete(k);
    this.playerPlaced.delete(k);
    this.shadowsDirty = true;
    return entry.type;
  }

  private rayIntersectAABB(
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

  public raycast(raycaster: THREE.Raycaster, maxDistance = 6): BlockIntersection | null {
    const origin = raycaster.ray.origin;
    const dir = raycaster.ray.direction;
    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;

    // Shift by +0.5 so block (bx, by, bz) maps cleanly to unit grid cell [bx, bx+1)
    const sx = origin.x + 0.5;
    const sy = origin.y + 0.5;
    const sz = origin.z + 0.5;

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
    for (let iter = 0; iter < 128 && t <= maxDistance; iter++) {
      const k = `${ix},${iy},${iz}`;
      const entry = this.blocks.get(k) || this.fakeGhostBlocks.get(k);
      if (entry && entry.type !== BlockType.AIR) {
        const isBed = entry.type === BlockType.BED_RED || entry.type === BlockType.BED_BLUE;
        const hit = this.rayIntersectAABB(
          origin.x, origin.y, origin.z,
          dx, dy, dz,
          ix - 0.5, ix + 0.5,
          iy - 0.5, isBed ? iy + 0.0625 : iy + 0.5,
          iz - 0.5, iz + 0.5
        );
        if (hit && hit.t <= maxDistance) {
          const blockPos = new THREE.Vector3(ix, iy, iz);
          const normal = new THREE.Vector3(hit.nx, hit.ny, hit.nz);
          const placePos = new THREE.Vector3(ix + hit.nx, iy + hit.ny, iz + hit.nz);
          const point = new THREE.Vector3(
            origin.x + dx * hit.t,
            origin.y + dy * hit.t,
            origin.z + dz * hit.t
          );
          return { point, normal, blockPos, placePos, type: entry.type };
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

  private hasExposedFace(x: number, y: number, z: number): boolean {
    const neighbors: [number, number, number][] = [
      [1, 0, 0], [-1, 0, 0],
      [0, 1, 0], [0, -1, 0],
      [0, 0, 1], [0, 0, -1],
    ];
    for (const [dx, dy, dz] of neighbors) {
      const nb = this.blocks.get(this.key(x + dx, y + dy, z + dz));
      if (!nb || nb.type === BlockType.AIR || nb.type === BlockType.BED_RED || nb.type === BlockType.BED_BLUE) {
        return true;
      }
    }
    return false;
  }

  /**
   * Batches static non-bed arena blocks into InstancedMeshes while skipping completely buried interior cubes.
   * Reduces arena draw calls from ~2500+ to ~10 while keeping all collision/raycast voxels intact.
   */
  public bakeStaticArenaMeshes(): void {
    this.instancedBuildMode = 'arena';
    for (const [key, entry] of this.blocks) {
      if (this.playerPlaced.has(key) || entry.type === BlockType.BED_RED || entry.type === BlockType.BED_BLUE) continue;
      if (entry.mesh) {
        this.blockMeshGroup.remove(entry.mesh);
        entry.mesh = undefined;
      }
    }
    this.rebuildDistanceBatches(new THREE.Vector3(0, 0, 0));
  }

  public bakeLobbyInstancedMeshes(): void {
    this.instancedBuildMode = 'lobby';
    while (this.blockMeshGroup.children.length > 0) {
      this.blockMeshGroup.remove(this.blockMeshGroup.children[0]);
    }
    for (const entry of this.blocks.values()) entry.mesh = undefined;
    this.instancedMeshes = [];
    this.rebuildDistanceBatches(new THREE.Vector3(0, 0, 0));
  }

  public applyQualityMode(quality: RenderQuality, shadowsOn = quality === 'high'): void {
    this.qualityMode = quality;
    this.shadowsEnabled = shadowsOn;

    for (const im of this.instancedMeshes) {
      const blockType = im.userData.blockType as BlockType | undefined;
      if (blockType !== undefined) {
        im.material = im.userData.isDistantLod
          ? this.createDistantMaterial(blockType)
          : getBlockMaterial(blockType, undefined, quality);
      }
      const receivesFullLighting = !im.userData.isDistantLod;
      im.castShadow = shadowsOn && receivesFullLighting;
      im.receiveShadow = shadowsOn && receivesFullLighting;
    }

    for (const entry of this.blocks.values()) {
      if (!entry.mesh) continue;
      const pos = entry.mesh.userData.pos as { x: number; y: number; z: number } | undefined;
      entry.mesh.material = getBlockMaterial(entry.type, pos, quality);
      entry.mesh.castShadow = shadowsOn;
      entry.mesh.receiveShadow = shadowsOn;
    }
  }

  public clear(): void {
    while (this.blockMeshGroup.children.length > 0) {
      this.blockMeshGroup.remove(this.blockMeshGroup.children[0]);
    }
    for (const im of this.instancedMeshes) {
      im.dispose?.();
    }
    this.instancedMeshes = [];
    this.instancedBuildMode = null;
    this.lastLodAnchor.set(Number.POSITIVE_INFINITY, 0, Number.POSITIVE_INFINITY);
    this.blocks.clear();
    this.fakeGhostBlocks.clear();
    this.playerPlaced.clear();
  }
}
