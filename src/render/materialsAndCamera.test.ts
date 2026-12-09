/**
 * SUPER STAR PARTY — Unit tests for Materials & Surfaces (25) and Cinematic Camera (27).
 *
 * Verifies physical exposure math (EV100 / aperture / shutter / ISO), AgX & ACES
 * tone mapping monotonicity and bounds, Bradford white balance luminance conservation,
 * Kulla-Conty multi-scatter energy boost, Halton(2,3) jitter bounds, asymmetric eye
 * adaptation, blue-noise distribution, procedural 3D LUTs, Texel Density classification,
 * Virtual Texture LRU cache eviction, procedural PBR texture set synthesis, and
 * strict zero-draw isolation from gameplay `src/core/rng.ts`.
 */
import { describe, expect, it } from "vitest";
import { rng } from "../core/rng";
import {
  HALTON_16,
  LUT_PRESETS,
  acesToneMapChannel,
  agxToneMapRGB,
  apertureToBokehScale,
  classifyTexelDensity,
  computeEV100,
  computePhysicalExposure,
  createBlueNoiseData,
  createLutTexture,
  evaluateLutSample,
  halton,
  isoToNoiseScale,
  multiScatterEnergyFactor,
  shutterToMotionBlurScale,
  stepEyeAdaptation,
  whiteBalanceGains,
} from "./cameraMath";
import {
  cameraState,
  resetGraphicsDefaults,
  surfaceState,
  updateCameraState,
  updateSurfaceState,
} from "./graphicsState";
import { PBR_PRESETS, generatePbrTextureSet } from "./pbrTextures";
import { VirtualTextureSystem } from "./virtualTexture";

describe("Physical Camera, Color & Optics Math", () => {
  it("computes EV100 and calibrated linear exposure monotonically", () => {
    const base = { aperture: 2.8, shutterDenominator: 125, iso: 200, evBias: 0 };
    const bright = { ...base, aperture: 1.4 }; // wider aperture -> lower EV100 -> brighter
    const dark = { ...base, aperture: 8.0 }; // narrower aperture -> higher EV100 -> darker

    expect(computeEV100(bright)).toBeLessThan(computeEV100(base));
    expect(computeEV100(dark)).toBeGreaterThan(computeEV100(base));
    expect(computePhysicalExposure(bright)).toBeGreaterThan(computePhysicalExposure(base));
    expect(computePhysicalExposure(dark)).toBeLessThan(computePhysicalExposure(base));

    // +1 EV bias doubles linear exposure
    const boosted = computePhysicalExposure({ ...base, evBias: 1.0 });
    expect(boosted / computePhysicalExposure(base)).toBeCloseTo(2.0, 2);

    // Physical optics couplings
    expect(apertureToBokehScale(1.4)).toBeGreaterThan(apertureToBokehScale(8.0));
    expect(shutterToMotionBlurScale(30)).toBeGreaterThan(shutterToMotionBlurScale(1000));
    expect(isoToNoiseScale(3200)).toBeGreaterThan(isoToNoiseScale(100));
  });

  it("produces monotonic bounded ACES and AgX filmic tone curves", () => {
    const samples = [0, 0.1, 0.5, 1.0, 2.5, 6.0, 14.0];
    let prevAces = -1;
    let prevAgx = -1;
    for (const x of samples) {
      const a = acesToneMapChannel(x);
      expect(a).toBeGreaterThanOrEqual(prevAces);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      prevAces = a;

      const [r, g, b] = agxToneMapRGB(x, x, x);
      expect(r).toBeGreaterThanOrEqual(prevAgx - 1e-4);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      expect(Math.abs(r - g)).toBeLessThan(0.05);
      expect(Math.abs(g - b)).toBeLessThan(0.05);
      prevAgx = r;
    }
  });

  it("conserves perceptual luminance under Bradford white balance", () => {
    const [r0, g0, b0] = whiteBalanceGains(6500, 0);
    expect(r0).toBeCloseTo(1, 3);
    expect(g0).toBeCloseTo(1, 3);
    expect(b0).toBeCloseTo(1, 3);

    for (const k of [3000, 4500, 6500, 8500]) {
      const [r, g, b] = whiteBalanceGains(k, 0);
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      expect(luma).toBeCloseTo(1.0, 3);
    }
    const [rw, , bw] = whiteBalanceGains(3200, 0);
    const [rc, , bc] = whiteBalanceGains(9000, 0);
    expect(rw).toBeGreaterThan(bw);
    expect(bc).toBeGreaterThan(rc);
  });

  it("computes Kulla-Conty multi-scatter energy boost >= 1.0 increasing with roughness", () => {
    const smooth = multiScatterEnergyFactor(0.5, 0.08);
    const mid = multiScatterEnergyFactor(0.5, 0.5);
    const rough = multiScatterEnergyFactor(0.5, 0.95);
    expect(smooth).toBeGreaterThanOrEqual(1.0);
    expect(mid).toBeGreaterThan(smooth);
    expect(rough).toBeGreaterThan(mid);
  });

  it("generates centered Halton(2,3) jitter, asymmetric eye adaptation, blue noise, and 3D LUTs", () => {
    expect(HALTON_16).toHaveLength(16);
    for (const [jx, jy] of HALTON_16) {
      expect(jx).toBeGreaterThanOrEqual(-0.5);
      expect(jx).toBeLessThanOrEqual(0.5);
      expect(jy).toBeGreaterThanOrEqual(-0.5);
      expect(jy).toBeLessThanOrEqual(0.5);
    }
    expect(halton(1, 2)).toBeCloseTo(0.5, 5);

    const up = stepEyeAdaptation(0.4, 1.4, 0.25);
    const down = stepEyeAdaptation(1.4, 0.4, 0.25);
    expect(Math.abs(up - 0.4)).toBeGreaterThan(Math.abs(1.4 - down));

    const bn = createBlueNoiseData(32);
    expect(bn.length).toBe(32 * 32 * 4);
    let mean = 0;
    for (let i = 0; i < bn.length; i += 4) mean += bn[i] / 255;
    mean /= 32 * 32;
    expect(mean).toBeGreaterThan(0.4);
    expect(mean).toBeLessThan(0.6);

    for (const preset of LUT_PRESETS) {
      const [r, g, b] = evaluateLutSample(preset.id, 0.5, 0.4, 0.7);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
      const tex = createLutTexture(preset.id, 8);
      expect(tex.image.width).toBe(64);
      expect(tex.image.height).toBe(8);
      tex.dispose();
    }

    expect(classifyTexelDensity(0.4)).toBe("under");
    expect(classifyTexelDensity(1.0)).toBe("optimal");
    expect(classifyTexelDensity(2.2)).toBe("over");
  });
});

describe("Virtual Texture LRU Cache & Procedural PBR Synthesis", () => {
  it("tracks hits, misses, and LRU evictions cleanly without exceeding physical slots", () => {
    const vt = new VirtualTextureSystem(8, 2); // 64 virtual pages, 4 physical slots
    // Fill 4 slots and exceed capacity to verify LRU eviction
    for (let i = 0; i < 6; i++) {
      vt.requestPage(i, 0, 0);
    }
    const stats = vt.getStats();
    expect(stats.residentCount).toBeLessThanOrEqual(4);
    expect(stats.evictions).toBeGreaterThan(0);

    // Requesting an already resident page registers a cache hit
    const prevHits = stats.cacheHits;
    const hit = vt.requestPage(5, 0, 0);
    expect(hit).toBe(true);
    expect(vt.getStats().cacheHits).toBe(prevHits + 1);
    vt.dispose();
  });

  it("synthesizes all 6 PBR preset packs and never draws from gameplay rng.ts", () => {
    rng.reset(4242);
    const baselineFirst = rng.next();
    rng.reset(4242);

    // Exercise graphics state, virtual texturing, LUT baking, and all 6 PBR presets
    updateSurfaceState({ wetness: 0.45, snowDust: 0.25, wear: 0.35 });
    updateCameraState({ toneMap: "agx", aaMode: "taau", taauScale: 0.75 });
    expect(surfaceState.wetness).toBeCloseTo(0.45, 3);
    expect(cameraState.toneMap).toBe("agx");

    expect(PBR_PRESETS.length).toBe(6);
    for (const preset of PBR_PRESETS) {
      const pack = generatePbrTextureSet(preset.id, 32);
      expect(pack.albedo.image.width).toBe(32);
      expect(pack.normal.image.width).toBe(32);
      expect(pack.roughness.image.width).toBe(32);
      expect(pack.metalness.image.width).toBe(32);
      expect(pack.ao.image.width).toBe(32);
      expect(pack.height.image.width).toBe(32);
      expect(pack.thickness.image.width).toBe(32);
      pack.albedo.dispose();
      pack.normal.dispose();
      pack.roughness.dispose();
      pack.metalness.dispose();
      pack.ao.dispose();
      pack.height.dispose();
      pack.thickness.dispose();
    }

    resetGraphicsDefaults();

    // Gameplay RNG stream must be 100% untouched!
    expect(rng.next()).toBe(baselineFirst);
  });

  it("calibrates all 4 Lighting Director moods with 3-point rig, bounded exposure, and zero daylight board fog", async () => {
    const THREE = await import("three");
    const {
      LIGHTING_MOOD_ORDER,
      applyStageLighting,
      resolveEffectiveLighting,
    } = await import("./lightingDirector");
    const { FOG_OFF_FAR, timeOfDay } = await import("../board/lively/timeOfDay");

    rng.reset(9001);
    const first = rng.next();
    rng.reset(9001);

    const scene = new THREE.Scene();
    for (const mood of LIGHTING_MOOD_ORDER) {
      for (const stage of ["board", "mall", "showcase", "minigame"] as const) {
        const eff = applyStageLighting(stage, mood, scene, null);
        expect(eff.exposure).toBeGreaterThanOrEqual(0.75);
        expect(eff.exposure).toBeLessThanOrEqual(1.15);
        // Never allow raw stacked white washout (> 2.2 combined direct + hemi)
        expect(eff.keyIntensity + eff.hemiIntensity).toBeLessThan(2.2);
        expect(eff.rimIntensity).toBeGreaterThan(0.2);
      }
      // Daylight turn 1 on every mood has zero near-camera fog
      const day = timeOfDay(1, 10, mood, "board");
      expect(day.fogFar).toBeGreaterThan(FOG_OFF_FAR);
    }

    expect(scene.getObjectByName("world:hemi")).toBeInstanceOf(THREE.HemisphereLight);
    expect(scene.getObjectByName("world:key")).toBeInstanceOf(THREE.DirectionalLight);
    expect(scene.getObjectByName("world:rim")).toBeInstanceOf(THREE.DirectionalLight);

    const mallEff = resolveEffectiveLighting("golden", "mall");
    const boardEff = resolveEffectiveLighting("golden", "board");
    expect(mallEff.keyIntensity).toBeLessThan(boardEff.keyIntensity);

    expect(rng.next()).toBe(first);
  });
});
