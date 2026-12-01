import * as THREE from 'three';
import { getBedMaterials } from '../graphics/bedMaterials';
import type { RenderQuality } from '../graphics/textures';

export type SkyPreset = 'day' | 'twilight';

export function createSkyDome(preset: SkyPreset): THREE.Mesh {
  const isDay = preset === 'day';
  const zenithColor = new THREE.Color(isDay ? 0x1b62bd : 0x050914);
  const midColor = new THREE.Color(isDay ? 0x4da0e3 : 0x0f1b38);
  const horizonColor = new THREE.Color(isDay ? 0x9bd2f7 : 0x243050);
  const sunGlowColor = new THREE.Color(isDay ? 0xffedd1 : 0xfb923c);
  const sunDir = isDay
    ? new THREE.Vector3(0.55, 0.72, 0.25).normalize()
    : new THREE.Vector3(-0.62, 0.36, 0.42).normalize();

  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: zenithColor },
      uMid: { value: midColor },
      uHorizon: { value: horizonColor },
      uSunGlow: { value: sunGlowColor },
      uSunDir: { value: sunDir },
      uGlowStrength: { value: isDay ? 0.20 : 0.36 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunGlow;
      uniform vec3 uSunDir;
      uniform float uGlowStrength;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);
        float upperT = smoothstep(0.0, 0.78, max(h, 0.0));
        float lowerT = smoothstep(-0.12, 0.22, h);

        vec3 sky = mix(uHorizon, uMid, lowerT);
        sky = mix(sky, uZenith, upperT);

        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, 12.0) * uGlowStrength;
        float core = pow(sunDot, 110.0) * (uGlowStrength * 0.9);
        sky += uSunGlow * (halo + core);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const geometry = new THREE.SphereGeometry(145, 24, 16);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'atmosphereSkyDome';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  mesh.userData.isSkyDome = true;
  return mesh;
}

export function configurePrimaryShadowLight(
  light: THREE.DirectionalLight,
  halfExtent: number,
  far = 140
): void {
  const isTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  const shadowDim = isTouch ? 1024 : 2048;

  light.name = 'primarySunLight';
  light.castShadow = true;
  light.shadow.mapSize.set(shadowDim, shadowDim);
  light.shadow.camera.left = -halfExtent;
  light.shadow.camera.right = halfExtent;
  light.shadow.camera.top = halfExtent;
  light.shadow.camera.bottom = -halfExtent;
  light.shadow.camera.near = 1;
  light.shadow.camera.far = far;
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.03;
  light.shadow.radius = 2.2;
  light.shadow.camera.updateProjectionMatrix();
}

export function applySceneVisualQuality(
  scene: THREE.Scene,
  quality: RenderQuality,
  isSoftwareGl = false
): void {
  const showSkyDome = quality !== 'balanced';
  const shadowsOn = quality === 'high' && !isSoftwareGl;

  scene.traverse((obj) => {
    if (obj.userData?.isSkyDome) {
      obj.visible = showSkyDome;
      return;
    }

    if (obj instanceof THREE.Light) {
      const intensities = obj.userData?.intensities as Record<RenderQuality, number> | undefined;
      if (intensities && intensities[quality] !== undefined) {
        obj.intensity = intensities[quality];
      }
      if (obj instanceof THREE.DirectionalLight && obj.name === 'primarySunLight') {
        obj.castShadow = shadowsOn;
      }
      return;
    }

    if (obj.userData?.isSceneActor) {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && !(child instanceof THREE.Sprite)) {
          child.castShadow = shadowsOn;
          child.receiveShadow = shadowsOn;
        }
      });
      return;
    }

    if (obj instanceof THREE.Mesh && obj.userData?.isWorldBlock) {
      if (obj.userData.bedTeam) {
        obj.material = getBedMaterials(
          obj.userData.bedTeam as 'red' | 'blue',
          Boolean(obj.userData.bedIsHead),
          quality
        );
      }
      obj.castShadow = shadowsOn;
      obj.receiveShadow = shadowsOn;
    }
  });
}
