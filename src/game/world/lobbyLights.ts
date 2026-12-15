import * as THREE from 'three';
import { configurePrimaryShadowLight, createSkyDome } from './skyAtmosphere';

export function buildLobbyLights(scene: THREE.Scene) {
  scene.background = new THREE.Color(0x91b9c8);
  scene.fog = new THREE.FogExp2(0x91b9c8, 0.0068);

  const existing = scene.children.filter(
    (child) => child instanceof THREE.Light || child.userData?.isSkyDome
  );
  for (const item of existing) scene.remove(item);

  scene.add(createSkyDome('day'));

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.28);
  ambientLight.userData.intensities = { balanced: 0.48, medium: 0.36, high: 0.28 };
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xfff0d8, 1.38);
  sunLight.position.set(-34, 52, 26);
  sunLight.userData.intensities = { balanced: 1.05, medium: 1.22, high: 1.38 };
  configurePrimaryShadowLight(sunLight, 58, 150);
  scene.add(sunLight);

  const hemisphereLight = new THREE.HemisphereLight(0xb7d4dc, 0x34443b, 0.46);
  hemisphereLight.userData.intensities = { balanced: 0.58, medium: 0.50, high: 0.46 };
  scene.add(hemisphereLight);
}
