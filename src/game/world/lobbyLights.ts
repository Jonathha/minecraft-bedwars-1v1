import * as THREE from 'three';
import { configurePrimaryShadowLight, createSkyDome } from './skyAtmosphere';

/**
 * Builds and configures all illumination for the lobby environment.
 * Ensures daytime sky background and rich daylight lighting.
 */
export function buildLobbyLights(scene: THREE.Scene) {
  // 1. Set daylight sky color and fog so the lobby void is never black
  scene.background = new THREE.Color(0x78b7ff);
  scene.fog = new THREE.FogExp2(0x9bd0ff, 0.0105);

  // 2. Identify and remove any preexisting light/sky instances in the scene
  const existing = scene.children.filter(
    (child) => child instanceof THREE.Light || child.userData?.isSkyDome
  );

  for (const item of existing) {
    scene.remove(item);
  }

  scene.add(createSkyDome('day'));

  // 3. Add an ambient light to provide baseline fill in Normal mode only (0 in Full for true shadow depth)
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.0);
  ambientLight.userData.intensities = { balanced: 0.65, medium: 0.08, high: 0.0 };
  scene.add(ambientLight);

  // 4. Setup a primary directional sunlight source to create sharp depth
  const sunLight = new THREE.DirectionalLight(0xffe9cf, 1.65);
  sunLight.position.set(28, 48, 22);
  sunLight.userData.intensities = { balanced: 1.2, medium: 1.38, high: 1.65 };
  configurePrimaryShadowLight(sunLight, 34, 125);
  scene.add(sunLight);

  // 5. Add sky/ground hemisphere light for rich outdoor contrast
  const hemisphereLight = new THREE.HemisphereLight(0x9bd0ff, 0x2b3b24, 0.34);
  hemisphereLight.userData.intensities = { balanced: 0.55, medium: 0.42, high: 0.34 };
  scene.add(hemisphereLight);
}
