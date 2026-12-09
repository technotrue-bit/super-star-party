/**
 * SUPER STAR PARTY — Central Lighting Director & Mood Preset Engine.
 *
 * Single source of truth for three-point illumination (warm directional key sun,
 * cool-sky/warm-earth hemisphere fill, subtle silhouette rim backlight),
 * mood-calibrated renderer exposure, and per-stage venue profiles across
 * every screen, board, and minigame.
 *
 * Zero gameplay RNG draws, zero external assets, zero per-frame allocations.
 */
import * as THREE from "three";

export type LightingMoodId = "golden" | "toybox" | "resort" | "twilight";

export type LightingStage = "board" | "mall" | "showcase" | "minigame" | "lab";

export interface LightingMoodProfile {
  readonly id: LightingMoodId;
  readonly label: string;
  readonly shortLabel: string;
  readonly keyColor: number;
  readonly keyIntensity: number;
  readonly keyPosition: readonly [number, number, number];
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly hemiIntensity: number;
  readonly rimColor: number;
  readonly rimIntensity: number;
  readonly rimPosition: readonly [number, number, number];
  readonly exposure: number;
  readonly skyTop: number;
  readonly skyHorizon: number;
  readonly lampGlowFloor: number;
}

export const LIGHTING_MOOD_ORDER: readonly LightingMoodId[] = [
  "golden",
  "toybox",
  "resort",
  "twilight",
] as const;

export const LIGHTING_MOODS: Record<LightingMoodId, LightingMoodProfile> = {
  /** Signature warm Nintendo-style golden afternoon with velvety blue-violet shadows. */
  golden: {
    id: "golden",
    label: "Golden Afternoon",
    shortLabel: "Golden",
    keyColor: 0xffe2b0,
    keyIntensity: 1.32,
    keyPosition: [11.5, 11.2, 8.8],
    hemiSky: 0x9cc4f8,
    hemiGround: 0x5c3e58,
    hemiIntensity: 0.56,
    rimColor: 0xffd2a0,
    rimIntensity: 0.38,
    rimPosition: [-10.5, 7.2, -9.5],
    exposure: 0.94,
    skyTop: 0x5fa8f0,
    skyHorizon: 0xffe0b8,
    lampGlowFloor: 0.08,
  },
  /** Creamy Pixar-style tabletop softbox warmth with plush low-glare shadows. */
  toybox: {
    id: "toybox",
    label: "Cozy Toybox",
    shortLabel: "Toybox",
    keyColor: 0xffebd0,
    keyIntensity: 1.22,
    keyPosition: [9.5, 12.6, 9.2],
    hemiSky: 0xbed4ff,
    hemiGround: 0x6a4b5d,
    hemiIntensity: 0.60,
    rimColor: 0xffc6d6,
    rimIntensity: 0.34,
    rimPosition: [-9.5, 6.8, -8.5],
    exposure: 0.92,
    skyTop: 0x6db0f0,
    skyHorizon: 0xffe8d4,
    lampGlowFloor: 0.12,
  },
  /** Sun-drenched coastal afternoon with crisp azure shadows and zero whiteout. */
  resort: {
    id: "resort",
    label: "Crisp Resort",
    shortLabel: "Resort",
    keyColor: 0xfff1d8,
    keyIntensity: 1.36,
    keyPosition: [10.0, 14.2, 8.2],
    hemiSky: 0x8ccaff,
    hemiGround: 0x6a4f4a,
    hemiIntensity: 0.55,
    rimColor: 0xc6ebff,
    rimIntensity: 0.34,
    rimPosition: [-10.0, 8.0, -9.0],
    exposure: 0.95,
    skyTop: 0x489ef5,
    skyHorizon: 0xd4f0ff,
    lampGlowFloor: 0.0,
  },
  /** Glowing coral-amber sunset with rich indigo-violet shadows & lit carnival lanterns. */
  twilight: {
    id: "twilight",
    label: "Twilight Carnival",
    shortLabel: "Twilight",
    keyColor: 0xffa463,
    keyIntensity: 1.28,
    keyPosition: [14.2, 6.4, 8.2],
    hemiSky: 0x7b80e2,
    hemiGround: 0x382048,
    hemiIntensity: 0.62,
    rimColor: 0xff7ab8,
    rimIntensity: 0.48,
    rimPosition: [-11.0, 5.8, -9.5],
    exposure: 0.96,
    skyTop: 0x3b367d,
    skyHorizon: 0xff9a6c,
    lampGlowFloor: 0.58,
  },
};

export interface StageModifier {
  readonly keyScale: number;
  readonly hemiScale: number;
  readonly rimScale: number;
  readonly exposureDelta: number;
  readonly keyPositionOverride?: readonly [number, number, number];
  readonly rimPositionOverride?: readonly [number, number, number];
  readonly hemiGroundTint?: number;
}

const STAGE_MODIFIERS: Record<LightingStage, StageModifier> = {
  board: {
    keyScale: 1.0,
    hemiScale: 1.0,
    rimScale: 1.0,
    exposureDelta: 0.0,
  },
  mall: {
    // Cozy warm indoor skylight & boutique bounce — slightly softer sun contrast
    keyScale: 0.92,
    hemiScale: 1.08,
    rimScale: 1.08,
    exposureDelta: -0.02,
    hemiGroundTint: 0x7a5568,
  },
  showcase: {
    // Front 3/4 character showcase: faces & expressions glow clearly without chalkiness
    keyScale: 0.96,
    hemiScale: 1.02,
    rimScale: 1.16,
    exposureDelta: -0.01,
    keyPositionOverride: [6.8, 9.6, 10.4],
    rimPositionOverride: [-7.5, 6.2, -8.5],
  },
  minigame: {
    // Balanced, high-readability action lighting with crisp form & soft depth
    keyScale: 1.0,
    hemiScale: 1.02,
    rimScale: 1.05,
    exposureDelta: 0.0,
    keyPositionOverride: [9.5, 13.0, 9.5],
    rimPositionOverride: [-9.0, 7.5, -9.5],
  },
  lab: {
    keyScale: 1.05,
    hemiScale: 0.95,
    rimScale: 1.25,
    exposureDelta: 0.02,
  },
};

export interface EffectiveStageLighting {
  keyColor: number;
  keyIntensity: number;
  keyPosition: readonly [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  rimPosition: readonly [number, number, number];
  exposure: number;
  skyTop: number;
  skyHorizon: number;
  lampGlowFloor: number;
}

export function isLightingMoodId(v: unknown): v is LightingMoodId {
  return v === "golden" || v === "toybox" || v === "resort" || v === "twilight";
}

export function getLightingMoodProfile(mood: LightingMoodId): LightingMoodProfile {
  return LIGHTING_MOODS[mood] ?? LIGHTING_MOODS.golden;
}

/** Resolve final 3-point intensities, colors, positions, and exposure for a (mood, stage) pair. */
export function resolveEffectiveLighting(
  mood: LightingMoodId,
  stage: LightingStage = "board",
): EffectiveStageLighting {
  const p = getLightingMoodProfile(mood);
  const m = STAGE_MODIFIERS[stage] ?? STAGE_MODIFIERS.board;
  return {
    keyColor: p.keyColor,
    keyIntensity: +(p.keyIntensity * m.keyScale).toFixed(3),
    keyPosition: m.keyPositionOverride ?? p.keyPosition,
    hemiSky: p.hemiSky,
    hemiGround: m.hemiGroundTint ?? p.hemiGround,
    hemiIntensity: +(p.hemiIntensity * m.hemiScale).toFixed(3),
    rimColor: p.rimColor,
    rimIntensity: +(p.rimIntensity * m.rimScale).toFixed(3),
    rimPosition: m.rimPositionOverride ?? p.rimPosition,
    exposure: Math.max(0.75, Math.min(1.15, +(p.exposure + m.exposureDelta).toFixed(3))),
    skyTop: p.skyTop,
    skyHorizon: p.skyHorizon,
    lampGlowFloor: p.lampGlowFloor,
  };
}

export interface WorldLightingRig {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
}

let activeStage: LightingStage = "board";
let boundScene: THREE.Scene | null = null;
let boundRenderer: THREE.WebGLRenderer | null = null;

/**
 * Create (or retrieve) the canonical three-point lighting rig on the shared scene:
 *   - `world:hemi` (velvety cool-sky / warm-earth hemisphere fill)
 *   - `world:key`  (warm afternoon shadow-casting directional sun)
 *   - `world:rim`  (subtle non-shadow-casting silhouette rim backlight)
 */
export function ensureWorldLightingRig(
  scene: THREE.Scene,
  mood: LightingMoodId = "golden",
  stage: LightingStage = "board",
): WorldLightingRig {
  const eff = resolveEffectiveLighting(mood, stage);

  let hemi = scene.getObjectByName("world:hemi") as THREE.HemisphereLight | undefined;
  if (!(hemi instanceof THREE.HemisphereLight)) {
    hemi = new THREE.HemisphereLight(eff.hemiSky, eff.hemiGround, eff.hemiIntensity);
    hemi.name = "world:hemi";
    scene.add(hemi);
  }

  let key = scene.getObjectByName("world:key") as THREE.DirectionalLight | undefined;
  if (!(key instanceof THREE.DirectionalLight)) {
    key = new THREE.DirectionalLight(eff.keyColor, eff.keyIntensity);
    key.name = "world:key";
    key.castShadow = true;
    key.shadow.bias = -0.00045;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 2.6;
    scene.add(key);
  }

  let rim = scene.getObjectByName("world:rim") as THREE.DirectionalLight | undefined;
  if (!(rim instanceof THREE.DirectionalLight)) {
    rim = new THREE.DirectionalLight(eff.rimColor, eff.rimIntensity);
    rim.name = "world:rim";
    rim.castShadow = false;
    scene.add(rim);
  }

  return { hemi, key, rim };
}

/** Bind the main world scene & renderer so mood switches from the Pause Menu apply live. */
export function bindWorldLighting(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  boundScene = scene;
  boundRenderer = renderer;
}

/** Active lighting stage currently driving the shared scene. */
export function getActiveLightingStage(): LightingStage {
  return activeStage;
}

/** Apply a lighting stage + mood immediately to the scene's 3-point rig and renderer exposure. */
export function applyStageLighting(
  stage: LightingStage,
  mood: LightingMoodId,
  scene: THREE.Scene | null = boundScene,
  renderer: THREE.WebGLRenderer | null = boundRenderer,
): EffectiveStageLighting {
  activeStage = stage;
  const eff = resolveEffectiveLighting(mood, stage);
  if (scene) {
    const rig = ensureWorldLightingRig(scene, mood, stage);
    rig.hemi.color.setHex(eff.hemiSky);
    rig.hemi.groundColor.setHex(eff.hemiGround);
    rig.hemi.intensity = eff.hemiIntensity;

    rig.key.color.setHex(eff.keyColor);
    rig.key.intensity = eff.keyIntensity;
    rig.key.position.set(eff.keyPosition[0], eff.keyPosition[1], eff.keyPosition[2]);

    rig.rim.color.setHex(eff.rimColor);
    rig.rim.intensity = eff.rimIntensity;
    rig.rim.position.set(eff.rimPosition[0], eff.rimPosition[1], eff.rimPosition[2]);
  }
  if (renderer) {
    renderer.toneMappingExposure = eff.exposure;
  }
  return eff;
}

/** Re-apply the current active stage whenever the player changes Lighting Mood in the Pause Menu. */
export function syncBoundLightingMood(mood: LightingMoodId): void {
  if (!boundScene && !boundRenderer) return;
  applyStageLighting(activeStage, mood, boundScene, boundRenderer);
}
