/**
 * SUPER STAR PARTY — Global Surface, Material & Cinematic Camera State Store.
 *
 * Persists player defaults (`Stylized PBR Toybox` vs `Classic Cel`, tone map,
 * AA mode, anisotropy) in localStorage, exposes shared GLSL uniform references
 * so every live board mesh and Graphics Lab specimen updates in zero allocations,
 * and detects software WebGL safely via renderer string only.
 */
import * as THREE from "three";
import type { LutPresetId } from "./cameraMath";
import { isLightingMoodId, syncBoundLightingMood, type LightingMoodId } from "./lightingDirector";

export type VisualStyleMode = "pbr" | "cel";
export type SurfaceDebugMode = "none" | "texel" | "vt" | "normal" | "roughness" | "fresnel";
export type CameraDebugMode = "none" | "motion" | "disocclusion" | "depth" | "bluenoise";
export type ToneMapMode = "agx" | "aces" | "neutral" | "off";
export type AntiAliasMode = "taa" | "taau" | "fxaa" | "smaa" | "msaa" | "off";
export type SnowDustKind = "snow" | "dust";

export interface SurfaceSettings {
  style: VisualStyleMode;
  lightingMood: LightingMoodId;
  wetness: number; // 0..1 puddles + ripples + darkened albedo
  snowDust: number; // 0..1 upward accumulation
  snowKind: SnowDustKind;
  wear: number; // 0..1 edge wear & dirt cavity
  specularAA: boolean; // Tokuyoshi-Kaplanyan geometric specular AA
  mipMapping: boolean; // Trilinear mipmaps vs no-mip comparison
  mipBias: number; // -1..+2 LOD bias
  anisotropy: 1 | 2 | 4 | 8 | 16;
  surfaceDebug: SurfaceDebugMode;
}

export interface CameraPipelineSettings {
  enabled: boolean; // Master cinematic compositor active (auto-on in PBR or Lab)
  toneMap: ToneMapMode;
  autoExposure: boolean;
  aperture: number; // f/1.4..f/16
  shutterDenominator: number; // 30..2000 (1/N sec)
  iso: number; // 100..3200
  evBias: number; // -2.5..+2.5
  whiteBalanceK: number; // 2800..9500 K
  whiteBalanceTint: number; // -1..+1
  lutPreset: LutPresetId;
  lutStrength: number; // 0..1
  dofEnabled: boolean;
  focusDistance: number; // world units
  motionBlurEnabled: boolean;
  motionBlurStrength: number; // 0..1.5
  bloomStrength: number; // 0..1.5
  bloomThreshold: number; // 0.5..1.6
  anamorphicGlare: number; // 0..1
  lensFlareStrength: number; // 0..1
  halationStrength: number; // 0..1
  chromaticAberration: number; // 0..1
  lensDistortion: number; // -0.35..+0.35 (barrel / pincushion)
  vignetteStrength: number; // 0..1
  filmGrainStrength: number; // 0..1
  aaMode: AntiAliasMode;
  taauScale: number; // 0.5 | 0.67 | 0.75 | 1.0
  ghostingClamp: number; // 0.6..2.5 (YCoCg variance clamp gamma; lower = less ghosting)
  disocclusionSensitivity: number; // 0.1..2.0
  temporalStability: number; // 0..1 (Karis firefly / flicker suppression)
  imageStabilization: boolean; // Gimbal damped stabilization vs handheld micro-shake
  svgfDenoise: boolean; // SVGF / 3-step a-trous wavelet denoiser
  svgfStrength: number; // 0..1
  blueNoiseDithering: boolean;
  cameraDebug: CameraDebugMode;
}

const LS_GRAPHICS_KEY = "ssp.graphics.v3";

/** Detect software WebGL (SwiftShader/llvmpipe) strictly from renderer string. */
export const isSoftwareGl: boolean = (() => {
  if (typeof document === "undefined") return false;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
})();

export const DEFAULT_SURFACE: SurfaceSettings = {
  style: "pbr",
  lightingMood: "golden",
  wetness: 0,
  snowDust: 0,
  snowKind: "snow",
  wear: 0,
  specularAA: true,
  mipMapping: true,
  mipBias: 0,
  anisotropy: 8,
  surfaceDebug: "none",
};

export const DEFAULT_CAMERA: CameraPipelineSettings = {
  enabled: true,
  toneMap: "aces",
  autoExposure: false,
  aperture: 4.0,
  shutterDenominator: 125,
  iso: 100,
  evBias: 0.0,
  whiteBalanceK: 6500,
  whiteBalanceTint: 0,
  lutPreset: "neutral",
  lutStrength: 0.75,
  dofEnabled: false,
  focusDistance: 14,
  motionBlurEnabled: false,
  motionBlurStrength: 0.65,
  bloomStrength: 0.08,
  bloomThreshold: 1.55,
  anamorphicGlare: 0,
  lensFlareStrength: 0,
  halationStrength: 0,
  chromaticAberration: 0,
  lensDistortion: 0,
  vignetteStrength: 0,
  filmGrainStrength: 0,
  aaMode: isSoftwareGl ? "fxaa" : "msaa",
  taauScale: 0.75,
  ghostingClamp: 1.0,
  disocclusionSensitivity: 1.0,
  temporalStability: 0.85,
  imageStabilization: true,
  svgfDenoise: false,
  svgfStrength: 0.55,
  blueNoiseDithering: true,
  cameraDebug: "none",
};

function loadPersisted(): { surface: SurfaceSettings; camera: CameraPipelineSettings } {
  const surface = { ...DEFAULT_SURFACE };
  const camera = { ...DEFAULT_CAMERA };
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LS_GRAPHICS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          style: VisualStyleMode;
          lightingMood: LightingMoodId;
          toneMap: ToneMapMode;
          aaMode: AntiAliasMode;
          anisotropy: 1 | 2 | 4 | 8 | 16;
          lutPreset: LutPresetId;
        }>;
        if (parsed.style === "pbr" || parsed.style === "cel") surface.style = parsed.style;
        if (isLightingMoodId(parsed.lightingMood)) surface.lightingMood = parsed.lightingMood;
        if (parsed.toneMap && ["agx", "aces", "neutral", "off"].includes(parsed.toneMap)) {
          camera.toneMap = parsed.toneMap;
        }
        if (parsed.aaMode && ["taa", "taau", "fxaa", "smaa", "msaa", "off"].includes(parsed.aaMode)) {
          camera.aaMode = parsed.aaMode;
        }
        if (parsed.anisotropy && [1, 2, 4, 8, 16].includes(parsed.anisotropy)) {
          surface.anisotropy = parsed.anisotropy;
        }
        if (parsed.lutPreset) camera.lutPreset = parsed.lutPreset;
      }
    }
  } catch {
    /* private mode */
  }
  return { surface, camera };
}

const initial = loadPersisted();

export const surfaceState: SurfaceSettings = initial.surface;
export const cameraState: CameraPipelineSettings = initial.camera;

/**
 * Shared GLSL uniforms referenced directly by every Stylized PBR material on
 * live boards and in the Graphics Lab -> updating once updates all shaders
 * with zero allocations and zero recompilation.
 */
export const sharedSurfaceUniforms = {
  uTime: { value: 0 },
  uWetness: { value: surfaceState.wetness },
  uSnowDust: { value: surfaceState.snowDust },
  uSnowMode: { value: surfaceState.snowKind === "snow" ? 1.0 : 0.0 },
  uWear: { value: surfaceState.wear },
  uSpecularAA: { value: surfaceState.specularAA ? 1.0 : 0.0 },
  uSurfaceDebug: { value: 0 }, // 0=none, 1=texel, 2=vt, 3=normal, 4=roughness, 5=fresnel
  uTexelScale: { value: 256.0 },
  uVtGridSize: { value: 16.0 },
  uVtPageTable: { value: null as THREE.DataTexture | null },
};

const DEBUG_CODE: Record<SurfaceDebugMode, number> = {
  none: 0,
  texel: 1,
  vt: 2,
  normal: 3,
  roughness: 4,
  fresnel: 5,
};

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeGraphics(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function persistAndNotify(): void {
  sharedSurfaceUniforms.uWetness.value = surfaceState.wetness;
  sharedSurfaceUniforms.uSnowDust.value = surfaceState.snowDust;
  sharedSurfaceUniforms.uSnowMode.value = surfaceState.snowKind === "snow" ? 1.0 : 0.0;
  sharedSurfaceUniforms.uWear.value = surfaceState.wear;
  sharedSurfaceUniforms.uSpecularAA.value = surfaceState.specularAA ? 1.0 : 0.0;
  sharedSurfaceUniforms.uSurfaceDebug.value = DEBUG_CODE[surfaceState.surfaceDebug];

  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        LS_GRAPHICS_KEY,
        JSON.stringify({
          style: surfaceState.style,
          lightingMood: surfaceState.lightingMood,
          toneMap: cameraState.toneMap,
          aaMode: cameraState.aaMode,
          anisotropy: surfaceState.anisotropy,
          lutPreset: cameraState.lutPreset,
        }),
      );
    }
  } catch {
    /* ignore */
  }
  syncBoundLightingMood(surfaceState.lightingMood);
  for (const fn of listeners) fn();
}

export function updateSurfaceState(patch: Partial<SurfaceSettings>): void {
  Object.assign(surfaceState, patch);
  persistAndNotify();
}

export function updateCameraState(patch: Partial<CameraPipelineSettings>): void {
  Object.assign(cameraState, patch);
  persistAndNotify();
}

export function resetGraphicsDefaults(): void {
  Object.assign(surfaceState, DEFAULT_SURFACE);
  Object.assign(cameraState, DEFAULT_CAMERA);
  persistAndNotify();
}

/** Tick shared shader clock (rain ripples, temporal phase). */
export function tickSharedSurfaceTime(dt: number): void {
  sharedSurfaceUniforms.uTime.value += dt;
}
