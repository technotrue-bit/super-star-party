/**
 * SUPER STAR PARTY — Pure Physically-Based Camera, Color, Tone Mapping,
 * Halton Jitter, Blue Noise, and Kulla-Conty Energy Compensation Math.
 *
 * Pure deterministic utilities (zero gameplay `rng.ts` draws, 100% Node-safe
 * for Vitest unit verification and reused directly by GPU shaders/textures).
 */
import * as THREE from "three";

/* ------------------------------------------------------------------ */
/*  Physical Camera Exposure (EV100, Aperture, Shutter, ISO)          */
/* ------------------------------------------------------------------ */

export interface PhysicalCameraParams {
  /** f-number (e.g. 1.4, 2.0, 2.8, 4.0, 5.6, 8.0, 11, 16) */
  aperture: number;
  /** Shutter denominator (e.g. 60 means 1/60 s, 250 means 1/250 s) */
  shutterDenominator: number;
  /** Sensor ISO sensitivity (100 - 3200) */
  iso: number;
  /** Manual exposure compensation in EV stops (-3..+3) */
  evBias: number;
}

/**
 * Computes physical EV100 from aperture N, shutter duration t = 1/shutterDenom,
 * and ISO speed S:
 *   EV100 = log2(N^2 / t) - log2(S / 100)
 */
export function computeEV100(p: PhysicalCameraParams): number {
  const n = Math.max(0.7, p.aperture);
  const t = 1 / Math.max(1, p.shutterDenominator);
  const iso = Math.max(25, p.iso);
  return Math.log2((n * n) / t) - Math.log2(iso / 100);
}

/**
 * Converts EV100 + compensation bias into a calibrated linear exposure scale
 * normalized around a sunlit studio reference (EV100_ref = 10.6 -> ~1.0x).
 */
export function computePhysicalExposure(p: PhysicalCameraParams, referenceEv = 10.6): number {
  const ev = computeEV100(p) - p.evBias;
  const delta = referenceEv - ev;
  return Math.max(0.08, Math.min(12.0, Math.pow(2, delta)));
}

/**
 * Maps physical aperture (f/1.4..f/16) to a normalized Bokeh Circle-of-Confusion
 * blur scale: wide aperture (f/1.4) -> creamy shallow DOF, f/16 -> crisp deep DOF.
 */
export function apertureToBokehScale(aperture: number): number {
  const n = Math.max(1.2, aperture);
  return Math.max(0.04, Math.min(1.6, 2.4 / n));
}

/**
 * Maps shutter denominator to relative velocity motion blur shutter angle
 * (1/30s -> long cinematic streak, 1/1000s -> crisp freeze-frame).
 */
export function shutterToMotionBlurScale(shutterDenominator: number): number {
  const denom = Math.max(15, shutterDenominator);
  return Math.max(0.06, Math.min(1.8, 60 / denom));
}

/**
 * Maps ISO speed (100..3200) to relative CMOS sensor noise amplitude.
 */
export function isoToNoiseScale(iso: number): number {
  const norm = Math.max(0, Math.log2(Math.max(100, iso) / 100) / 5);
  return 0.15 + norm * 1.45;
}

/* ------------------------------------------------------------------ */
/*  Bradford White Balance (Kelvin + Tint -> Linear RGB Gains)        */
/* ------------------------------------------------------------------ */

/**
 * Computes linear RGB multipliers for a color temperature in Kelvin (2500K-10000K)
 * and green/magenta tint (-1..+1), normalized around D65 (6500K -> [1, 1, 1]).
 */
export function whiteBalanceGains(kelvin: number, tint = 0): [number, number, number] {
  const k = Math.max(2000, Math.min(12000, kelvin));
  // Smooth warm/cool offset relative to D65 daylight
  const t = (k - 6500) / 3500; // negative = warm amber, positive = cool blue
  const r = Math.max(0.55, Math.min(1.65, 1.0 - t * 0.28 + tint * 0.08));
  const g = Math.max(0.65, Math.min(1.45, 1.0 - Math.abs(t) * 0.04 - tint * 0.16));
  const b = Math.max(0.55, Math.min(1.65, 1.0 + t * 0.34 + tint * 0.08));
  // Preserve perceptual luminance (Rec.709)
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / luma, g / luma, b / luma];
}

/* ------------------------------------------------------------------ */
/*  ACES Filmic & AgX Tone Mapping (CPU reference matching GLSL)      */
/* ------------------------------------------------------------------ */

/** Narkowicz ACES Filmic scalar curve (used in tests + LUT baking). */
export function acesToneMapChannel(x: number): number {
  const v = Math.max(0, x);
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return Math.max(0, Math.min(1, (v * (a * v + b)) / (v * (c * v + d) + e)));
}

/** Troy Sobotka AgX sigmoid contrast approximation (log2 space, channel-wise). */
export function agxDefaultContrastApprox(x: number): number {
  const v = Math.max(0, Math.min(1, x));
  const x2 = v * v;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2 -
    40.14 * x4 * v +
    31.96 * x4 -
    6.868 * x2 * v +
    0.4298 * x2 +
    0.1191 * v -
    0.00232
  );
}

/** Full AgX RGB tone-map (inset matrix -> log2 -> contrast -> outset matrix). */
export function agxToneMapRGB(rIn: number, gIn: number, bIn: number): [number, number, number] {
  const r0 = Math.max(1e-6, rIn);
  const g0 = Math.max(1e-6, gIn);
  const b0 = Math.max(1e-6, bIn);
  // AgX inset matrix
  let r = 0.842479062253094 * r0 + 0.0784335999999992 * g0 + 0.0792237451477643 * b0;
  let g = 0.0423282422610123 * r0 + 0.878468636469772 * g0 + 0.0791661274605434 * b0;
  let b = 0.0423756549057051 * r0 + 0.0784336 * g0 + 0.879142973793104 * b0;

  const minEv = -12.47393;
  const maxEv = 4.026069;
  const mapLog = (c: number) =>
    agxDefaultContrastApprox(Math.max(0, Math.min(1, (Math.log2(Math.max(1e-6, c)) - minEv) / (maxEv - minEv))));
  r = mapLog(r);
  g = mapLog(g);
  b = mapLog(b);

  // AgX outset matrix (exact inverse of inset matrix; row sums ~= 1.0)
  const or = 1.19687900512017 * r - 0.0980208811401368 * g - 0.0990297440797205 * b;
  const og = -0.0528968517574562 * r + 1.15190312990417 * g - 0.0989611768448433 * b;
  const ob = -0.0529716355144438 * r - 0.0980434501171241 * g + 1.15107367264116 * b;
  return [
    Math.max(0, Math.min(1, or)),
    Math.max(0, Math.min(1, og)),
    Math.max(0, Math.min(1, ob)),
  ];
}

/* ------------------------------------------------------------------ */
/*  Kulla-Conty / Fdez-Agüera Multi-Scatter Energy Compensation       */
/* ------------------------------------------------------------------ */

/**
 * Evaluates the Fdez-Agüera multi-scatter specular energy compensation boost
 * multiplier (>= 1.0) as a function of grazing angle `ndotv` and perceptual
 * `roughness`. Prevents dark energy loss on rough dielectrics & metals.
 */
export function multiScatterEnergyFactor(ndotv: number, roughness: number): number {
  const n = Math.max(0.001, Math.min(1, ndotv));
  const r = Math.max(0.02, Math.min(1, roughness));
  // Analytic single-scatter directional albedo E(mu, alpha) approximation
  const alpha = r * r;
  const ess = Math.max(0.18, 1.0 - alpha * (0.48 - 0.24 * n));
  const ems = 1.0 - ess;
  // Energy recovery multiplier = 1 + Favg * Ems / Ess (bounded cleanly)
  return 1.0 + (ems / Math.max(0.25, ess)) * 0.65;
}

/* ------------------------------------------------------------------ */
/*  Halton (2, 3) Low-Discrepancy Sub-Pixel Jitter for TAA / TAAU     */
/* ------------------------------------------------------------------ */

export function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = Math.max(1, Math.floor(index));
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** Precomputed 16-tap centered Halton(2,3) sub-pixel offsets in [-0.5, +0.5]. */
export const HALTON_16: ReadonlyArray<readonly [number, number]> = Array.from({ length: 16 }, (_, i) => [
  halton(i + 1, 2) - 0.5,
  halton(i + 1, 3) - 0.5,
]);

/* ------------------------------------------------------------------ */
/*  Eye Adaptation Log-Luminance Step                                 */
/* ------------------------------------------------------------------ */

/**
 * Asymmetric exponential eye adaptation: bright flashes adapt quickly
 * (`speedUp`), dark shadows open pupils more gradually (`speedDown`).
 */
export function stepEyeAdaptation(
  currentLuma: number,
  targetLuma: number,
  dt: number,
  speedUp = 3.2,
  speedDown = 1.35,
): number {
  const clampedTarget = Math.max(0.05, Math.min(4.0, targetLuma));
  const speed = clampedTarget > currentLuma ? speedUp : speedDown;
  const k = 1 - Math.exp(-Math.max(0, dt) * speed);
  return currentLuma + (clampedTarget - currentLuma) * k;
}

/* ------------------------------------------------------------------ */
/*  Procedural 64x64 Blue-Noise DataTexture (Interleaved Gradient)    */
/* ------------------------------------------------------------------ */

export function createBlueNoiseData(size = 64): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  // Spatially uniform high-frequency interleaved gradient noise + golden-ratio decorrelated channels
  const fract = (v: number) => v - Math.floor(v);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n0 = fract(52.9829189 * fract(0.06711056 * x + 0.00583715 * y));
      const n1 = fract(52.9829189 * fract(0.06711056 * (x + 17) + 0.00583715 * (y + 31)));
      const n2 = fract(52.9829189 * fract(0.06711056 * (x + 41) + 0.00583715 * (y + 13)));
      out[idx] = Math.round(n0 * 255);
      out[idx + 1] = Math.round(n1 * 255);
      out[idx + 2] = Math.round(n2 * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

export function createBlueNoiseTexture(size = 64): THREE.DataTexture {
  const data = createBlueNoiseData(size);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/* ------------------------------------------------------------------ */
/*  Procedural 3D Color Grading LUTs (16x16x16 packed into 256x16)    */
/* ------------------------------------------------------------------ */

export type LutPresetId = "neutral" | "kodak-carnival" | "fuji-mint" | "starlight-teal" | "vintage-toy";

export interface LutPresetSpec {
  id: LutPresetId;
  label: string;
}

export const LUT_PRESETS: readonly LutPresetSpec[] = [
  { id: "neutral", label: "Studio Neutral" },
  { id: "kodak-carnival", label: "Kodak Carnival" },
  { id: "fuji-mint", label: "Fuji Mint Pop" },
  { id: "starlight-teal", label: "Starlight Teal-Gold" },
  { id: "vintage-toy", label: "Vintage Chrome" },
];

export function evaluateLutSample(
  preset: LutPresetId,
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (preset === "neutral") return [r, g, b];

  if (preset === "kodak-carnival") {
    // Warm sunlit highlights, subtle magenta-violet shadow richness, cheerful saturation
    const liftR = r + 0.025 * (1 - luma);
    const liftG = g + 0.01 * luma;
    const liftB = b - 0.035 * luma + 0.02 * (1 - luma);
    const s = 1.12;
    return [
      clamp01(luma + (liftR - luma) * s),
      clamp01(luma + (liftG - luma) * s),
      clamp01(luma + (liftB - luma) * s),
    ];
  }

  if (preset === "fuji-mint") {
    // Crisp pastel greens/cyans with bright clean whites
    const s = 1.1;
    const gr = r * 0.98;
    const gg = Math.pow(g, 0.95) * 1.03;
    const gb = Math.pow(b, 0.97) * 1.02;
    return [
      clamp01(luma + (gr - luma) * s),
      clamp01(luma + (gg - luma) * s),
      clamp01(luma + (gb - luma) * s),
    ];
  }

  if (preset === "starlight-teal") {
    // Classic cinema teal shadows + golden warm highlights
    const shadow = 1 - luma;
    const hi = luma * luma;
    return [
      clamp01(r - 0.06 * shadow + 0.08 * hi),
      clamp01(g + 0.03 * shadow + 0.03 * hi),
      clamp01(b + 0.09 * shadow - 0.07 * hi),
    ];
  }

  // vintage-toy: slightly faded matte blacks, creamy warm paper highlights, nostalgic contrast
  const c = (v: number) => clamp01(0.05 + 0.91 * (v * v * (3 - 2 * v) * 0.35 + v * 0.65));
  return [clamp01(c(r) * 1.04), clamp01(c(g) * 1.01), clamp01(c(b) * 0.91)];
}

/** Builds a 256x16 horizontal-strip 3D LUT (N=16 slices) DataTexture in linear space. */
export function createLutTexture(preset: LutPresetId, size = 16): THREE.DataTexture {
  const width = size * size;
  const height = size;
  const data = new Uint8Array(width * height * 4);
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const [or, og, ob] = evaluateLutSample(
          preset,
          r / (size - 1),
          g / (size - 1),
          b / (size - 1),
        );
        const x = b * size + r;
        const y = g;
        const idx = (y * width + x) * 4;
        data[idx] = Math.round(or * 255);
        data[idx + 1] = Math.round(og * 255);
        data[idx + 2] = Math.round(ob * 255);
        data[idx + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/* ------------------------------------------------------------------ */
/*  Texel Density Screen-Space Ratio Math                             */
/* ------------------------------------------------------------------ */

/**
 * Classifies texels-per-pixel ratio into normalized diagnostic heat scale:
 *   ratio < 0.7  -> under-sampled (blue)
 *   0.7..1.4     -> optimal 1:1 target (green)
 *   ratio > 1.4  -> over-sampled / wasteful (red/amber)
 */
export function classifyTexelDensity(texelsPerPixel: number): "under" | "optimal" | "over" {
  if (texelsPerPixel < 0.7) return "under";
  if (texelsPerPixel <= 1.45) return "optimal";
  return "over";
}
