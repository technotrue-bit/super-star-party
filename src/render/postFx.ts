/**
 * SUPER STAR PARTY — post look.
 *
 * postprocessing stays out of the boot bundle. Off draws with the renderer
 * and never imports the library. Low and High dynamic-import ./postFxLazy,
 * which builds one RenderPass and one EffectPass.
 *
 * The renderer's pixel ratio is left alone. Resize uses the size main.ts
 * already applied, and the composer reads the drawing-buffer size from that.
 */
import { Vector2, type Object3D, type PerspectiveCamera, type Scene, type WebGLRenderer } from "three";
import {
  EFFECTS_QUALITY_STORAGE_KEY,
  defaultEffectsQuality,
  isEffectsQuality,
  type EffectsQuality,
} from "../config/settings";
import type { ActiveEffectsQuality, PostFxSession } from "./postFxLazy";
import { flagRaw } from "../config/flags";
import { setKitGates } from "@ssp/shared/kit/gates";
import {
  getCameraPipeline,
  installCameraPipeline,
  shouldCameraPipelineRun,
  type CinematicCameraPipeline,
} from "./cameraPipeline";
import { cameraState, surfaceState } from "./graphicsState";
import { getActiveLightingStage, resolveEffectiveLighting } from "./lightingDirector";
import { ACESFilmicToneMapping, NeutralToneMapping, NoToneMapping } from "three";
import { warmShaders } from "./warmShaders";

type LazyModule = typeof import("./postFxLazy");

let renderer: WebGLRenderer | null = null;
let scene: Scene | null = null;
let camera: PerspectiveCamera | null = null;
let quality: EffectsQuality = "off";
let width = 1;
let height = 1;
let session: PostFxSession | null = null;
let cameraPipeline: CinematicCameraPipeline | null = null;
let loading: Promise<LazyModule> | null = null;
let generation = 0;
/** Settles once the effects asked for last are in place, or have failed to load. */
let settled: Promise<void> = Promise.resolve();
let warnedLoadFailure = false;
const sizeScratch = new Vector2();

function warnLoadFailure(err: unknown): void {
  if (warnedLoadFailure) return;
  warnedLoadFailure = true;
  console.warn("[SSP] postprocessing failed to load; drawing the scene directly.", err);
}

function loadLazy(): Promise<LazyModule> {
  if (!loading) {
    loading = import("./postFxLazy").catch((err: unknown) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

function releaseSession(): void {
  if (session) {
    session.dispose();
    session = null;
  }
  if (renderer) renderer.autoClear = true;
}

function isActive(value: EffectsQuality): value is ActiveEffectsQuality {
  return value === "low" || value === "high";
}

/** URL `?fx=` wins for this load and is not written to storage. */
export function resolveEffectsQuality(): EffectsQuality {
  const raw = flagRaw("fx");
  return isEffectsQuality(raw) ? raw : defaultEffectsQuality();
}

export function getEffectsQuality(): EffectsQuality {
  return quality;
}

/** Settles once the effects asked for last are in place (or can't be had), so the first picture isn't drawn two ways. */
export function postFxSettled(): Promise<void> {
  return settled;
}

/**
 * Builds the shaders `o` needs to be drawn in the scene, without holding the page up; settles when they're there.
 * A shader also depends on what it draws to, which is the effects' own picture when they're on.
 */
export function warmForPostFx(o: Object3D): Promise<void> {
  if (!renderer || !scene || !camera) return Promise.resolve();
  const was = renderer.getRenderTarget();
  if (session && isActive(quality)) renderer.setRenderTarget(session.target());
  try {
    return warmShaders(renderer, o, camera, scene);
  } finally {
    renderer.setRenderTarget(was);
  }
}

/** Composer pass count, or null while effects are off or still loading. */
export function effectsPassCount(): number | null {
  if (!isActive(quality) || !session) return null;
  return session.passCount();
}

export function setEffectsQuality(next: string, persist = false): EffectsQuality {
  if (!isEffectsQuality(next)) return quality;
  quality = next;
  setKitGates({ particles: next === "off" ? "min" : "full" });
  if (persist) {
    try {
      localStorage.setItem(EFFECTS_QUALITY_STORAGE_KEY, next);
    } catch {
      /* private mode — the live choice still applies */
    }
  }
  const token = ++generation;
  if (!isActive(next)) {
    releaseSession();
    return quality;
  }
  const active = next;
  settled = loadLazy()
    .then((mod) => {
      if (token !== generation || quality !== active || !renderer || !scene || !camera) return;
      if (!session) {
        session = mod.createPostFx(renderer, scene, camera, active);
        session.setSize(width, height);
      } else {
        session.setQuality(active);
      }
    })
    .catch((err: unknown) => {
      warnLoadFailure(err);
    });
  return quality;
}

export function installPostFx(
  nextRenderer: WebGLRenderer,
  nextScene: Scene,
  nextCamera: PerspectiveCamera,
): void {
  renderer = nextRenderer;
  scene = nextScene;
  camera = nextCamera;
  nextRenderer.getSize(sizeScratch);
  width = Math.max(1, sizeScratch.x);
  height = Math.max(1, sizeScratch.y);
  // Keep CinematicCameraPipeline 100% lazy: zero HalfFloat VRAM allocated until an optical/Lab/Photo effect turns on.
  cameraPipeline = null;
  setEffectsQuality(resolveEffectsQuality(), false);
}

export function resizePostFx(nextWidth: number, nextHeight: number): void {
  width = Math.max(1, nextWidth);
  height = Math.max(1, nextHeight);
  session?.setSize(width, height);
  cameraPipeline?.setSize(width, height);
}

/** Reset temporal TAA/TAAU history across camera cuts and screen transitions. */
export function resetCameraHistory(): void {
  getCameraPipeline()?.resetHistory();
}

export function renderPostFx(dt = 1 / 60): void {
  if (!renderer || !scene || !camera) return;
  if (shouldCameraPipelineRun()) {
    if (!cameraPipeline) {
      cameraPipeline = installCameraPipeline(renderer, width, height);
    }
    cameraPipeline.render(scene, camera, dt);
    return;
  }
  if (session && isActive(quality)) {
    session.render();
    return;
  }
  // Native hardware-MSAA direct fast path with silky calibrated tone mapping
  const targetTone =
    cameraState.toneMap === "neutral"
      ? NeutralToneMapping
      : cameraState.toneMap === "aces" || cameraState.toneMap === "agx"
      ? ACESFilmicToneMapping
      : NoToneMapping;
  if (renderer.toneMapping !== targetTone) {
    renderer.toneMapping = targetTone;
  }
  const desiredExposure = resolveEffectiveLighting(surfaceState.lightingMood, getActiveLightingStage()).exposure;
  if (Math.abs(renderer.toneMappingExposure - desiredExposure) > 0.002) {
    renderer.toneMappingExposure = desiredExposure;
  }
  renderer.render(scene, camera);
}
