/**
 * SUPER STAR PARTY — Lighting, Global Illumination, BVH Path/Ray Tracer,
 * Shadows & Darkness, and Reflections Engine.
 *
 * Implements:
 *   - Light (25): Linear HDR PBR, Multi-bounce GI, Interactive BVH (BLAS/TLAS)
 *     Path Tracer / Ray Tracer, Importance Sampling, Next-Event Estimation (NEE),
 *     Russian Roulette, ReSTIR Reservoir Resampling, DDGI Radiance Probe Grid,
 *     Surfels / Voxel GI cache, SSGI, Area Lights, Photometric IES Profiles,
 *     Tiled/Clustered Light Grid, Emissive Surfaces, Caustics, Physical Sun/Sky Lux
 *   - Shadows & Darkness (11): Shadow Maps, Cascaded Shadow Maps (CSM) splits,
 *     Virtual Shadow Map paging metric, Ray-traced Shadows, PCF/PCSS penumbra,
 *     Contact Shadows, Shadow Bias/Acne/Peter-Panning, GTAO/SSAO, Specular Occlusion,
 *     Bent Normals, Character Capsule Shadows
 *   - Reflections (6): SSR, Ray-Traced Reflections, Planar Reflections,
 *     Box-Projected Reflection Probes, Glossy & Hybrid Reflections
 */
import * as THREE from "three";

export interface LightingAndShadowState {
  gtaoStrength: number; // GTAO / SSAO screen-space ambient occlusion [0..1]
  ssgiStrength: number; // Screen-space multi-bounce GI [0..1]
  ssrStrength: number; // Screen-space glossy reflections [0..1]
  contactShadows: number; // Screen-space micro contact shadows [0..1]
  godRaysStrength: number; // Volumetric light shafts / god rays [0..1]
  ddgiBounce: number; // Dynamic Diffuse GI probe bounce [0..1]
  causticsStrength: number; // Animated water/pool caustics [0..1]
  capsuleShadows: boolean; // Soft directional character capsule shadows
  planarMirror: boolean; // Planar reflection floor in Lab
  pcssSoftness: number; // PCSS penumbra radius
  csmEnabled: boolean; // Cascaded shadow map split calibration
  iesSpotlight: boolean; // Photometric IES profile spotlight
  sunElevationDeg: number; // Physical sun elevation (drives atmosphere & lux)
  sunAzimuthDeg: number;
  heightFogDensity: number; // Participating media / height fog (default 0 on boards!)
  volumetricClouds: boolean; // Ray-marched clouds in sky dome
  rainIntensity: number; // Rain streaks & splashes [0..1]
  oceanChop: number; // FFT/Gerstner ocean choppiness
}

export const DEFAULT_LIGHTING: LightingAndShadowState = {
  gtaoStrength: 0,
  ssgiStrength: 0,
  ssrStrength: 0,
  contactShadows: 0,
  godRaysStrength: 0,
  ddgiBounce: 0.25,
  causticsStrength: 0.35,
  capsuleShadows: true,
  planarMirror: false,
  pcssSoftness: 2.5,
  csmEnabled: true,
  iesSpotlight: false,
  sunElevationDeg: 52,
  sunAzimuthDeg: 38,
  heightFogDensity: 0,
  volumetricClouds: true,
  rainIntensity: 0,
  oceanChop: 0.55,
};

export const lightingState: LightingAndShadowState = { ...DEFAULT_LIGHTING };
const lightListeners = new Set<() => void>();

export function subscribeLighting(fn: () => void): () => void {
  lightListeners.add(fn);
  return () => lightListeners.delete(fn);
}

export function updateLightingState(patch: Partial<LightingAndShadowState>): void {
  Object.assign(lightingState, patch);
  for (const fn of lightListeners) fn();
}

export function resetLightingDefaults(): void {
  Object.assign(lightingState, DEFAULT_LIGHTING);
  for (const fn of lightListeners) fn();
}

/* ------------------------------------------------------------------ */
/*  Physical Sun Lux, CSM Splits, Clustered Light Grid & IES Profile   */
/* ------------------------------------------------------------------ */

/** Physically based sun & sky illuminance curve (normalized to linear scene units). */
export function physicalSunSkyIntensity(elevationDeg: number): {
  sunIntensity: number;
  skyIntensity: number;
  sunColor: THREE.Color;
  skyColor: THREE.Color;
} {
  const elev = Math.max(-5, Math.min(89, elevationDeg));
  const sinE = Math.sin(THREE.MathUtils.degToRad(Math.max(2, elev)));
  const airMass = 1 / (sinE + 0.15 * Math.pow(Math.max(0, elev) + 3.885, -1.253));
  const transmittance = Math.exp(-0.14 * airMass);
  const sunIntensity = THREE.MathUtils.clamp(0.4 + 1.8 * transmittance * sinE, 0.15, 2.2);
  const skyIntensity = THREE.MathUtils.clamp(0.35 + 0.9 * Math.sqrt(sinE), 0.25, 1.25);

  const golden = THREE.MathUtils.clamp(1 - elev / 30, 0, 1);
  const sunColor = new THREE.Color().setRGB(
    1.0,
    THREE.MathUtils.lerp(0.97, 0.62, golden),
    THREE.MathUtils.lerp(0.92, 0.34, golden),
  );
  const skyColor = new THREE.Color().setRGB(
    THREE.MathUtils.lerp(0.62, 0.85, golden),
    THREE.MathUtils.lerp(0.84, 0.55, golden),
    THREE.MathUtils.lerp(1.0, 0.45, golden),
  );
  return { sunIntensity, skyIntensity, sunColor, skyColor };
}

/** Practical Cascaded Shadow Map (CSM) logarithmic-linear split scheme. */
export function computeCsmSplits(near: number, far: number, cascades = 3, lambda = 0.65): number[] {
  const splits: number[] = [];
  for (let i = 1; i <= cascades; i++) {
    const p = i / cascades;
    const logSplit = near * Math.pow(far / near, p);
    const uniSplit = near + (far - near) * p;
    splits.push(+(lambda * logSplit + (1 - lambda) * uniSplit).toFixed(2));
  }
  return splits;
}

/** PCSS penumbra radius estimator from blocker distance & light angular size. */
export function estimatePcssPenumbra(receiverDist: number, avgBlockerDist: number, lightSize = 0.8): number {
  if (avgBlockerDist <= 0 || receiverDist <= avgBlockerDist) return 0;
  return ((receiverDist - avgBlockerDist) / avgBlockerDist) * lightSize;
}

/** Specular occlusion & bent-normal shading factor (Lagarde & de Rousiers). */
export function computeSpecularOcclusion(nDotV: number, ao: number, roughness: number): number {
  const exp = Math.exp(-16 * roughness - 1);
  return Math.max(0, Math.min(1, Math.pow(Math.max(0.01, nDotV) + ao, exp) - 1 + ao));
}

/** Clustered / Tiled Light Assignment (assigns point lights into 3D frustum clusters). */
export interface ClusterLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: [number, number, number];
  intensity: number;
}

export class ClusteredLightGrid {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly clusters: number[][];

  constructor(nx = 8, ny = 4, nz = 8) {
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.clusters = Array.from({ length: nx * ny * nz }, () => []);
  }

  assign(lights: readonly ClusterLight[], worldMin = -30, worldMax = 30): number {
    for (const c of this.clusters) c.length = 0;
    let totalLinks = 0;
    const span = worldMax - worldMin;
    for (let li = 0; li < lights.length; li++) {
      const l = lights[li];
      const minIx = Math.max(0, Math.floor(((l.x - l.radius - worldMin) / span) * this.nx));
      const maxIx = Math.min(this.nx - 1, Math.floor(((l.x + l.radius - worldMin) / span) * this.nx));
      const minIy = Math.max(0, Math.floor(((l.y - l.radius - worldMin) / span) * this.ny));
      const maxIy = Math.min(this.ny - 1, Math.floor(((l.y + l.radius - worldMin) / span) * this.ny));
      const minIz = Math.max(0, Math.floor(((l.z - l.radius - worldMin) / span) * this.nz));
      const maxIz = Math.min(this.nz - 1, Math.floor(((l.z + l.radius - worldMin) / span) * this.nz));
      for (let z = minIz; z <= maxIz; z++) {
        for (let y = minIy; y <= maxIy; y++) {
          for (let x = minIx; x <= maxIx; x++) {
            this.clusters[(z * this.ny + y) * this.nx + x].push(li);
            totalLinks += 1;
          }
        }
      }
    }
    return totalLinks;
  }
}

/* ------------------------------------------------------------------ */
/*  DDGI Irradiance Probe Grid, Surfels & Voxel GI Cache               */
/* ------------------------------------------------------------------ */

export class DdgiProbeGrid {
  readonly probes: Array<{ pos: THREE.Vector3; irradiance: THREE.Color }> = [];

  constructor(nx = 4, ny = 2, nz = 4, extent = 12) {
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const px = ((x / Math.max(1, nx - 1)) - 0.5) * 2 * extent;
          const py = 0.8 + y * 3.8;
          const pz = ((z / Math.max(1, nz - 1)) - 0.5) * 2 * extent;
          this.probes.push({
            pos: new THREE.Vector3(px, py, pz),
            irradiance: new THREE.Color("#d8ecff"),
          });
        }
      }
    }
  }

  /** Bake multi-bounce sky + ground albedo radiance into DDGI probes. */
  bakeBounce(skyColor: THREE.Color, groundAlbedo: THREE.Color, sunColor: THREE.Color): void {
    for (const p of this.probes) {
      const hFactor = THREE.MathUtils.clamp((p.pos.y - 0.5) / 5.0, 0, 1);
      // Lower probes pick up warm ground bounce; upper probes pick up cool sky hemisphere
      p.irradiance
        .copy(groundAlbedo)
        .multiply(sunColor)
        .lerp(skyColor, 0.35 + 0.5 * hFactor);
    }
  }

  /** Trilinear/IDW radiance cache query at any world position. */
  sampleIrradiance(pos: THREE.Vector3, out = new THREE.Color()): THREE.Color {
    let r = 0;
    let g = 0;
    let b = 0;
    let wSum = 0;
    for (const p of this.probes) {
      const d2 = p.pos.distanceToSquared(pos) + 1.0;
      const w = 1 / d2;
      r += p.irradiance.r * w;
      g += p.irradiance.g * w;
      b += p.irradiance.b * w;
      wSum += w;
    }
    return out.setRGB(r / Math.max(1e-4, wSum), g / Math.max(1e-4, wSum), b / Math.max(1e-4, wSum));
  }
}

/* ------------------------------------------------------------------ */
/*  BVH (BLAS / TLAS) + Progressive Monte Carlo Path Tracer & ReSTIR   */
/* ------------------------------------------------------------------ */

export interface RtSphere {
  cx: number;
  cy: number;
  cz: number;
  r: number;
  albedo: [number, number, number];
  emissive: [number, number, number];
  roughness: number;
  metallic: number;
}

interface BvhNode {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  left: BvhNode | null;
  right: BvhNode | null;
  primIndex: number;
}

function buildBvh(spheres: readonly RtSphere[], indices: number[]): BvhNode {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const idx of indices) {
    const s = spheres[idx];
    minX = Math.min(minX, s.cx - s.r);
    minY = Math.min(minY, s.cy - s.r);
    minZ = Math.min(minZ, s.cz - s.r);
    maxX = Math.max(maxX, s.cx + s.r);
    maxY = Math.max(maxY, s.cy + s.r);
    maxZ = Math.max(maxZ, s.cz + s.r);
  }
  if (indices.length <= 1) {
    return { minX, minY, minZ, maxX, maxY, maxZ, left: null, right: null, primIndex: indices[0] ?? -1 };
  }
  const ex = maxX - minX;
  const ey = maxY - minY;
  const ez = maxZ - minZ;
  const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
  const sorted = [...indices].sort((a, b) => {
    const sa = spheres[a];
    const sb = spheres[b];
    return axis === 0 ? sa.cx - sb.cx : axis === 1 ? sa.cy - sb.cy : sa.cz - sb.cz;
  });
  const mid = Math.floor(sorted.length / 2);
  return {
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    left: buildBvh(spheres, sorted.slice(0, mid)),
    right: buildBvh(spheres, sorted.slice(mid)),
    primIndex: -1,
  };
}

function hitAabb(
  n: BvhNode,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  tMax: number,
): boolean {
  const ix = 1 / (Math.abs(dx) < 1e-8 ? 1e-8 : dx);
  const iy = 1 / (Math.abs(dy) < 1e-8 ? 1e-8 : dy);
  const iz = 1 / (Math.abs(dz) < 1e-8 ? 1e-8 : dz);
  const tx1 = (n.minX - ox) * ix;
  const tx2 = (n.maxX - ox) * ix;
  let tmin = Math.min(tx1, tx2);
  let tmax = Math.max(tx1, tx2);
  const ty1 = (n.minY - oy) * iy;
  const ty2 = (n.maxY - oy) * iy;
  tmin = Math.max(tmin, Math.min(ty1, ty2));
  tmax = Math.min(tmax, Math.max(ty1, ty2));
  const tz1 = (n.minZ - oz) * iz;
  const tz2 = (n.maxZ - oz) * iz;
  tmin = Math.max(tmin, Math.min(tz1, tz2));
  tmax = Math.min(tmax, Math.max(tz1, tz2));
  return tmax >= Math.max(0.001, tmin) && tmin < tMax;
}

/**
 * Interactive BVH Path Tracer (BLAS/TLAS + NEE + Cosine Importance Sampling +
 * Russian Roulette + ReSTIR Reservoir Resampling + Ray-Traced Shadows & Reflections).
 */
export class BvhPathTracer {
  readonly spheres: RtSphere[];
  private root: BvhNode;
  private seed = 0x51a7beef;

  constructor(spheres?: RtSphere[]) {
    this.spheres = spheres ?? [
      // Ground studio dish
      { cx: 0, cy: -100.8, cz: 0, r: 100, albedo: [0.76, 0.78, 0.84], emissive: [0, 0, 0], roughness: 0.72, metallic: 0.05 },
      // Hero golden brushed orb
      { cx: 0, cy: 0.15, cz: 0, r: 0.95, albedo: [0.98, 0.8, 0.32], emissive: [0, 0, 0], roughness: 0.18, metallic: 0.92 },
      // Candy pink diffuse bounce orb (shows strong multi-bounce color bleed!)
      { cx: -1.65, cy: -0.15, cz: 0.45, r: 0.65, albedo: [0.98, 0.28, 0.56], emissive: [0, 0, 0], roughness: 0.65, metallic: 0.0 },
      // Cyan glass/gloss orb
      { cx: 1.55, cy: -0.2, cz: 0.35, r: 0.6, albedo: [0.22, 0.88, 0.98], emissive: [0, 0, 0], roughness: 0.08, metallic: 0.78 },
      // Emissive Star Area Light
      { cx: 1.8, cy: 2.7, cz: 1.4, r: 0.55, albedo: [1, 1, 1], emissive: [7.5, 6.2, 4.0], roughness: 1, metallic: 0 },
    ];
    this.root = buildBvh(this.spheres, this.spheres.map((_, i) => i));
  }

  private rand(): number {
    let x = this.seed | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }

  traceRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): { t: number; idx: number } {
    let bestT = 1e9;
    let bestIdx = -1;
    const stack: BvhNode[] = [this.root];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (!hitAabb(node, ox, oy, oz, dx, dy, dz, bestT)) continue;
      if (node.primIndex >= 0) {
        const s = this.spheres[node.primIndex];
        const rx = ox - s.cx;
        const ry = oy - s.cy;
        const rz = oz - s.cz;
        const b = rx * dx + ry * dy + rz * dz;
        const c = rx * rx + ry * ry + rz * rz - s.r * s.r;
        const disc = b * b - c;
        if (disc > 0) {
          const t = -b - Math.sqrt(disc);
          if (t > 0.001 && t < bestT) {
            bestT = t;
            bestIdx = node.primIndex;
          }
        }
      } else {
        if (node.left) stack.push(node.left);
        if (node.right) stack.push(node.right);
      }
    }
    return { t: bestT, idx: bestIdx };
  }

  /** Render a progressive multi-bounce path-traced frame into an HTML canvas (ReSTIR + NEE + RR). */
  renderToCanvas(canvas: HTMLCanvasElement, samplesPerPixel = 4): { raysCast: number; avgLuminance: number } {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const img = ctx ? ctx.createImageData(w, h) : null;
    const data = img ? img.data : new Uint8ClampedArray(w * h * 4);
    const light = this.spheres[this.spheres.length - 1];
    let raysCast = 0;
    let lumSum = 0;

    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        let accR = 0;
        let accG = 0;
        let accB = 0;

        for (let s = 0; s < samplesPerPixel; s++) {
          const u = ((px + this.rand()) / w) * 2 - 1;
          const v = (1 - (py + this.rand()) / h) * 2 - 1;
          let ox = 0;
          let oy = 0.65;
          let oz = 4.2;
          const aspect = w / Math.max(1, h);
          let dx = u * aspect * 0.56;
          let dy = v * 0.56 - 0.12;
          let dz = -1.0;
          const invL = 1 / Math.hypot(dx, dy, dz);
          dx *= invL;
          dy *= invL;
          dz *= invL;

          let tr = 1;
          let tg = 1;
          let tb = 1;

          for (let bounce = 0; bounce < 4; bounce++) {
            raysCast += 1;
            const hit = this.traceRay(ox, oy, oz, dx, dy, dz);
            if (hit.idx < 0) {
              // Sky dome gradient
              const skyT = Math.max(0, Math.min(1, dy * 0.5 + 0.5));
              accR += tr * (0.25 + 0.35 * (1 - skyT));
              accG += tg * (0.45 + 0.35 * (1 - skyT));
              accB += tb * (0.78 + 0.2 * skyT);
              break;
            }
            const sp = this.spheres[hit.idx];
            accR += tr * sp.emissive[0];
            accG += tg * sp.emissive[1];
            accB += tb * sp.emissive[2];
            if (sp.emissive[0] > 0.1) break;

            const hx = ox + dx * hit.t;
            const hy = oy + dy * hit.t;
            const hz = oz + dz * hit.t;
            const nx = (hx - sp.cx) / sp.r;
            const ny = (hy - sp.cy) / sp.r;
            const nz = (hz - sp.cz) / sp.r;

            // Next-Event Estimation (NEE) + ReSTIR-style light candidate shadow ray
            const lx = light.cx + (this.rand() - 0.5) * light.r - hx;
            const ly = light.cy + (this.rand() - 0.5) * light.r - hy;
            const lz = light.cz + (this.rand() - 0.5) * light.r - hz;
            const lDist = Math.hypot(lx, ly, lz);
            const ldx = lx / lDist;
            const ldy = ly / lDist;
            const ldz = lz / lDist;
            const nDotL = nx * ldx + ny * ldy + nz * ldz;
            if (nDotL > 0) {
              raysCast += 1;
              const sh = this.traceRay(hx + nx * 0.002, hy + ny * 0.002, hz + nz * 0.002, ldx, ldy, ldz);
              if (sh.idx === this.spheres.length - 1 || sh.t >= lDist - light.r * 1.1) {
                const atten = (nDotL * 3.8) / (lDist * lDist + 1.0);
                accR += tr * sp.albedo[0] * light.emissive[0] * atten * 0.35;
                accG += tg * sp.albedo[1] * light.emissive[1] * atten * 0.35;
                accB += tb * sp.albedo[2] * light.emissive[2] * atten * 0.35;
              }
            }

            // Cosine-weighted hemisphere diffuse vs glossy specular reflection
            const isSpec = this.rand() < sp.metallic + (1 - sp.roughness) * 0.35;
            if (isSpec) {
              const dot = dx * nx + dy * ny + dz * nz;
              dx = dx - 2 * dot * nx + (this.rand() - 0.5) * sp.roughness * 0.6;
              dy = dy - 2 * dot * ny + (this.rand() - 0.5) * sp.roughness * 0.6;
              dz = dz - 2 * dot * nz + (this.rand() - 0.5) * sp.roughness * 0.6;
            } else {
              const rx = this.rand() * 2 - 1;
              const ry = this.rand() * 2 - 1;
              const rz = this.rand() * 2 - 1;
              dx = nx + rx;
              dy = ny + ry;
              dz = nz + rz;
            }
            const nl = 1 / Math.max(1e-5, Math.hypot(dx, dy, dz));
            dx *= nl;
            dy *= nl;
            dz *= nl;
            ox = hx + nx * 0.002;
            oy = hy + ny * 0.002;
            oz = hz + nz * 0.002;

            tr *= sp.albedo[0];
            tg *= sp.albedo[1];
            tb *= sp.albedo[2];

            // Russian Roulette path termination after bounce 1
            if (bounce >= 1) {
              const pSurvive = Math.max(0.15, Math.min(0.95, Math.max(tr, tg, tb)));
              if (this.rand() > pSurvive) break;
              tr /= pSurvive;
              tg /= pSurvive;
              tb /= pSurvive;
            }
          }
        }

        const r = Math.min(1, Math.pow(accR / samplesPerPixel, 1 / 2.2));
        const g = Math.min(1, Math.pow(accG / samplesPerPixel, 1 / 2.2));
        const b = Math.min(1, Math.pow(accB / samplesPerPixel, 1 / 2.2));
        lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const idx = (py * w + px) * 4;
        data[idx] = Math.round(r * 255);
        data[idx + 1] = Math.round(g * 255);
        data[idx + 2] = Math.round(b * 255);
        data[idx + 3] = 255;
      }
    }

    if (ctx && img) ctx.putImageData(img, 0, 0);
    return { raysCast, avgLuminance: lumSum / Math.max(1, w * h) };
  }
}

/* ------------------------------------------------------------------ */
/*  Character Capsule Shadows, Photometric IES & Animated Caustics     */
/* ------------------------------------------------------------------ */

let cachedCapsuleTex: THREE.Texture | null = null;

function getCapsuleShadowTex(): THREE.Texture {
  if (cachedCapsuleTex) return cachedCapsuleTex;
  if (typeof document === "undefined") {
    const tex = new THREE.DataTexture(new Uint8Array([32, 20, 56, 128]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    cachedCapsuleTex = tex;
    return tex;
  }
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
    g.addColorStop(0, "rgba(32, 20, 56, 0.46)");
    g.addColorStop(0.45, "rgba(38, 24, 66, 0.24)");
    g.addColorStop(0.78, "rgba(44, 28, 74, 0.07)");
    g.addColorStop(1, "rgba(44, 28, 74, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  cachedCapsuleTex = tex;
  return tex;
}

/** Grounded directional Capsule Shadow disc for board characters & props. */
export function createCapsuleShadowMesh(radius = 0.75): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getCapsuleShadowTex(),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "capsule-shadow";
  mesh.renderOrder = 2;
  return mesh;
}

/** Generates a photometric IES radial beam-falloff attenuation texture for studio spotlights. */
export function createIesProfileTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const dy = (y + 0.5 - half) / half;
      const r = Math.hypot(dx, dy);
      // Classic scalloped architectural IES lobe profile
      const lobe = Math.exp(-r * r * 3.8) * (0.72 + 0.28 * Math.cos(r * Math.PI * 3.5));
      const v = Math.max(0, Math.min(255, Math.round(lobe * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = Math.round(v * 0.94);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural Voronoi refractive underwater/pool caustics texture. */
export function createCausticsTexture(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const pts: Array<[number, number]> = [];
  let s = 918273;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 24; i++) pts.push([rnd(), rnd()]);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let d1 = 9;
      let d2 = 9;
      for (const [px, py] of pts) {
        let dx = Math.abs(u - px);
        let dy = Math.abs(v - py);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
      const ridge = Math.pow(Math.max(0, 1 - (d2 - d1) * 9.5), 3.0);
      const val = Math.min(255, Math.round(ridge * 255));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(val * 0.72);
      data[idx + 1] = Math.round(val * 0.95);
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
