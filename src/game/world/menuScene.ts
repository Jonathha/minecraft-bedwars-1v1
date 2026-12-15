import * as THREE from 'three';
import { BlockType } from '../../types/game';
import { VoxelWorld } from './voxelWorld';
import { getBedMaterials } from '../graphics/bedMaterials';
import { createGeneratorBeaconMesh } from '../entities/resourceMeshFactory';
import { createOfficialSteveModel } from '../graphics/officialSteveModel';
import type { CharacterMesh } from '../graphics/characterModel';
import { configurePrimaryShadowLight, createSkyDome } from './skyAtmosphere';
import type { RenderQuality } from '../graphics/textures';

export interface MenuEnvironmentAssets {
  cloudGroup: THREE.Group;
  sparkGroup: THREE.Group;
  emeraldCrystal: THREE.Mesh;
  diamondCrystalA: THREE.Mesh;
  diamondCrystalB: THREE.Mesh;
  redFighter: CharacterMesh;
  blueFighter: CharacterMesh;
}

const _lookTarget = new THREE.Vector3();

function buildDioramaIsland(
  world: VoxelWorld,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  topBlock: BlockType,
  trimBlock: BlockType
) {
  for (let x = -radius; x <= radius; x++) {
    for (let z = -radius; z <= radius; z++) {
      const dist = Math.hypot(x, z);
      if (dist <= radius + 0.15) {
        const depth = Math.max(1, Math.round((radius - dist) * 1.45) + 1);
        for (let y = 0; y >= -depth; y--) {
          let block = BlockType.STONE;
          if (y === 0) {
            block = dist > radius - 1.1 ? trimBlock : topBlock;
          } else if (y >= -1) {
            block = BlockType.DIRT;
          }
          world.setBlock(cx + x, cy + y, cz + z, block);
        }
      }
    }
  }
}

function addBedMesh(scene: THREE.Scene, team: 'red' | 'blue', headPos: THREE.Vector3, footPos: THREE.Vector3, quality: RenderQuality) {
  const bedGeo = new THREE.BoxGeometry(1, 0.5625, 1);
  const headMesh = new THREE.Mesh(bedGeo, getBedMaterials(team, true, quality));
  headMesh.position.set(headPos.x, headPos.y - 0.21875, headPos.z);
  headMesh.userData = { isWorldBlock: true, bedTeam: team, bedIsHead: true };
  const footMesh = new THREE.Mesh(bedGeo, getBedMaterials(team, false, quality));
  footMesh.position.set(footPos.x, footPos.y - 0.21875, footPos.z);
  footMesh.userData = { isWorldBlock: true, bedTeam: team, bedIsHead: false };
  scene.add(headMesh, footMesh);
}

export function setupMenuEnvironment(scene: THREE.Scene, world: VoxelWorld): MenuEnvironmentAssets {
  // Deep twilight sky + matching exponential fog (no lobby!)
  scene.background = new THREE.Color(0x0b1120);
  scene.fog = new THREE.FogExp2(0x0b1120, 0.0135);
  scene.add(createSkyDome('twilight'));

  // Sunset-dusk key light + cool twilight fill + island focal glow
  const ambientLight = new THREE.AmbientLight(0x94a3b8, 0.08);
  ambientLight.userData.intensities = { balanced: 0.50, medium: 0.14, high: 0.08 };
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(0x60a5fa, 0x0f172a, 0.34);
  hemiLight.userData.intensities = { balanced: 0.65, medium: 0.42, high: 0.34 };
  scene.add(hemiLight);

  const sunsetKey = new THREE.DirectionalLight(0xffa568, 1.68);
  sunsetKey.position.set(-28, 30, 18);
  sunsetKey.userData.intensities = { balanced: 1.35, medium: 1.45, high: 1.68 };
  configurePrimaryShadowLight(sunsetKey, 22, 100);
  scene.add(sunsetKey);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.36);
  rimLight.position.set(24, 16, -24);
  rimLight.userData.intensities = { balanced: 0.45, medium: 0.38, high: 0.36 };
  scene.add(rimLight);

  const midGlow = new THREE.PointLight(0x34d399, 1.5, 18);
  midGlow.position.set(0, 5.2, 0);
  midGlow.userData.intensities = { balanced: 1.8, medium: 1.6, high: 1.5 };
  scene.add(midGlow);

  const redGlow = new THREE.PointLight(0xfb923c, 1.2, 15);
  redGlow.position.set(-11, 4.5, 6);
  redGlow.userData.intensities = { balanced: 1.4, medium: 1.25, high: 1.2 };
  scene.add(redGlow);

  const blueGlow = new THREE.PointLight(0x38bdf8, 1.2, 15);
  blueGlow.position.set(11, 4.5, -6);
  blueGlow.userData.intensities = { balanced: 1.4, medium: 1.25, high: 1.2 };
  scene.add(blueGlow);

  // 1. Central Mid-Island (Emerald & Diamond Shrine)
  buildDioramaIsland(world, 0, 0, 0, 4, BlockType.STONE, BlockType.OBSIDIAN);
  world.setBlock(0, 1, 0, BlockType.EMERALD_BLOCK);
  world.setBlock(0, 2, 0, BlockType.GLOWSTONE);
  world.setBlock(-2, 1, -2, BlockType.DIAMOND_BLOCK);
  world.setBlock(2, 1, 2, BlockType.DIAMOND_BLOCK);
  world.setBlock(-3, 1, 0, BlockType.OBSIDIAN);
  world.setBlock(-3, 2, 0, BlockType.GLOWSTONE);
  world.setBlock(3, 1, 0, BlockType.OBSIDIAN);
  world.setBlock(3, 2, 0, BlockType.GLOWSTONE);

  // 2. Red Team Island (Left-foreground angle)
  buildDioramaIsland(world, -11, 1, 6, 5, BlockType.RED_WOOL, BlockType.WOOD);
  // Partial Bed Defense Shell (Wood + Obsidian + Glowstone lantern)
  world.setBlock(-13, 2, 7, BlockType.WOOD);
  world.setBlock(-13, 3, 7, BlockType.WOOD);
  world.setBlock(-12, 2, 8, BlockType.OBSIDIAN);
  world.setBlock(-11, 2, 8, BlockType.OBSIDIAN);
  world.setBlock(-12, 3, 8, BlockType.WOOD);
  world.setBlock(-13, 2, 5, BlockType.IRON_BLOCK);
  world.setBlock(-12, 2, 4, BlockType.GOLD_BLOCK);
  world.setBlock(-13, 3, 5, BlockType.GLOWSTONE);

  // 3. Blue Team Island (Right-background angle)
  buildDioramaIsland(world, 11, 1, -6, 5, BlockType.BLUE_WOOL, BlockType.STONE);
  world.setBlock(13, 2, -7, BlockType.STONE);
  world.setBlock(13, 3, -7, BlockType.WOOD);
  world.setBlock(12, 2, -8, BlockType.OBSIDIAN);
  world.setBlock(11, 2, -8, BlockType.STONE);
  world.setBlock(13, 2, -5, BlockType.IRON_BLOCK);
  world.setBlock(12, 2, -4, BlockType.GOLD_BLOCK);
  world.setBlock(13, 3, -5, BlockType.GLOWSTONE);

  // 4. Contested Stepped Wool Speed-Bridge connecting both islands through Mid
  const redBridge: [number, number, number][] = [
    [-7, 1, 4],
    [-6, 1, 4],
    [-6, 1, 3],
    [-5, 2, 3],
    [-4, 2, 2],
    [-3, 1, 2],
    [-2, 1, 1],
  ];
  for (const [bx, by, bz] of redBridge) {
    world.setBlock(bx, by, bz, BlockType.RED_WOOL);
  }

  const blueBridge: [number, number, number][] = [
    [7, 1, -4],
    [6, 1, -4],
    [6, 1, -3],
    [5, 2, -3],
    [4, 2, -2],
    [3, 1, -2],
    [2, 1, -1],
  ];
  for (const [bx, by, bz] of blueBridge) {
    world.setBlock(bx, by, bz, BlockType.BLUE_WOOL);
  }

  // Bake diorama blocks into ultra-fast instanced meshes
  world.bakeStaticArenaMeshes();

  // Place real 2-part Red & Blue Beds on their islands
  addBedMesh(scene, 'red', new THREE.Vector3(-12, 2, 7), new THREE.Vector3(-12, 2, 6), world.qualityMode);
  addBedMesh(scene, 'blue', new THREE.Vector3(12, 2, -7), new THREE.Vector3(12, 2, -6), world.qualityMode);

  // Floating spinning resource crystals above the shrine
  const emeraldBeacon = createGeneratorBeaconMesh(new THREE.Vector3(0, 2.3, 0), 0x22c55e, 0.55);
  const diamondBeaconA = createGeneratorBeaconMesh(new THREE.Vector3(-2, 1.0, -2), 0x38bdf8, 0.36);
  const diamondBeaconB = createGeneratorBeaconMesh(new THREE.Vector3(2, 1.0, 2), 0x38bdf8, 0.36);
  scene.add(emeraldBeacon.mesh, diamondBeaconA.mesh, diamondBeaconB.mesh);

  // Two poised fighters facing across the contested bridge (no floating nametags in menu)
  const redFighter = createOfficialSteveModel('');
  redFighter.nameTag.visible = false;
  redFighter.userData.isSceneActor = true;
  redFighter.position.set(-8.5, 1.5, 4.5);
  redFighter.rotation.y = Math.atan2(8.5, -4.5);
  scene.add(redFighter);

  const blueFighter = createOfficialSteveModel('');
  blueFighter.nameTag.visible = false;
  blueFighter.userData.isSceneActor = true;
  blueFighter.position.set(8.5, 1.5, -4.5);
  blueFighter.rotation.y = Math.atan2(-8.5, 4.5);
  scene.add(blueFighter);

  // Distant twilight clouds & crisp starfield
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({
    color: 0x1e293b,
    transparent: true,
    opacity: 0.52,
  });
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  for (let i = 0; i < 10; i++) {
    const cluster = new THREE.Group();
    const w = 8 + (i % 4) * 3;
    const d = 5 + (i % 3) * 2;
    const main = new THREE.Mesh(boxGeo, cloudMat);
    main.scale.set(w, 1.1, d);
    cluster.add(main);
    const cap = new THREE.Mesh(boxGeo, cloudMat);
    cap.scale.set(w * 0.55, 0.9, d * 0.6);
    cap.position.set(w * 0.15, 0.8, 0);
    cluster.add(cap);
    cluster.position.set(((i * 31) % 130) - 65, 17 + (i % 4) * 2.4, ((i * 47) % 120) - 60);
    cluster.userData = { speed: 0.65 + (i % 3) * 0.25 };
    cloudGroup.add(cluster);
  }
  scene.add(cloudGroup);

  // Rising glowing embers & crystal motes + static high twilight stars
  const sparkGroup = new THREE.Group();
  const sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  const sparkColors = [0x34d399, 0x38bdf8, 0xfbbf24, 0xf87171];
  const sparkMats = sparkColors.map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85 }));

  for (let i = 0; i < 44; i++) {
    const spark = new THREE.Mesh(sparkGeo, sparkMats[i % sparkMats.length]);
    const angle = (i / 44) * Math.PI * 2;
    const rad = 3 + (i % 10) * 1.9;
    spark.position.set(Math.cos(angle) * rad, -4 + (i % 12) * 1.2, Math.sin(angle) * rad);
    spark.userData = {
      isStar: false,
      baseX: spark.position.x,
      baseZ: spark.position.z,
      riseSpeed: 0.55 + (i % 5) * 0.18,
      phase: i * 0.8,
    };
    sparkGroup.add(spark);
  }

  const starGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 });
  for (let i = 0; i < 65; i++) {
    const theta = (i * 2.39996) % (Math.PI * 2);
    const r = 34 + (i % 7) * 5;
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.set(Math.cos(theta) * r, 16 + (i % 9) * 3.2, Math.sin(theta) * r);
    star.userData = { isStar: true, phase: i * 1.1 };
    sparkGroup.add(star);
  }
  scene.add(sparkGroup);

  return {
    cloudGroup,
    sparkGroup,
    emeraldCrystal: emeraldBeacon.mesh,
    diamondCrystalA: diamondBeaconA.mesh,
    diamondCrystalB: diamondBeaconB.mesh,
    redFighter,
    blueFighter,
  };
}

export function updateMenuEnvironment(assets: MenuEnvironmentAssets | null, delta: number, time: number) {
  if (!assets) return;
  const dt = Math.min(delta, 0.05);

  // Spin & gently levitate resource crystals
  assets.emeraldCrystal.rotation.y = time * 1.4;
  assets.emeraldCrystal.position.y = 4.3 + Math.sin(time * 2.0) * 0.24;

  assets.diamondCrystalA.rotation.y = -time * 1.7;
  assets.diamondCrystalA.position.y = 2.9 + Math.sin(time * 2.3 + 1.0) * 0.18;

  assets.diamondCrystalB.rotation.y = -time * 1.7;
  assets.diamondCrystalB.position.y = 2.9 + Math.sin(time * 2.3 + 2.5) * 0.18;

  // Subtle idle breathing on both duelists
  assets.redFighter.updateAnimation(time, false);
  assets.blueFighter.updateAnimation(time + 1.5, false);

  for (const cloud of assets.cloudGroup.children) {
    const speed = (cloud.userData.speed as number) || 0.8;
    cloud.position.x += speed * dt;
    if (cloud.position.x > 72) cloud.position.x = -72;
  }

  for (const node of assets.sparkGroup.children) {
    const d = node.userData as {
      isStar: boolean;
      baseX?: number;
      baseZ?: number;
      riseSpeed?: number;
      phase: number;
    };
    if (d.isStar) {
      const s = 0.75 + Math.sin(time * 1.6 + d.phase) * 0.25;
      node.scale.setScalar(s);
    } else {
      node.position.y += (d.riseSpeed || 0.7) * dt;
      node.position.x = (d.baseX || 0) + Math.sin(time * 1.1 + d.phase) * 0.35;
      node.position.z = (d.baseZ || 0) + Math.cos(time * 0.9 + d.phase) * 0.35;
      node.rotation.y = time * 1.5 + d.phase;
      if (node.position.y > 12) node.position.y = -4.5;
    }
  }
}

export function updateMenuCamera(
  camera: THREE.Camera,
  time: number,
  pointerX = 0,
  pointerY = 0
) {
  // Smooth cinematic hero arc framing the contested bridge, glowing shrine, and both team islands on the right
  const baseAngle = 0.78 + Math.sin(time * 0.12) * 0.34 + pointerX * 0.15;
  const radius = 24.5;
  const targetX = Math.cos(baseAngle) * radius;
  const targetZ = Math.sin(baseAngle) * radius;
  const targetY = 10.6 + Math.sin(time * 0.26) * 0.9 - pointerY * 1.4;

  camera.position.set(targetX, targetY, targetZ);

  // Shift look target subtly so the left menu column stays airy while the diorama dominates the open viewport
  _lookTarget.set(-2.6 + pointerX * 1.1, 2.2 - pointerY * 0.7, 1.4);
  camera.lookAt(_lookTarget);
}
