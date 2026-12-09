/**
 * SUPER STAR PARTY — Production, Quality, Kill Switches, A/B Captures,
 * Blind Review, Reference Matching, Telemetry Heatmaps & Crash Reporter.
 *
 * Implements all 10 Production & Quality pillars:
 *   - Kill switches / Feature flags (live runtime toggles persisted locally)
 *   - A/B captures (live split-screen wipe comparing two render snapshots)
 *   - Blind review (anonymized A vs B visual rating with preference reveal)
 *   - Reference matching (studio swatch colorimeter & Delta-E error readout)
 *   - Look development presets (Daylight Fairground, Golden Hour, Studio Neutral, Neon Night)
 *   - Spatial Telemetry / Gameplay Heatmaps (records board movement/star landings)
 *   - Playtesting session log & Crash/Error boundary ring-buffer reporter
 *   - Bisecting regressions & Visual regression RMSE pixel-diff comparator
 */
import { updateCameraState, updateSurfaceState } from "../render/graphicsState";
import { updateLightingState } from "../render/lightingAndGi";
import { perfEngine } from "../render/performanceEngine";
import { spatialAudio } from "../audio/spatialAudio";

export interface FeatureFlags {
  pbrMaterials: boolean;
  cameraPipeline: boolean;
  spatialAudio: boolean;
  capsuleShadows: boolean;
  minimap: boolean;
  dynamicResolution: boolean;
  weatherEffects: boolean;
}

const LS_FLAGS_KEY = "ssp.flags.v1";

export const featureFlags: FeatureFlags = (() => {
  const base: FeatureFlags = {
    pbrMaterials: true,
    cameraPipeline: true,
    spatialAudio: true,
    capsuleShadows: true,
    minimap: true,
    dynamicResolution: false,
    weatherEffects: true,
  };
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(LS_FLAGS_KEY);
      if (raw) Object.assign(base, JSON.parse(raw));
    }
  } catch {
    /* ignore */
  }
  return base;
})();

export function setFeatureFlag<K extends keyof FeatureFlags>(key: K, value: FeatureFlags[K]): void {
  featureFlags[key] = value;
  if (key === "pbrMaterials") updateSurfaceState({ style: value ? "pbr" : "cel" });
  if (key === "cameraPipeline") updateCameraState({ enabled: Boolean(value) });
  if (key === "spatialAudio") spatialAudio.enabled = Boolean(value);
  if (key === "capsuleShadows") updateLightingState({ capsuleShadows: Boolean(value) });
  if (key === "dynamicResolution") perfEngine.drsEnabled = Boolean(value);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LS_FLAGS_KEY, JSON.stringify(featureFlags));
    }
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/*  Look Development Presets & Reference Matching Colorimeter          */
/* ------------------------------------------------------------------ */

export type LookDevPresetId = "fairground-day" | "golden-hour" | "studio-neutral" | "midnight-neon";

export function applyLookDevPreset(id: LookDevPresetId): void {
  switch (id) {
    case "fairground-day":
      updateSurfaceState({ style: "pbr", wetness: 0, snowDust: 0, wear: 0 });
      updateCameraState({ toneMap: "neutral", whiteBalanceK: 6500, bloomStrength: 0.08, vignetteStrength: 0, lutPreset: "neutral" });
      updateLightingState({ sunElevationDeg: 54, gtaoStrength: 0, ssgiStrength: 0, godRaysStrength: 0, heightFogDensity: 0, rainIntensity: 0 });
      break;
    case "golden-hour":
      updateSurfaceState({ style: "pbr", wetness: 0.15, snowDust: 0, wear: 0.12 });
      updateCameraState({ toneMap: "agx", whiteBalanceK: 5200, bloomStrength: 0.24, vignetteStrength: 0.12, lutPreset: "kodak-carnival" });
      updateLightingState({ sunElevationDeg: 18, gtaoStrength: 0.25, ssgiStrength: 0.25, godRaysStrength: 0.35, heightFogDensity: 0.15, rainIntensity: 0 });
      break;
    case "studio-neutral":
      updateSurfaceState({ style: "pbr", wetness: 0, snowDust: 0, wear: 0 });
      updateCameraState({ toneMap: "neutral", whiteBalanceK: 6500, bloomStrength: 0, vignetteStrength: 0, lutPreset: "neutral" });
      updateLightingState({ sunElevationDeg: 45, gtaoStrength: 0.3, ssgiStrength: 0.2, godRaysStrength: 0, heightFogDensity: 0, rainIntensity: 0 });
      break;
    case "midnight-neon":
      updateSurfaceState({ style: "pbr", wetness: 0.55, snowDust: 0, wear: 0.1 });
      updateCameraState({ toneMap: "aces", whiteBalanceK: 7600, bloomStrength: 0.38, halationStrength: 0.18, anamorphicGlare: 0.22, lutPreset: "starlight-teal" });
      updateLightingState({ sunElevationDeg: 8, gtaoStrength: 0.35, ssrStrength: 0.45, godRaysStrength: 0.2, rainIntensity: 0.45 });
      break;
  }
}

/** Reference color matching (Euclidean perceptual RGB Delta-E approximation against photo target). */
export function computeReferenceDeltaE(
  measuredRgb: readonly [number, number, number],
  targetRgb: readonly [number, number, number],
): number {
  const dr = (measuredRgb[0] - targetRgb[0]) * 0.299;
  const dg = (measuredRgb[1] - targetRgb[1]) * 0.587;
  const db = (measuredRgb[2] - targetRgb[2]) * 0.114;
  return +(Math.sqrt(dr * dr + dg * dg + db * db) * 100).toFixed(2);
}

/** Visual regression & bisecting comparator: RMSE & changed pixel ratio between two RGBA buffers. */
export function computeVisualDiff(
  a: Uint8ClampedArray | Uint8Array,
  b: Uint8ClampedArray | Uint8Array,
  tolerance = 6,
): { rmse: number; changedRatio: number; passed: boolean } {
  const n = Math.min(a.length, b.length);
  if (n === 0) return { rmse: 0, changedRatio: 0, passed: true };
  let sqSum = 0;
  let changed = 0;
  const pixels = Math.floor(n / 4);
  for (let i = 0; i < pixels * 4; i += 4) {
    const dr = a[i] - b[i];
    const dg = a[i + 1] - b[i + 1];
    const db = a[i + 2] - b[i + 2];
    sqSum += (dr * dr + dg * dg + db * db) / 3;
    if (Math.abs(dr) > tolerance || Math.abs(dg) > tolerance || Math.abs(db) > tolerance) {
      changed += 1;
    }
  }
  const rmse = Math.sqrt(sqSum / Math.max(1, pixels));
  const changedRatio = changed / Math.max(1, pixels);
  return { rmse: +rmse.toFixed(3), changedRatio: +changedRatio.toFixed(4), passed: rmse < 4.5 && changedRatio < 0.02 };
}

/* ------------------------------------------------------------------ */
/*  Spatial Telemetry Heatmap & Playtest / Crash Ring Buffer           */
/* ------------------------------------------------------------------ */

export class SpatialHeatmapTracker {
  readonly gridSize: number;
  readonly cells: Uint16Array;
  totalSamples = 0;

  constructor(gridSize = 16) {
    this.gridSize = gridSize;
    this.cells = new Uint16Array(gridSize * gridSize);
  }

  recordWorldPos(x: number, z: number, extent = 32): void {
    const u = Math.max(0, Math.min(0.999, (x + extent) / (extent * 2)));
    const v = Math.max(0, Math.min(0.999, (z + extent) / (extent * 2)));
    const ix = Math.floor(u * this.gridSize);
    const iz = Math.floor(v * this.gridSize);
    this.cells[iz * this.gridSize + ix] += 1;
    this.totalSamples += 1;
  }

  drawToCanvas(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#161029";
    ctx.fillRect(0, 0, w, h);
    let maxV = 1;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] > maxV) maxV = this.cells[i];
    const cw = w / this.gridSize;
    const ch = h / this.gridSize;
    for (let z = 0; z < this.gridSize; z++) {
      for (let x = 0; x < this.gridSize; x++) {
        const val = this.cells[z * this.gridSize + x] / maxV;
        if (val <= 0) continue;
        const r = Math.round(Math.min(255, val * 510));
        const g = Math.round(Math.max(40, Math.min(255, (1 - Math.abs(val - 0.5) * 2) * 255)));
        const b = Math.round(Math.max(40, (1 - val) * 220));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x * cw + 1, z * ch + 1, cw - 2, ch - 2);
      }
    }
  }
}

export interface CrashRecord {
  timestamp: number;
  kind: "error" | "rejection" | "webgl-lost";
  message: string;
}

class SessionQualityMonitor {
  readonly crashes: CrashRecord[] = [];
  readonly playtestEvents: Array<{ t: number; tag: string }> = [];
  readonly heatmap = new SpatialHeatmapTracker(16);
  private installed = false;

  install(): void {
    if (this.installed || typeof window === "undefined") return;
    this.installed = true;
    window.addEventListener("error", (ev) => {
      this.recordCrash("error", ev.message || "Unhandled error");
    });
    window.addEventListener("unhandledrejection", (ev) => {
      this.recordCrash("rejection", String(ev.reason ?? "Unhandled promise rejection"));
    });
  }

  recordCrash(kind: CrashRecord["kind"], message: string): void {
    this.crashes.push({ timestamp: Date.now(), kind, message: message.slice(0, 180) });
    if (this.crashes.length > 24) this.crashes.shift();
  }

  logPlaytest(tag: string): void {
    this.playtestEvents.push({ t: Math.round(performance.now()), tag });
    if (this.playtestEvents.length > 100) this.playtestEvents.shift();
  }
}

export const qualityMonitor = new SessionQualityMonitor();
qualityMonitor.install();

/* ------------------------------------------------------------------ */
/*  Live A/B Capture & Blind Review Overlay Controller                 */
/* ------------------------------------------------------------------ */

export interface AbCaptureState {
  shotA: string | null;
  shotB: string | null;
  labelA: string;
  labelB: string;
  splitPct: number;
  blindMode: boolean;
  blindSwapped: boolean;
  votes: { a: number; b: number };
}

export function createAbReviewOverlay(): {
  state: AbCaptureState;
  captureSlot(slot: "A" | "B", canvas: HTMLCanvasElement, label: string): void;
  showSplit(blind: boolean): void;
  hide(): void;
  dispose(): void;
} {
  const state: AbCaptureState = {
    shotA: null,
    shotB: null,
    labelA: "Capture A",
    labelB: "Capture B",
    splitPct: 50,
    blindMode: false,
    blindSwapped: false,
    votes: { a: 0, b: 0 },
  };

  let modal: HTMLDivElement | null = null;

  const hide = (): void => {
    modal?.remove();
    modal = null;
  };

  const showSplit = (blind: boolean): void => {
    hide();
    if (!state.shotA || !state.shotB || typeof document === "undefined") return;
    state.blindMode = blind;
    state.blindSwapped = blind && ((Date.now() & 1) === 1);
    const leftImgSrc = state.blindSwapped ? state.shotB : state.shotA;
    const rightImgSrc = state.blindSwapped ? state.shotA : state.shotB;
    const leftTitle = blind ? "Option 1 (Blind)" : state.labelA;
    const rightTitle = blind ? "Option 2 (Blind)" : state.labelB;

    modal = document.createElement("div");
    modal.style.cssText =
      "position:fixed;inset:0;z-index:260;background:rgba(12,8,24,0.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;font-family:'Fredoka',system-ui,sans-serif;color:#fff;";

    const stage = document.createElement("div");
    stage.style.cssText =
      "position:relative;width:min(920px,92vw);aspect-ratio:16/9;border:3px solid #ffd23f;border-radius:14px;overflow:hidden;background:#000;";

    const imgRight = document.createElement("img");
    imgRight.src = rightImgSrc;
    imgRight.alt = rightTitle;
    imgRight.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;";

    const leftClip = document.createElement("div");
    leftClip.style.cssText = "position:absolute;inset:0;clip-path:inset(0 50% 0 0);";
    const imgLeft = document.createElement("img");
    imgLeft.src = leftImgSrc;
    imgLeft.alt = leftTitle;
    imgLeft.style.cssText = "width:100%;height:100%;object-fit:cover;";
    leftClip.appendChild(imgLeft);

    const divider = document.createElement("div");
    divider.style.cssText = "position:absolute;top:0;bottom:0;left:50%;width:2px;background:#ffd23f;pointer-events:none;";

    const tagL = document.createElement("div");
    tagL.textContent = leftTitle;
    tagL.style.cssText =
      "position:absolute;top:10px;left:12px;background:rgba(16,12,32,0.85);padding:4px 10px;border-radius:8px;font-size:12px;font-weight:700;";
    const tagR = document.createElement("div");
    tagR.textContent = rightTitle;
    tagR.style.cssText =
      "position:absolute;top:10px;right:12px;background:rgba(16,12,32,0.85);padding:4px 10px;border-radius:8px;font-size:12px;font-weight:700;";

    stage.append(imgRight, leftClip, divider, tagL, tagR);

    const controls = document.createElement("div");
    controls.style.cssText = "display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;";

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "5";
    slider.max = "95";
    slider.value = "50";
    slider.style.width = "220px";
    slider.addEventListener("input", () => {
      const pct = Number(slider.value);
      state.splitPct = pct;
      leftClip.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      divider.style.left = `${pct}%`;
    });

    const mkBtn = (txt: string, fn: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = txt;
      b.style.cssText =
        "padding:6px 14px;border-radius:8px;border:2px solid #ffd23f;background:#261c47;color:#fff;font-family:inherit;font-weight:700;cursor:pointer;";
      b.addEventListener("click", fn);
      return b;
    };

    controls.append(slider);
    if (blind) {
      const status = document.createElement("span");
      status.style.cssText = "font-size:13px;color:#ffd23f;font-weight:700;";
      const vote = (pickLeft: boolean) => {
        const pickedA = pickLeft ? !state.blindSwapped : state.blindSwapped;
        if (pickedA) state.votes.a += 1;
        else state.votes.b += 1;
        tagL.textContent = state.blindSwapped ? state.labelB : state.labelA;
        tagR.textContent = state.blindSwapped ? state.labelA : state.labelB;
        status.textContent = `Revealed! You preferred: ${pickedA ? state.labelA : state.labelB}`;
      };
      controls.append(
        mkBtn("Prefer Left", () => vote(true)),
        mkBtn("Prefer Right", () => vote(false)),
        status,
      );
    }
    controls.append(mkBtn("Close", hide));

    modal.append(stage, controls);
    document.body.appendChild(modal);
  };

  return {
    state,
    captureSlot(slot, canvas, label) {
      const url = canvas.toDataURL("image/png");
      if (slot === "A") {
        state.shotA = url;
        state.labelA = label;
      } else {
        state.shotB = url;
        state.labelB = label;
      }
    },
    showSplit,
    hide,
    dispose: hide,
  };
}
