/**
 * SUPER STAR PARTY — Procedural Scanned / Photogrammetry PBR Texture Engine.
 *
 * Synthesizes 6 rich multi-channel PBR material packs (sRGB Albedo, linear
 * Sobel Normal, linear Roughness, linear Metalness, linear AO/Cavity, linear
 * Heightfield, linear SSS Thickness), high-frequency micro-Detail maps, and
 * 4 crisp Decal stamps with zero external file dependencies and zero draws
 * from gameplay `rng.ts`.
 *
 * Also manages live Mip-Mapping (trilinear vs linear) and Anisotropic Filtering
 * (1x..16x) updates across every generated PBR texture.
 */
import * as THREE from "three";
import { surfaceState } from "./graphicsState";

export type PbrPresetId =
  | "fairground-cobble"
  | "boardwalk-planks"
  | "gummy-candy"
  | "brushed-brass"
  | "velvet-bigtop"
  | "pearl-porcelain";

export interface PbrMaterialPreset {
  id: PbrPresetId;
  name: string;
  blurb: string;
  category: "Photogrammetry Scan" | "Optical Toybox";
  baseColor: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  sheen: number;
  sheenRoughness: number;
  sheenColor: string;
  anisotropy: number;
  anisotropyRotation: number;
  iridescence: number;
  iridescenceIOR: number;
  transmission: number;
  ior: number;
  thickness: number;
  attenuationColor: string;
  sssStrength: number;
  sssColor: string;
  pomDepth: number;
  displacementScale: number;
  detailStrength: number;
  multiScatter: boolean;
  triplanar: boolean;
  textureBombing: boolean;
  layerBlend: number;
}

export const PBR_PRESETS: readonly PbrMaterialPreset[] = [
  {
    id: "fairground-cobble",
    name: "Fairground Cobble Scan",
    blurb: "Delighted photogrammetry cobble pavers with deep mortar heightfield, POM relief & moss crevices.",
    category: "Photogrammetry Scan",
    baseColor: "#fff4e2",
    roughness: 0.72,
    metalness: 0.04,
    clearcoat: 0.12,
    clearcoatRoughness: 0.35,
    sheen: 0,
    sheenRoughness: 0.6,
    sheenColor: "#ffffff",
    anisotropy: 0,
    anisotropyRotation: 0,
    iridescence: 0,
    iridescenceIOR: 1.3,
    transmission: 0,
    ior: 1.5,
    thickness: 0,
    attenuationColor: "#ffffff",
    sssStrength: 0,
    sssColor: "#ff9b5e",
    pomDepth: 0.055,
    displacementScale: 0.14,
    detailStrength: 0.72,
    multiScatter: true,
    triplanar: false,
    textureBombing: true,
    layerBlend: 0.32,
  },
  {
    id: "boardwalk-planks",
    name: "Boardwalk Timber Scan",
    blurb: "Scanned painted boardwalk planks with wood-grain normal, edge wear, and moisture darkening.",
    category: "Photogrammetry Scan",
    baseColor: "#ffe8cc",
    roughness: 0.64,
    metalness: 0.0,
    clearcoat: 0.28,
    clearcoatRoughness: 0.25,
    sheen: 0.12,
    sheenRoughness: 0.75,
    sheenColor: "#ffefc9",
    anisotropy: 0.22,
    anisotropyRotation: 0,
    iridescence: 0,
    iridescenceIOR: 1.3,
    transmission: 0,
    ior: 1.48,
    thickness: 0,
    attenuationColor: "#ffffff",
    sssStrength: 0,
    sssColor: "#ffb86c",
    pomDepth: 0.038,
    displacementScale: 0.09,
    detailStrength: 0.8,
    multiScatter: true,
    triplanar: false,
    textureBombing: false,
    layerBlend: 0.18,
  },
  {
    id: "gummy-candy",
    name: "Gummy Candy SSS",
    blurb: "Translucent sugar-dusted gummy polymer with backlit Subsurface Scattering and glossy coat.",
    category: "Optical Toybox",
    baseColor: "#ff4d94",
    roughness: 0.26,
    metalness: 0.0,
    clearcoat: 0.85,
    clearcoatRoughness: 0.09,
    sheen: 0.15,
    sheenRoughness: 0.45,
    sheenColor: "#ffd6ea",
    anisotropy: 0,
    anisotropyRotation: 0,
    iridescence: 0.18,
    iridescenceIOR: 1.38,
    transmission: 0.62,
    ior: 1.44,
    thickness: 1.35,
    attenuationColor: "#ff3377",
    sssStrength: 0.92,
    sssColor: "#ff88c2",
    pomDepth: 0.015,
    displacementScale: 0.05,
    detailStrength: 0.35,
    multiScatter: true,
    triplanar: false,
    textureBombing: false,
    layerBlend: 0,
  },
  {
    id: "brushed-brass",
    name: "Brushed Carnival Brass",
    blurb: "Lathe-spun anisotropic brushed gold-brass with Kulla-Conty energy compensation & patina wear.",
    category: "Photogrammetry Scan",
    baseColor: "#ffd23f",
    roughness: 0.3,
    metalness: 0.94,
    clearcoat: 0.35,
    clearcoatRoughness: 0.18,
    sheen: 0,
    sheenRoughness: 0.5,
    sheenColor: "#ffffff",
    anisotropy: 0.92,
    anisotropyRotation: 0.35,
    iridescence: 0.16,
    iridescenceIOR: 1.65,
    transmission: 0,
    ior: 1.85,
    thickness: 0,
    attenuationColor: "#ffffff",
    sssStrength: 0,
    sssColor: "#ffd23f",
    pomDepth: 0.018,
    displacementScale: 0.04,
    detailStrength: 0.65,
    multiScatter: true,
    triplanar: false,
    textureBombing: false,
    layerBlend: 0.15,
  },
  {
    id: "velvet-bigtop",
    name: "Velvet Big-Top Fabric",
    blurb: "Micro-woven plush circus awning fabric with grazing Fresnel Sheen and woven detail normal.",
    category: "Optical Toybox",
    baseColor: "#7b3ff2",
    roughness: 0.86,
    metalness: 0.0,
    clearcoat: 0,
    clearcoatRoughness: 0.5,
    sheen: 1.0,
    sheenRoughness: 0.38,
    sheenColor: "#ff8ce0",
    anisotropy: 0.35,
    anisotropyRotation: 0.78,
    iridescence: 0,
    iridescenceIOR: 1.3,
    transmission: 0,
    ior: 1.46,
    thickness: 0,
    attenuationColor: "#ffffff",
    sssStrength: 0.25,
    sssColor: "#b784ff",
    pomDepth: 0.025,
    displacementScale: 0.05,
    detailStrength: 0.9,
    multiScatter: true,
    triplanar: false,
    textureBombing: false,
    layerBlend: 0.1,
  },
  {
    id: "pearl-porcelain",
    name: "Iridescent Star Pearl",
    blurb: "Thin-film soap-bubble & mother-of-pearl lacquer with chromatic Fresnel interference & clearcoat.",
    category: "Optical Toybox",
    baseColor: "#fff8f0",
    roughness: 0.16,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    sheen: 0.25,
    sheenRoughness: 0.3,
    sheenColor: "#8ef6ff",
    anisotropy: 0.18,
    anisotropyRotation: 0,
    iridescence: 1.0,
    iridescenceIOR: 1.42,
    transmission: 0.28,
    ior: 1.58,
    thickness: 0.9,
    attenuationColor: "#b8f4ff",
    sssStrength: 0.35,
    sssColor: "#7ef6ff",
    pomDepth: 0.012,
    displacementScale: 0.04,
    detailStrength: 0.28,
    multiScatter: true,
    triplanar: false,
    textureBombing: false,
    layerBlend: 0,
  },
];

export interface PbrTextureSet {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  roughness: THREE.DataTexture;
  metalness: THREE.DataTexture;
  ao: THREE.DataTexture;
  height: THREE.DataTexture;
  thickness: THREE.DataTexture;
}

/* ------------------------------------------------------------------ */
/*  Deterministic Periodic Noise & Heightfield Generators (0 RNG!)    */
/* ------------------------------------------------------------------ */

function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const fx = u * period;
  const fy = v * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function fbmPeriodic(u: number, v: number, basePeriod: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u, v, p, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function voronoiCobble(u: number, v: number, cells: number, seed: number): { edge: number; cellId: number } {
  const fx = u * cells;
  const fy = v * cells;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  let f1 = 10;
  let f2 = 10;
  let cid = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const px = cx + 0.16 + 0.68 * hash2(cx, cy, cells, seed);
      const py = cy + 0.16 + 0.68 * hash2(cx, cy, cells, seed + 19);
      const d = Math.hypot(fx - px, fy - py);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        cid = hash2(cx, cy, cells, seed + 53);
      } else if (d < f2) {
        f2 = d;
      }
    }
  }
  return { edge: Math.min(1, (f2 - f1) * 3.1), cellId: cid };
}

const managedTextures = new Set<THREE.Texture>();
let cachedMaxAniso = 8;

export function setRendererMaxAnisotropy(maxAniso: number): void {
  cachedMaxAniso = Math.max(1, Math.min(16, Math.floor(maxAniso || 1)));
  applyTextureFilteringState();
}

function configureTexture(tex: THREE.DataTexture, isSRGB: boolean): THREE.DataTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = surfaceState.mipMapping;
  tex.minFilter = surfaceState.mipMapping ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(cachedMaxAniso, surfaceState.anisotropy);
  tex.needsUpdate = true;
  managedTextures.add(tex);
  return tex;
}

let lastAppliedAniso = -1;
let lastAppliedMip: boolean | null = null;

/** Re-applies live Mip-Mapping & Anisotropic Filtering settings to all PBR textures. */
export function applyTextureFilteringState(): void {
  const aniso = Math.min(cachedMaxAniso, surfaceState.anisotropy);
  const mip = surfaceState.mipMapping;
  if (aniso === lastAppliedAniso && mip === lastAppliedMip) return;
  lastAppliedAniso = aniso;
  lastAppliedMip = mip;
  for (const tex of managedTextures) {
    tex.anisotropy = aniso;
    tex.generateMipmaps = mip;
    tex.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    tex.needsUpdate = true;
  }
}

/** Synthesizes paired sRGB Albedo + linear Normal/Rough/Metal/AO/Height/Thickness DataTextures. */
export function generatePbrTextureSet(presetId: PbrPresetId, size = 256): PbrTextureSet {
  const n = size * size;
  const heightArr = new Float32Array(n);
  const albedo = new Uint8Array(n * 4);
  const rough = new Uint8Array(n * 4);
  const metal = new Uint8Array(n * 4);
  const ao = new Uint8Array(n * 4);
  const heightTexData = new Uint8Array(n * 4);
  const thicknessData = new Uint8Array(n * 4);

  const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const o = i * 4;

      let h = 0.5;
      let rC = 220;
      let gC = 210;
      let bC = 200;
      let rgh = 0.55;
      let met = 0.0;
      let cav = 1.0;
      let thick = 0.5;

      if (presetId === "fairground-cobble") {
        const vor = voronoiCobble(u, v, 6, 11);
        const grain = fbmPeriodic(u, v, 16, 23, 3);
        const mortar = 1 - Math.min(1, vor.edge * 1.35);
        const stoneH = clamp01(0.28 + Math.pow(vor.edge, 0.55) * 0.58 + (grain - 0.5) * 0.18);
        h = stoneH;
        const warmTint = 0.85 + vor.cellId * 0.22;
        const moss = mortar * clamp01(fbmPeriodic(u, v, 8, 91, 3) * 1.4 - 0.25);
        rC = Math.round(clamp01((0.76 * warmTint * (1 - mortar) + 0.34 * mortar) * (1 - moss) + 0.24 * moss) * 255);
        gC = Math.round(clamp01((0.7 * warmTint * (1 - mortar) + 0.31 * mortar) * (1 - moss) + 0.54 * moss) * 255);
        bC = Math.round(clamp01((0.63 * warmTint * (1 - mortar) + 0.29 * mortar) * (1 - moss) + 0.3 * moss) * 255);
        rgh = clamp01(0.56 + mortar * 0.36 + (grain - 0.5) * 0.16);
        met = 0.03;
        cav = clamp01(0.35 + vor.edge * 0.65);
        thick = 0.15;
      } else if (presetId === "boardwalk-planks") {
        const planks = 6;
        const plankIdx = Math.floor(v * planks);
        const pv = (v * planks) % 1;
        const seamY = Math.min(pv, 1 - pv);
        const stagger = (plankIdx % 2) * 0.5;
        const pu = (u * 2 + stagger) % 1;
        const seamX = Math.min(pu, 1 - pu);
        const seam = Math.min(seamY * 14, seamX * 26);
        const groove = clamp01(seam);
        const rings = Math.sin((u * 4 + fbmPeriodic(u, v * 0.5, 6, 41, 3) * 1.6) * Math.PI * 10) * 0.5 + 0.5;
        const grain = fbmPeriodic(u * 0.5, v * 3, 8, 17, 3);
        const plankTone = 0.86 + hash2(plankIdx, 3, 16, 7) * 0.22;
        h = clamp01(groove * (0.62 + rings * 0.16 + grain * 0.18));
        rC = Math.round(clamp01((0.76 + rings * 0.1) * plankTone * (0.38 + 0.62 * groove)) * 255);
        gC = Math.round(clamp01((0.55 + rings * 0.08) * plankTone * (0.34 + 0.66 * groove)) * 255);
        bC = Math.round(clamp01((0.36 + rings * 0.05) * plankTone * (0.3 + 0.7 * groove)) * 255);
        rgh = clamp01(0.46 + (1 - groove) * 0.42 + grain * 0.24);
        met = 0;
        cav = clamp01(0.28 + groove * 0.72);
        thick = 0.2;
      } else if (presetId === "gummy-candy") {
        const sugar = fbmPeriodic(u, v, 24, 67, 3);
        const swirl = Math.sin((u * 3 + v * 2 + fbmPeriodic(u, v, 4, 83, 2)) * Math.PI * 2) * 0.5 + 0.5;
        h = clamp01(0.55 + (sugar - 0.5) * 0.26 + swirl * 0.14);
        rC = Math.round(clamp01(0.95 + swirl * 0.05) * 255);
        gC = Math.round(clamp01(0.32 + swirl * 0.22) * 255);
        bC = Math.round(clamp01(0.58 + swirl * 0.18) * 255);
        rgh = clamp01(0.18 + sugar * 0.22);
        met = 0;
        cav = clamp01(0.75 + sugar * 0.25);
        thick = clamp01(0.35 + swirl * 0.55);
      } else if (presetId === "brushed-brass") {
        // Directional horizontal brush streaks for authentic anisotropic specular bands
        const streak = fbmPeriodic(u * 0.25, v * 4.0, 16, 101, 3);
        const micro = periodicNoise(u, v * 8, 32, 131);
        const patina = clamp01(fbmPeriodic(u, v, 6, 151, 3) * 1.4 - 0.65);
        h = clamp01(0.52 + (streak - 0.5) * 0.22 + (micro - 0.5) * 0.08 - patina * 0.18);
        rC = Math.round(clamp01(0.96 * (1 - patina) + 0.34 * patina) * 255);
        gC = Math.round(clamp01(0.79 * (1 - patina) + 0.56 * patina) * 255);
        bC = Math.round(clamp01(0.28 * (1 - patina) + 0.44 * patina) * 255);
        rgh = clamp01(0.22 + streak * 0.18 + patina * 0.45);
        met = clamp01(0.96 - patina * 0.55);
        cav = clamp01(0.82 - patina * 0.32);
        thick = 0.05;
      } else if (presetId === "velvet-bigtop") {
        // Fine diagonal twill weave + plush carnival stripes
        const stripe = Math.floor(u * 6) % 2 === 0 ? 1 : 0;
        const weave = (Math.sin(u * Math.PI * 64) * Math.sin(v * Math.PI * 64)) * 0.5 + 0.5;
        const nap = fbmPeriodic(u, v, 12, 173, 3);
        h = clamp01(0.45 + weave * 0.22 + (nap - 0.5) * 0.22);
        rC = Math.round((stripe ? 0.54 : 0.96) * (0.86 + nap * 0.14) * 255);
        gC = Math.round((stripe ? 0.27 : 0.91) * (0.86 + nap * 0.14) * 255);
        bC = Math.round((stripe ? 0.93 : 0.84) * (0.86 + nap * 0.14) * 255);
        rgh = clamp01(0.78 + weave * 0.16);
        met = 0;
        cav = clamp01(0.68 + weave * 0.32);
        thick = 0.48;
      } else {
        // pearl-porcelain: smooth nacreous swirls + delicate porcelain glaze dimples
        const nacre = fbmPeriodic(u, v, 5, 211, 4);
        const ripple = Math.sin((u * 2 + nacre * 2.2) * Math.PI * 4) * 0.5 + 0.5;
        h = clamp01(0.56 + (ripple - 0.5) * 0.16 + (nacre - 0.5) * 0.12);
        rC = Math.round(clamp01(0.95 + ripple * 0.04) * 255);
        gC = Math.round(clamp01(0.93 + nacre * 0.05) * 255);
        bC = Math.round(clamp01(0.96 - ripple * 0.04) * 255);
        rgh = clamp01(0.11 + (1 - ripple) * 0.14);
        met = clamp01(0.14 + ripple * 0.18);
        cav = clamp01(0.88 + ripple * 0.12);
        thick = clamp01(0.4 + nacre * 0.5);
      }

      heightArr[i] = h;
      albedo[o] = rC;
      albedo[o + 1] = gC;
      albedo[o + 2] = bC;
      albedo[o + 3] = 255;

      const rByte = Math.round(rgh * 255);
      rough[o] = rByte;
      rough[o + 1] = rByte;
      rough[o + 2] = rByte;
      rough[o + 3] = 255;

      const mByte = Math.round(met * 255);
      metal[o] = mByte;
      metal[o + 1] = mByte;
      metal[o + 2] = mByte;
      metal[o + 3] = 255;

      const aByte = Math.round(cav * 255);
      ao[o] = aByte;
      ao[o + 1] = aByte;
      ao[o + 2] = aByte;
      ao[o + 3] = 255;

      const hByte = Math.round(h * 255);
      heightTexData[o] = hByte;
      heightTexData[o + 1] = hByte;
      heightTexData[o + 2] = hByte;
      heightTexData[o + 3] = 255;

      const tByte = Math.round(thick * 255);
      thicknessData[o] = tByte;
      thicknessData[o + 1] = tByte;
      thicknessData[o + 2] = tByte;
      thicknessData[o + 3] = 255;
    }
  }

  // Sobel 3x3 heightfield -> crisp Tangent-Space Normal Map
  const normalData = new Uint8Array(n * 4);
  const strength = presetId === "fairground-cobble" ? 4.4 : presetId === "boardwalk-planks" ? 3.4 : 2.2;
  const hAt = (x: number, y: number) => heightArr[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const o = (y * size + x) * 4;
      normalData[o] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalData[o + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalData[o + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normalData[o + 3] = 255;
    }
  }

  return {
    albedo: configureTexture(new THREE.DataTexture(albedo, size, size, THREE.RGBAFormat), true),
    normal: configureTexture(new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat), false),
    roughness: configureTexture(new THREE.DataTexture(rough, size, size, THREE.RGBAFormat), false),
    metalness: configureTexture(new THREE.DataTexture(metal, size, size, THREE.RGBAFormat), false),
    ao: configureTexture(new THREE.DataTexture(ao, size, size, THREE.RGBAFormat), false),
    height: configureTexture(new THREE.DataTexture(heightTexData, size, size, THREE.RGBAFormat), false),
    thickness: configureTexture(new THREE.DataTexture(thicknessData, size, size, THREE.RGBAFormat), false),
  };
}

const presetTextureCache = new Map<PbrPresetId, PbrTextureSet>();
const boardTextureCache = new Map<PbrPresetId, PbrTextureSet>();

/** Full-resolution 256px photogrammetry set for Graphics Lab close-up inspection. */
export function getPbrTextureSet(presetId: PbrPresetId): PbrTextureSet {
  let set = presetTextureCache.get(presetId);
  if (!set) {
    set = generatePbrTextureSet(presetId, 256);
    presetTextureCache.set(presetId, set);
  }
  return set;
}

/** Fast 128px tiled PBR set for live board scenery (4x faster CPU synthesis & 4x less VRAM). */
export function getBoardPbrTextureSet(presetId: PbrPresetId): PbrTextureSet {
  const existingFull = presetTextureCache.get(presetId);
  if (existingFull) return existingFull;
  let set = boardTextureCache.get(presetId);
  if (!set) {
    set = generatePbrTextureSet(presetId, 128);
    boardTextureCache.set(presetId, set);
  }
  return set;
}

let detailNormalTex: THREE.DataTexture | null = null;
/** Shared high-frequency micro-detail normal & roughness texture for close-up inspection. */
export function getMicroDetailTexture(size = 64): THREE.DataTexture {
  if (detailNormalTex) return detailNormalTex;
  const n = size * size;
  const hArr = new Float32Array(n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      hArr[y * size + x] = fbmPeriodic(u, v, 16, 307, 3);
    }
  }
  const data = new Uint8Array(n * 4);
  const hAt = (x: number, y: number) => hArr[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * 3.0;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * 3.0;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      data[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[o + 3] = Math.round(hArr[y * size + x] * 255);
    }
  }
  detailNormalTex = configureTexture(new THREE.DataTexture(data, size, size, THREE.RGBAFormat), false);
  return detailNormalTex;
}

/* ------------------------------------------------------------------ */
/*  Procedural Surface Decal Stamp Textures (Star, Splash, Scuff, Mud)*/
/* ------------------------------------------------------------------ */

export type DecalStampId = "star-chalk" | "paint-splash" | "scuff-wear" | "puddle-ring";

const decalTexCache = new Map<DecalStampId, THREE.Texture>();

export function getDecalStampTexture(id: DecalStampId): THREE.Texture {
  const existing = decalTexCache.get(id);
  if (existing) return existing;

  if (typeof document === "undefined") {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    fallback.needsUpdate = true;
    decalTexCache.set(id, fallback);
    return fallback;
  }

  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;

  if (id === "star-chalk") {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 94 : 44;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(255, 210, 63, 0.88)";
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(43, 29, 78, 0.9)";
    ctx.stroke();
    ctx.restore();
  } else if (id === "paint-splash") {
    const blobs = [
      [0, 0, 62, "#ff4d94"],
      [-46, -24, 30, "#ff4d94"],
      [54, -18, 26, "#3fd6ff"],
      [34, 48, 28, "#ffd23f"],
      [-38, 44, 22, "#2ee6a8"],
      [-74, 6, 12, "#ff4d94"],
      [78, 22, 11, "#3fd6ff"],
    ] as const;
    for (const [bx, by, br, col] of blobs) {
      ctx.beginPath();
      ctx.arc(cx + bx, cy + by, br, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    }
  } else if (id === "scuff-wear") {
    ctx.strokeStyle = "rgba(43, 29, 78, 0.58)";
    ctx.lineCap = "round";
    for (let i = 0; i < 11; i++) {
      ctx.lineWidth = 6 + (i % 4) * 3;
      const y = 62 + i * 12;
      ctx.beginPath();
      ctx.moveTo(46 + (i % 3) * 14, y);
      ctx.quadraticCurveTo(cx, y - 14 + (i % 5) * 6, 206 - (i % 4) * 12, y + 6);
      ctx.stroke();
    }
  } else {
    // puddle-ring
    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 108);
    grad.addColorStop(0, "rgba(63, 214, 255, 0.34)");
    grad.addColorStop(0.68, "rgba(63, 214, 255, 0.52)");
    grad.addColorStop(0.82, "rgba(255, 255, 255, 0.72)");
    grad.addColorStop(1, "rgba(63, 214, 255, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(cachedMaxAniso, surfaceState.anisotropy);
  tex.needsUpdate = true;
  decalTexCache.set(id, tex);
  return tex;
}
