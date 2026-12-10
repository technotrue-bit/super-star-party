/**
 * SUPER STAR PARTY — the flags registry.
 *
 * Every polish kit has a kill switch here, and the older one-off URL flags
 * (?fx, ?lively, ?intro) resolve here too, so an A/B capture can turn any of
 * them off with the same seed.
 *
 * A bool flag resolves: URL `?<name>=0|1` for this load, then localStorage
 * `ssp.flag.<name>` ("0" or "1"), then on. An unknown value counts as absent;
 * storage that throws (private mode) counts as no storage.
 *   fx     off|low|high: URL `?fx=`, then the pause menu's `ssp.effectsQuality`.
 *   intro  URL only: "1" forces the flyover, "0" skips it, null leaves it automatic.
 *   draw   URL only: "0" runs the game without drawing frames, for probes that
 *          read state only (the sim, camera and scene matrices still update).
 */
import { setKitGates } from "@ssp/shared/kit/gates";
import { EFFECTS_QUALITY_STORAGE_KEY, isEffectsQuality } from "./effectsQuality";

export type BoolFlag =
  | "lively"
  | "feel"
  | "shake"
  | "hitstop"
  | "haptics"
  | "gamepad"
  | "aimAssist"
  | "reverb"
  | "voiceLimit"
  | "audioMix";
export type FlagName = BoolFlag | "fx" | "intro" | "draw";

export const BOOL_FLAGS: readonly BoolFlag[] = [
  "lively",
  "feel",
  "shake",
  "hitstop",
  "haptics",
  "gamepad",
  "aimAssist",
  "reverb",
  "voiceLimit",
  "audioMix",
];

export interface FlagEnv {
  search: string;
  storage: Pick<Storage, "getItem"> | null;
}

/** The page's own URL and localStorage (empty outside a browser). */
export function pageEnv(): FlagEnv {
  if (typeof window === "undefined") return { search: "", storage: null };
  let storage: FlagEnv["storage"] = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  return { search: window.location.search, storage };
}

function urlValue(name: string, env: FlagEnv): string | null {
  try {
    return new URLSearchParams(env.search).get(name);
  } catch {
    return null;
  }
}

function stored(key: string, env: FlagEnv): string | null {
  try {
    return env.storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

const isBit = (v: string | null): v is "0" | "1" => v === "0" || v === "1";

/** The raw value that decides a flag, or null when nothing sets it. */
export function flagRaw(name: FlagName, env: FlagEnv = pageEnv()): string | null {
  if (name === "fx") {
    const u = urlValue("fx", env);
    if (isEffectsQuality(u)) return u;
    const s = stored(EFFECTS_QUALITY_STORAGE_KEY, env);
    return isEffectsQuality(s) ? s : null;
  }
  if (name === "intro" || name === "draw") {
    const u = urlValue(name, env);
    return isBit(u) ? u : null;
  }
  const u = urlValue(name, env);
  if (isBit(u)) return u;
  const s = stored(`ssp.flag.${name}`, env);
  return isBit(s) ? s : null;
}

/** A kill switch: on unless the URL or storage says "0". */
export function flagOn(name: BoolFlag, env: FlagEnv = pageEnv()): boolean {
  return flagRaw(name, env) !== "0";
}

/** Draw frames unless the URL says `?draw=0` (never read from storage). */
export function drawOn(env: FlagEnv = pageEnv()): boolean {
  return flagRaw("draw", env) !== "0";
}

export function allFlags(env: FlagEnv = pageEnv()): Record<FlagName, string | boolean | null> {
  const out = {} as Record<FlagName, string | boolean | null>;
  for (const f of BOOL_FLAGS) out[f] = flagOn(f, env);
  out.fx = flagRaw("fx", env);
  out.intro = flagRaw("intro", env);
  out.draw = flagRaw("draw", env);
  return out;
}

/**
 * Push the flags (plus reduced motion and the effects level, which the caller
 * reads) into the kit gates. Call at boot; the board refreshes `autoplay`
 * every frame and the pause menu refreshes `particles`.
 */
export function applyKitGates(ctx: { reducedMotion: boolean; effects: string }, env: FlagEnv = pageEnv()): void {
  setKitGates({
    feel: flagOn("feel", env),
    shake: flagOn("shake", env) && !ctx.reducedMotion ? 1 : 0,
    hitstop: flagOn("hitstop", env),
    haptics: flagOn("haptics", env),
    impactFrames: !ctx.reducedMotion,
    reducedMotion: ctx.reducedMotion,
    particles: ctx.effects === "off" ? "min" : "full",
    gamepad: flagOn("gamepad", env),
    aimAssist: flagOn("aimAssist", env),
  });
}
