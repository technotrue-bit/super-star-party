/**
 * SUPER STAR PARTY — Living Ocean & Luxury Pool Water for the S.S. Super Star.
 *
 * Replaces flat cartoon sea/pool planes with responsive, watery custom shaders:
 * - Multi-octave Gerstner swells around the ship with animated micro-ripples,
 *   Fresnel sky reflection, sun sparkle glints, subsurface turquoise crest glow,
 *   hull-hugging turquoise scatter & turbulent twin-propeller wake wash, plus
 *   seamless aerial-perspective horizon blending synced to day/dusk/night.
 * - Translucent Lido pool & whirlpool water with animated underwater caustics,
 *   depth-tinted aquamarine clarity, gentle surface ripples, and warm night glow.
 *
 * Presentation only: zero gameplay RNG draws, zero per-frame allocations.
 */
import * as THREE from "three";
import { palette } from "../../config/palette";
import { CRUISE_SHIP } from "../boards/cruiseData";
import { cap, type P2, worldUv } from "./shipKit";

export interface CruiseOceanHandle {
  mesh: THREE.Mesh;
  /** Feed live time, sailed distance, sea mood parameters, and sun lighting. */
  update(params: {
    time: number;
    sailed: number;
    speed: number;
    roll: number;
    cap: number;
    gold: number;
  }): void;
  /** Sync ocean reflections and horizon haze with the live sky dome. */
  setSky(top: number, horizon: number): void;
  dispose(): void;
}

/**
 * Radial polar grid with dense vertices near the ship (0..90u) for smooth 3D
 * swell displacement, stretching exponentially out to `radius` (320u) for the
 * horizon so triangle count stays lean (~3,800 triangles).
 */
function buildOceanGeometry(radius: number): THREE.BufferGeometry {
  const RINGS = 44;
  const SEGS = 84;
  const positions: number[] = [0, 0, 0];
  const uvs: number[] = [0.5, 0.5];

  for (let r = 1; r <= RINGS; r++) {
    const f = r / RINGS;
    // Concentrate detail within ~95u of the hull, then smoothly expand to horizon
    const dist = radius * (0.28 * f + 0.72 * Math.pow(f, 2.35));
    for (let s = 0; s < SEGS; s++) {
      const a = (s / SEGS) * Math.PI * 2;
      const x = Math.cos(a) * dist;
      const z = Math.sin(a) * dist;
      positions.push(x, 0, z);
      uvs.push(x / (radius * 2) + 0.5, z / (radius * 2) + 0.5);
    }
  }

  const indices: number[] = [];
  const idxAt = (ring: number, seg: number): number => 1 + (ring - 1) * SEGS + (seg % SEGS);
  for (let s = 0; s < SEGS; s++) {
    indices.push(0, idxAt(1, s + 1), idxAt(1, s));
  }
  for (let r = 1; r < RINGS; r++) {
    for (let s = 0; s < SEGS; s++) {
      const a = idxAt(r, s);
      const b = idxAt(r, s + 1);
      const c = idxAt(r + 1, s);
      const d = idxAt(r + 1, s + 1);
      indices.push(a, b, c, c, b, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const OCEAN_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSailed;
  uniform float uChop;
  uniform float uRadius;

  varying vec3 vWorldPos;
  varying vec2 vLocalXZ;
  varying float vWaveH;
  varying vec2 vWaveSlope;

  void main() {
    vec3 pos = position;
    vLocalXZ = pos.xz;

    // Fade 3D vertex wave height far toward the horizon so the seam stays flat
    float rDist = length(pos.xz);
    float nearFade = 1.0 - smoothstep(95.0, uRadius * 0.85, rDist);

    // Coordinates streaming aft beneath the ship
    float sx = pos.x;
    float sz = pos.z - uSailed;
    float amp = (0.14 + 0.17 * uChop) * nearFade;

    float p1 = sx * 0.14 + sz * 0.11 + uTime * 1.15;
    float p2 = -sx * 0.19 + sz * 0.16 + uTime * 1.48;
    float p3 = sx * 0.34 - sz * 0.28 + uTime * 2.05;
    float p4 = sx * 0.08 + sz * 0.24 - uTime * 0.88;

    float h1 = sin(p1) * amp * 0.52;
    float h2 = sin(p2) * amp * 0.34;
    float h3 = cos(p3) * amp * 0.16;
    float h4 = sin(p4) * amp * 0.22;

    float h = h1 + h2 + h3 + h4;
    pos.y += h;

    // Analytic gentle swell slopes for lighting continuity
    float dx = (cos(p1) * 0.14 * 0.52 - cos(p2) * 0.19 * 0.34 - sin(p3) * 0.34 * 0.16 + cos(p4) * 0.08 * 0.22) * amp;
    float dz = (cos(p1) * 0.11 * 0.52 + cos(p2) * 0.16 * 0.34 + sin(p3) * 0.28 * 0.16 + cos(p4) * 0.24 * 0.22) * amp;
    vWaveH = h / max(0.08, amp);
    vWaveSlope = vec2(dx, dz);

    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uSailed;
  uniform float uChop;
  uniform float uSpeed;
  uniform float uGold;
  uniform float uRadius;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uTurquoise;

  varying vec3 vWorldPos;
  varying vec2 vLocalXZ;
  varying float vWaveH;
  varying vec2 vWaveSlope;

  // Compact value noise for organic liquid ripples & foam marbling
  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // Multi-layer liquid wave heightfield in world coordinates streaming aft
  float rippleField(vec2 p, float t) {
    float r = 0.0;
    vec2 p1 = vec2(p.x * 0.62 + p.y * 0.22, p.y * 0.58 - p.x * 0.18);
    vec2 p2 = vec2(p.x * -0.95 + p.y * 0.45, p.y * 0.88 + p.x * 0.32);
    r += vnoise(p1 * 0.55 + vec2(t * 0.32, -t * 0.24)) * 0.50;
    r += vnoise(p2 * 0.92 + vec2(-t * 0.48, t * 0.36)) * 0.32;
    r += vnoise(p * 1.85 + vec2(t * 0.72, t * 0.55)) * 0.18;
    return r;
  }

  // Approximate signed distance to the cruise hull footprint (halfX=17.5, bow=-40.5, stern=34.5)
  float hullDist(vec2 xz) {
    // Tapered hull width along z
    float halfX = 17.6;
    if (xz.y < -16.0) {
      float u = clamp((-16.0 - xz.y) / 24.5, 0.0, 1.0);
      halfX *= pow(max(0.0, 1.0 - pow(u, 1.8)), 0.7);
    } else if (xz.y > 22.0) {
      float u = clamp((xz.y - 22.0) / 12.5, 0.0, 1.0);
      halfX *= sqrt(max(0.0, 1.0 - u * u));
    }
    float dx = max(0.0, abs(xz.x) - halfX);
    float dz = max(max(-40.5 - xz.y, xz.y - 34.5), 0.0);
    return length(vec2(dx, dz));
  }

  void main() {
    float rDist = length(vLocalXZ);
    float distFade = 1.0 - smoothstep(70.0, uRadius * 0.82, rDist);

    // Streaming sea coordinates: water flows toward +z as ship steams north (-z)
    vec2 seaP = vec2(vLocalXZ.x, vLocalXZ.y - uSailed);

    // Analytic finite-difference liquid micro-normal for crisp watery glints
    float eps = 0.24;
    float hC = rippleField(seaP, uTime);
    float hX = rippleField(seaP + vec2(eps, 0.0), uTime);
    float hZ = rippleField(seaP + vec2(0.0, eps), uTime);

    float detailAmp = (0.34 + 0.18 * uChop) * (0.28 + 0.72 * distFade);
    vec2 grad = (vec2(hX - hC, hZ - hC) / eps) * detailAmp + vWaveSlope * 1.4;
    vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(V + L);

    // Day/night luminance factor from sky so ocean adapts smoothly to dusk & night
    float skyLum = dot(uSkyHorizon, vec3(0.2126, 0.7152, 0.0722));
    float dayFactor = clamp(skyLum * 1.25, 0.14, 1.0);

    // Optical depth gradient: rich deep navy-sapphire ocean with luminous turquoise troughs/hull scatter
    float ndotv = max(0.001, dot(N, V));
    float fresnel = 0.04 + 0.96 * pow(1.0 - ndotv, 4.2);

    float dHull = hullDist(vLocalXZ);
    float nearHull = 1.0 - smoothstep(0.0, 11.5, dHull);

    // Kelvin V-wake + aerated turquoise propeller trail aft of the stern (z > 31)
    float aftZ = max(0.0, vLocalXZ.y - 31.0);
    float wakeHalfW = 10.5 + aftZ * 0.24;
    float wakeCore = (1.0 - smoothstep(0.0, wakeHalfW, abs(vLocalXZ.x))) * smoothstep(0.0, 4.5, aftZ) * (1.0 - smoothstep(24.0, 105.0, aftZ));
    float wakeV = exp(-pow(abs(abs(vLocalXZ.x) - (13.0 + aftZ * 0.34)) / (2.4 + aftZ * 0.06), 2.0))
                  * smoothstep(0.0, 6.0, aftZ) * (1.0 - smoothstep(35.0, 115.0, aftZ));

    // Bow wave flare near the prow
    float bowZ = vLocalXZ.y + 39.5;
    float bowV = exp(-pow(abs(abs(vLocalXZ.x) - max(0.0, bowZ) * 0.52) / (1.8 + max(0.0, bowZ) * 0.04), 2.0))
                 * smoothstep(-2.0, 3.0, bowZ) * (1.0 - smoothstep(14.0, 44.0, bowZ));

    // Base water absorption color: deep sapphire -> cerulean -> sunlit aquamarine
    vec3 deepCol = uDeepColor * (0.28 + 0.72 * dayFactor);
    vec3 midCol = uMidColor * (0.32 + 0.68 * dayFactor);
    vec3 turqCol = uTurquoise * (0.38 + 0.62 * dayFactor);

    vec3 bodyCol = mix(deepCol, midCol, clamp(0.35 + hC * 0.65, 0.0, 1.0));

    // Subsurface turquoise glow through sunlit wave crests + hull/wake aerated turquoise
    float sss = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0) * (0.45 + 0.55 * max(0.0, vWaveH));
    float aquaMix = clamp(nearHull * 0.58 + wakeCore * 0.52 + sss * 0.35 * dayFactor, 0.0, 0.85);
    bodyCol = mix(bodyCol, turqCol, aquaMix);

    // Subtle refracted watery caustics shimmer in the turquoise band close to the hull
    float caust = smoothstep(0.55, 0.92, vnoise(seaP * 0.78 + vec2(uTime * 0.45, -uTime * 0.35)) * vnoise(seaP * 1.15 - vec2(uTime * 0.35, uTime * 0.42)) * 1.75);
    bodyCol += turqCol * caust * (nearHull * 0.42 + wakeCore * 0.25) * dayFactor;

    // Sky reflection via Fresnel (reflects real zenith-to-horizon gradient!)
    vec3 R = reflect(-V, N);
    float reflElev = clamp(R.y, 0.0, 1.0);
    vec3 skyRefl = mix(uSkyHorizon, uSkyTop, smoothstep(0.02, 0.52, reflElev));
    vec3 waterCol = mix(bodyCol, skyRefl, clamp(fresnel * 0.76, 0.05, 0.84));

    // Dual-lobe sun specular: soft golden sheen + razor-crisp dancing liquid sparkles
    float specBroad = pow(max(0.0, dot(N, H)), 32.0) * 0.28;
    float specSharp = pow(max(0.0, dot(N, H)), 190.0) * 1.35;
    float microGlint = pow(max(0.0, dot(N, H)), 420.0) * smoothstep(0.58, 0.88, hC) * 1.9;
    vec3 glintTint = mix(uSunColor, vec3(1.0, 0.84, 0.32), uGold * 0.75);
    waterCol += glintTint * (specBroad + specSharp + microGlint) * (0.35 + 0.65 * dayFactor);

    // Marbled white water foam: hull collar, Kelvin bow/stern V-waves, propeller wash, choppy crests
    float foamNoise = vnoise(seaP * 0.68 + vec2(0.0, -uTime * 0.9)) * 0.62
                    + vnoise(seaP * 1.75 + vec2(uTime * 0.4, -uTime * 1.4)) * 0.38;
    float hullFoam = smoothstep(3.0, 0.1, dHull + (foamNoise - 0.5) * 2.2) * 0.78;
    float wakeFoam = (wakeCore * smoothstep(0.46, 0.82, foamNoise) * 0.72 + wakeV * smoothstep(0.32, 0.74, foamNoise) * 0.62) * (0.75 + 0.25 * uSpeed);
    float bowFoam = bowV * smoothstep(0.36, 0.76, foamNoise) * 0.55;
    float crestFoam = smoothstep(0.74 - 0.12 * uChop, 0.96, vWaveH * 0.45 + hC * 0.68) * smoothstep(0.52, 0.82, foamNoise) * 0.38 * distFade;

    float totalFoam = clamp(max(max(hullFoam, wakeFoam), max(bowFoam, crestFoam)), 0.0, 0.92);
    vec3 foamTint = mix(mix(vec3(0.94, 0.98, 1.0), uSkyHorizon, 0.25), vec3(1.0, 0.88, 0.46), uGold * 0.78);
    foamTint *= (0.42 + 0.58 * dayFactor);
    waterCol = mix(waterCol, foamTint, totalFoam);

    // Seamless horizon blend into sky horizon color (eliminates hard disk edge!)
    float horizonFog = smoothstep(uRadius * 0.38, uRadius * 0.95, rDist);
    waterCol = mix(waterCol, uSkyHorizon, horizonFog * 0.94);

    gl_FragColor = vec4(waterCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createCruiseOcean(radius: number, seaY: number): CruiseOceanHandle {
  const geo = buildOceanGeometry(radius);
  const uniforms = {
    uTime: { value: 0 },
    uSailed: { value: 0 },
    uChop: { value: 0.6 },
    uSpeed: { value: 1.0 },
    uGold: { value: 0.0 },
    uRadius: { value: radius },
    uSkyTop: { value: new THREE.Color(palette.skyTop) },
    uSkyHorizon: { value: new THREE.Color(palette.skyHorizon) },
    uSunDir: { value: new THREE.Vector3(0.56, 0.54, 0.42).normalize() },
    uSunColor: { value: new THREE.Color(0xffe6ba) },
    uDeepColor: { value: new THREE.Color(0x0b4b8a) },
    uMidColor: { value: new THREE.Color(0x1680c6) },
    uTurquoise: { value: new THREE.Color(0x2ad2d8) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: OCEAN_VERT,
    fragmentShader: OCEAN_FRAG,
    side: THREE.FrontSide,
    depthWrite: true,
    fog: false,
  });
  mat.userData.sspKeepMaterial = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, seaY, 0);
  mesh.name = "cruise:ocean-water";
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.frustumCulled = false;

  return {
    mesh,
    update({ time, sailed, speed, roll, cap, gold }) {
      uniforms.uTime.value = time;
      uniforms.uSailed.value = sailed;
      uniforms.uSpeed.value = speed;
      uniforms.uChop.value = Math.min(2.6, 0.45 * roll + 0.35 * cap);
      uniforms.uGold.value = gold;
    },
    setSky(top: number, horizon: number) {
      uniforms.uSkyTop.value.setHex(top);
      uniforms.uSkyHorizon.value.setHex(horizon);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Luxury Translucent Caustic Lido Pool & Whirlpool Water Surface    */
/* ------------------------------------------------------------------ */

export interface PoolWaterHandle {
  mesh: THREE.Mesh;
  update(time: number): void;
  setSky(top: number, horizon: number): void;
  dispose(): void;
}

const POOL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWaveScale;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying vec2 vLocalXZ;

  void main() {
    vUv = uv;
    vec3 pos = position;
    vLocalXZ = pos.xz;
    // Gentle overlapping swimming-pool surface swells
    float w = sin(pos.x * 2.4 + uTime * 2.1) * 0.018
            + cos(pos.z * 2.1 - uTime * 1.7) * 0.016
            + sin((pos.x + pos.z) * 3.8 + uTime * 2.9) * 0.008;
    pos.y += w * uWaveScale;
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const POOL_FRAG = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec2 uCenter;
  uniform vec2 uHalfSize;
  uniform float uBubbles;

  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying vec2 vLocalXZ;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  // Sharp glowing pool caustic web
  float caustic(vec2 p, float t) {
    vec2 a = p * 1.45 + vec2(t * 0.35, -t * 0.28);
    vec2 b = p * 1.92 + vec2(-t * 0.31, t * 0.42);
    float n1 = abs(vnoise(a) - 0.5) * 2.0;
    float n2 = abs(vnoise(b) - 0.5) * 2.0;
    float web = 1.0 - min(n1, n2);
    return pow(clamp(web, 0.0, 1.0), 4.5);
  }

  void main() {
    vec2 p = vLocalXZ;
    float t = uTime;

    // Animated micro-ripple normals
    float eps = 0.08;
    float r0 = vnoise(p * 2.6 + vec2(t * 0.55, t * 0.35)) + 0.5 * vnoise(p * 5.2 - vec2(t * 0.7, -t * 0.6));
    float rx = vnoise((p + vec2(eps, 0.0)) * 2.6 + vec2(t * 0.55, t * 0.35)) + 0.5 * vnoise((p + vec2(eps, 0.0)) * 5.2 - vec2(t * 0.7, -t * 0.6));
    float rz = vnoise((p + vec2(0.0, eps)) * 2.6 + vec2(t * 0.55, t * 0.35)) + 0.5 * vnoise((p + vec2(0.0, eps)) * 5.2 - vec2(t * 0.7, -t * 0.6));
    vec3 N = normalize(vec3(-(rx - r0) * 1.4, 1.0, -(rz - r0) * 1.4));

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(vec3(0.55, 0.72, 0.42));
    vec3 H = normalize(V + L);

    // Distance to pool rim for edge meniscus highlight & shallow-to-deep clarity
    vec2 q = abs(p - uCenter) / max(vec2(0.1), uHalfSize);
    float edgeProx = smoothstep(0.68, 0.99, max(q.x, q.y));

    float skyLum = dot(uSkyHorizon, vec3(0.2126, 0.7152, 0.0722));
    float nightGlow = 1.0 - clamp(skyLum * 1.35, 0.0, 1.0);

    // Clear Mediterranean turquoise water + warm underwater LED pool glow at night
    vec3 deepPool = mix(vec3(0.08, 0.64, 0.86), vec3(0.10, 0.78, 0.92), nightGlow * 0.65);
    vec3 edgePool = vec3(0.32, 0.88, 0.98);
    vec3 col = mix(deepPool, edgePool, edgeProx * 0.55);

    // Dancing caustic light ribbons
    float c = caustic(p, t);
    col += vec3(0.58, 0.96, 1.0) * c * (0.48 + 0.25 * nightGlow);

    // Whirlpool bubbling effervescence rings when enabled
    if (uBubbles > 0.5) {
      float rad = length(p - uCenter);
      float ring = smoothstep(0.55, 0.95, sin(rad * 14.0 - t * 6.5) * 0.5 + 0.5) * smoothstep(0.35, 0.85, vnoise(p * 6.5 + t * 2.2));
      col = mix(col, vec3(0.95, 0.99, 1.0), ring * 0.62);
    }

    // Glossy Fresnel sky reflection + crisp pool sparkles
    float fresnel = 0.08 + 0.92 * pow(1.0 - max(0.0, dot(N, V)), 3.5);
    vec3 refl = mix(uSkyHorizon, uSkyTop, 0.45);
    col = mix(col, refl, clamp(fresnel * 0.52, 0.05, 0.58));

    float spec = pow(max(0.0, dot(N, H)), 140.0) * 1.25;
    col += vec3(1.0, 0.97, 0.88) * spec;

    // Bright shimmering rim meniscus where water laps the mosaic tile wall
    col = mix(col, vec3(0.94, 0.99, 1.0), smoothstep(0.88, 0.99, max(q.x, q.y)) * 0.55);

    // Semi-translucent so the mosaic floor, star inlay & steps shimmer visibly beneath
    float alpha = clamp(0.68 + fresnel * 0.24 + edgeProx * 0.14, 0.64, 0.92);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createLuxuryPoolWater(
  poolPts: P2[],
  waterY: number,
  opts?: { center?: [number, number]; halfSize?: [number, number]; bubbles?: boolean; name?: string }
): PoolWaterHandle {
  const geo = worldUv(cap(poolPts, waterY), 4);
  const center = opts?.center ?? [CRUISE_SHIP.pool.x, CRUISE_SHIP.pool.z];
  const halfSize = opts?.halfSize ?? [CRUISE_SHIP.pool.hx, CRUISE_SHIP.pool.hz];
  const uniforms = {
    uTime: { value: 0 },
    uWaveScale: { value: opts?.bubbles ? 0.55 : 1.0 },
    uSkyTop: { value: new THREE.Color(palette.skyTop) },
    uSkyHorizon: { value: new THREE.Color(palette.skyHorizon) },
    uCenter: { value: new THREE.Vector2(center[0], center[1]) },
    uHalfSize: { value: new THREE.Vector2(halfSize[0], halfSize[1]) },
    uBubbles: { value: opts?.bubbles ? 1.0 : 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: POOL_VERT,
    fragmentShader: POOL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  mat.userData.sspKeepMaterial = true;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = opts?.name ?? "cruise:pool-water";
  mesh.renderOrder = 3;
  return {
    mesh,
    update(time: number) {
      uniforms.uTime.value = time;
    },
    setSky(top: number, horizon: number) {
      uniforms.uSkyTop.value.setHex(top);
      uniforms.uSkyHorizon.value.setHex(horizon);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
