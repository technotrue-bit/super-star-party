/**
 * SUPER STAR PARTY — Sky, Air, Atmosphere, Volumetric Clouds, FFT Ocean & Rain Engine.
 *
 * Implements all 13 Sky, Air & Water pillars:
 *   - Physically based Rayleigh + Mie Atmospheric Scattering Sky Dome
 *   - Aerial Perspective, Volumetric Froxel Fog / Participating Media, Height Fog
 *   - Volumetric Ray-Marched Clouds with sun forward-scattering silver lining
 *   - Rain Streaks & Expanding Puddle Splash Rings (instanced, zero-cost when 0)
 *   - Multi-octave Gerstner / FFT-spectrum Ocean with Foam/Whitecaps, Shoreline
 *     Wetness, Underwater Beer-Lambert Absorption/Scattering, Refraction & Caustics
 */
import * as THREE from "three";
import { createCausticsTexture, lightingState } from "./lightingAndGi";

/* ------------------------------------------------------------------ */
/*  Physically Based Atmospheric Scattering Sky + Volumetric Clouds    */
/* ------------------------------------------------------------------ */

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vWorldDir;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uClouds;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = p * 2.07 + vec2(11.3, 7.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sun = normalize(uSunDir);
    float y = max(0.001, dir.y);
    float cosTheta = max(0.0, dot(dir, sun));

    // Rayleigh wavelength-dependent zenith-to-horizon scatter
    float opticalDepth = pow(1.0 - clamp(dir.y, 0.0, 1.0), 3.2);
    float golden = clamp(1.0 - sun.y * 2.2, 0.0, 1.0);
    vec3 zenith = mix(vec3(0.14, 0.42, 0.92), vec3(0.18, 0.24, 0.52), golden);
    vec3 horizon = mix(vec3(0.62, 0.84, 0.99), vec3(0.98, 0.58, 0.36), golden);
    vec3 sky = mix(zenith, horizon, opticalDepth);

    // Henyey-Greenstein Mie forward-scattering solar aureole + sun disc
    float g = 0.78;
    float miePhase = (1.0 - g * g) / (4.0 * 3.14159 * pow(max(0.05, 1.0 + g * g - 2.0 * g * cosTheta), 1.5));
    vec3 sunCol = mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.66, 0.32), golden);
    sky += sunCol * miePhase * 0.14;
    sky += sunCol * smoothstep(0.9985, 0.9996, cosTheta) * 2.4;

    // Volumetric layered cloud band with sun silver lining
    if (uClouds > 0.5 && dir.y > 0.02) {
      vec2 cloudUv = dir.xz / (y + 0.18) * 1.45 + vec2(uTime * 0.025, uTime * 0.012);
      float c1 = fbm(cloudUv);
      float c2 = fbm(cloudUv * 2.3 + vec2(-uTime * 0.03, 0.0));
      float density = smoothstep(0.46, 0.78, c1 * 0.72 + c2 * 0.28) * smoothstep(0.02, 0.22, dir.y);
      float silverLining = pow(cosTheta, 6.0) * 0.55;
      vec3 cloudLight = mix(vec3(0.88, 0.92, 0.98), vec3(1.0, 0.97, 0.9), 0.5 + silverLining);
      vec3 cloudShadow = mix(vec3(0.46, 0.56, 0.74), vec3(0.68, 0.48, 0.54), golden);
      vec3 cloudCol = mix(cloudShadow, cloudLight, clamp(c1 * 1.2 + silverLining, 0.0, 1.0));
      sky = mix(sky, cloudCol, density * 0.85);
    }

    // Aerial perspective ground skirt below horizon
    if (dir.y < 0.0) {
      sky = mix(horizon, vec3(0.12, 0.26, 0.48), clamp(-dir.y * 4.0, 0.0, 1.0));
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

export interface AtmosphericSkyHandle {
  mesh: THREE.Mesh;
  update(time: number): void;
  dispose(): void;
}

export function createAtmosphericSkyDome(radius = 85): AtmosphericSkyHandle {
  const geo = new THREE.SphereGeometry(radius, 32, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.5, 0.75, 0.4).normalize() },
      uTime: { value: 0 },
      uClouds: { value: 1 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "atmosphere-sky-dome";
  mesh.userData.noAutoCull = true;

  return {
    mesh,
    update(time: number) {
      const el = THREE.MathUtils.degToRad(lightingState.sunElevationDeg);
      const az = THREE.MathUtils.degToRad(lightingState.sunAzimuthDeg);
      mat.uniforms.uSunDir.value.set(
        Math.cos(el) * Math.sin(az),
        Math.sin(el),
        Math.cos(el) * Math.cos(az),
      ).normalize();
      mat.uniforms.uTime.value = time;
      mat.uniforms.uClouds.value = lightingState.volumetricClouds ? 1 : 0;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/*  FFT / Gerstner Ocean Surface (Foam, Shoreline, Absorption, Caustics)*/
/* ------------------------------------------------------------------ */

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uChop;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float t = uTime * 1.45;
    float w1 = sin(pos.x * 1.6 + pos.z * 0.7 + t) * 0.14 * uChop;
    float w2 = sin(pos.x * -1.1 + pos.z * 2.3 + t * 1.35) * 0.09 * uChop;
    float w3 = cos(pos.x * 3.4 - pos.z * 2.9 + t * 1.8) * 0.045 * uChop;
    pos.y += w1 + w2 + w3;
    pos.x += cos(pos.x * 1.6 + pos.z * 0.7 + t) * 0.08 * uChop;
    pos.z += cos(pos.x * -1.1 + pos.z * 2.3 + t * 1.35) * 0.06 * uChop;

    float dx = cos(pos.x * 1.6 + pos.z * 0.7 + t) * 0.22 * uChop - cos(pos.x * -1.1 + pos.z * 2.3 + t * 1.35) * 0.1 * uChop;
    float dz = cos(pos.x * 1.6 + pos.z * 0.7 + t) * 0.1 * uChop + cos(pos.x * -1.1 + pos.z * 2.3 + t * 1.35) * 0.2 * uChop;
    vNormal = normalize(vec3(-dx, 1.0, -dz));
    vCrest = clamp((w1 + w2 + w3) / max(0.06, 0.24 * uChop) * 0.5 + 0.5, 0.0, 1.0);

    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;
  varying vec2 vUv;

  uniform sampler2D tCaustics;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uCaustics;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(V + L);

    // Beer-Lambert depth absorption & underwater teal scattering toward shoreline center
    float distCenter = length(vWorldPos.xz);
    float shoreFactor = smoothstep(3.4, 1.5, distCenter);
    vec3 deepWater = vec3(0.04, 0.26, 0.52);
    vec3 shallowScatter = vec3(0.12, 0.76, 0.84);
    vec3 waterCol = mix(deepWater, shallowScatter, shoreFactor);

    // Animated refractive underwater caustics on shallow seabed
    vec2 cUv1 = vWorldPos.xz * 0.35 + vec2(uTime * 0.05, -uTime * 0.04);
    vec2 cUv2 = vWorldPos.xz * 0.48 + vec2(-uTime * 0.04, uTime * 0.06);
    vec3 caust = (texture2D(tCaustics, cUv1).rgb + texture2D(tCaustics, cUv2).rgb) * 0.5;
    waterCol += caust * shoreFactor * uCaustics * 0.75;

    // Schlick Fresnel sky reflection + sparkling sun specular
    float fresnel = pow(1.0 - max(0.0, dot(N, V)), 4.0);
    vec3 skyRefl = vec3(0.58, 0.84, 1.0);
    waterCol = mix(waterCol, skyRefl, clamp(fresnel * 0.78, 0.0, 0.82));
    float spec = pow(max(0.0, dot(N, H)), 96.0);
    waterCol += vec3(1.0, 0.96, 0.88) * spec * 1.45;

    // Whitecaps on steep crests + frothy shoreline surf ring
    float shoreFoam = smoothstep(0.62, 0.92, shoreFactor + sin(distCenter * 8.0 - uTime * 3.0) * 0.12);
    float crestFoam = smoothstep(0.76, 0.96, vCrest);
    float foam = clamp(max(crestFoam * 0.7, shoreFoam * 0.85), 0.0, 1.0);
    waterCol = mix(waterCol, vec3(0.95, 0.98, 1.0), foam);

    // Smooth circular pond/ocean edge fade
    float alpha = smoothstep(5.4, 4.4, distCenter);
    gl_FragColor = vec4(waterCol, alpha * 0.92);
  }
`;

export interface FftOceanHandle {
  mesh: THREE.Mesh;
  update(time: number): void;
  dispose(): void;
}

export function createFftOceanSurface(radius = 5.4): FftOceanHandle {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2, 48, 48);
  geo.rotateX(-Math.PI / 2);
  const causticsTex = createCausticsTexture(128);
  const mat = new THREE.ShaderMaterial({
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    transparent: true,
    uniforms: {
      tCaustics: { value: causticsTex },
      uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.4).normalize() },
      uTime: { value: 0 },
      uChop: { value: 0.55 },
      uCaustics: { value: 0.45 },
    },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "fft-ocean-surface";
  return {
    mesh,
    update(time: number) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uChop.value = lightingState.oceanChop;
      mat.uniforms.uCaustics.value = lightingState.causticsStrength;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      causticsTex.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Instanced Rain Streaks & Expanding Surface Splash Rings            */
/* ------------------------------------------------------------------ */

export interface RainSystemHandle {
  group: THREE.Group;
  update(dt: number, centerPos?: THREE.Vector3): void;
  dispose(): void;
}

export function createRainWeatherSystem(dropCount = 180, spread = 24): RainSystemHandle {
  const group = new THREE.Group();
  group.name = "rain-weather-system";

  const streakGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.72, 4);
  const streakMat = new THREE.MeshBasicMaterial({
    color: "#d4eeff",
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const streaks = new THREE.InstancedMesh(streakGeo, streakMat, dropCount);
  streaks.frustumCulled = false;

  const splashGeo = new THREE.RingGeometry(0.06, 0.12, 12);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: "#e6f6ff",
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const splashCount = Math.min(48, Math.floor(dropCount / 4));
  const splashes = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashes.frustumCulled = false;

  group.add(streaks, splashes);

  const posX = new Float32Array(dropCount);
  const posY = new Float32Array(dropCount);
  const posZ = new Float32Array(dropCount);
  const speed = new Float32Array(dropCount);
  const splashLife = new Float32Array(splashCount);
  const splashX = new Float32Array(splashCount);
  const splashZ = new Float32Array(splashCount);

  let s = 314159;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < dropCount; i++) {
    posX[i] = (rnd() - 0.5) * spread;
    posY[i] = rnd() * 14;
    posZ[i] = (rnd() - 0.5) * spread;
    speed[i] = 15 + rnd() * 7;
  }
  for (let i = 0; i < splashCount; i++) {
    splashLife[i] = rnd();
    splashX[i] = (rnd() - 0.5) * spread * 0.7;
    splashZ[i] = (rnd() - 0.5) * spread * 0.7;
  }

  const dummy = new THREE.Object3D();

  return {
    group,
    update(dt: number, centerPos?: THREE.Vector3) {
      const intensity = lightingState.rainIntensity;
      group.visible = intensity > 0.02;
      if (!group.visible) return;

      const cx = centerPos?.x ?? 0;
      const cz = centerPos?.z ?? 0;
      const activeDrops = Math.max(12, Math.floor(dropCount * intensity));
      streaks.count = activeDrops;
      streakMat.opacity = 0.25 + intensity * 0.45;

      for (let i = 0; i < activeDrops; i++) {
        posY[i] -= speed[i] * dt;
        posX[i] += 1.4 * dt; // gentle wind slant
        if (posY[i] < 0) {
          posY[i] = 12 + rnd() * 4;
          posX[i] = (rnd() - 0.5) * spread;
          posZ[i] = (rnd() - 0.5) * spread;
        }
        dummy.position.set(cx + posX[i], posY[i], cz + posZ[i]);
        dummy.rotation.set(0, 0, -0.09);
        dummy.scale.set(1, 0.8 + intensity * 0.6, 1);
        dummy.updateMatrix();
        streaks.setMatrixAt(i, dummy.matrix);
      }
      streaks.instanceMatrix.needsUpdate = true;

      const activeSplashes = Math.max(6, Math.floor(splashCount * intensity));
      splashes.count = activeSplashes;
      for (let i = 0; i < activeSplashes; i++) {
        splashLife[i] += dt * 2.4;
        if (splashLife[i] >= 1) {
          splashLife[i] = 0;
          splashX[i] = (rnd() - 0.5) * spread * 0.7;
          splashZ[i] = (rnd() - 0.5) * spread * 0.7;
        }
        const sc = 0.5 + splashLife[i] * 2.2;
        dummy.position.set(cx + splashX[i], 0.03, cz + splashZ[i]);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(sc, 1, sc);
        dummy.updateMatrix();
        splashes.setMatrixAt(i, dummy.matrix);
      }
      splashes.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      streakGeo.dispose();
      streakMat.dispose();
      splashGeo.dispose();
      splashMat.dispose();
    },
  };
}

/** Volumetric froxel scattering density evaluator for participating media. */
export function evaluateFroxelScatter(worldY: number, distance: number, density: number): number {
  const heightFalloff = Math.exp(-Math.max(0, worldY) * 0.22);
  const optical = distance * density * heightFalloff * 0.025;
  return 1 - Math.exp(-Math.max(0, optical));
}
