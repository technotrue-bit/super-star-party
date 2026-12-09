/**
 * SUPER STAR PARTY — a room per board. One shared convolver sits after the
 * sfx and crowd buses: the fair is a short open-air bloom, the ship a ringing
 * steel hull, the mall atrium a long glassy tail. UI sounds stay dry.
 * The impulse is generated (decaying stereo noise) from a private stream.
 */
import { SFX } from "./sfx/sounds";

export type ReverbTheme = "fair" | "ship" | "atrium" | "dry";

export const REVERB: Record<ReverbTheme, { seconds: number; decay: number; wet: number }> = {
  fair: { seconds: 0.9, decay: 3.2, wet: 0.1 },
  ship: { seconds: 1.6, decay: 2.6, wet: 0.14 },
  atrium: { seconds: 2.4, decay: 2.0, wet: 0.18 },
  dry: { seconds: 0, decay: 0, wet: 0 },
};

/** Send level per class of sound, before the theme's wet level. */
export const SEND = { ui: 0, crowd: 0.2, sfx: 1 } as const;

let theme: ReverbTheme = "fair";

export function setReverbTheme(t: ReverbTheme): void {
  theme = t;
}

export function reverbTheme(): ReverbTheme {
  return theme;
}

export function themeOf(board: { theme: string }): ReverbTheme {
  switch (board.theme) {
    case "cruise":
      return "ship";
    case "mall":
      return "atrium";
    default:
      return "fair"; // carnival, and downtown's open streets
  }
}

/** Stereo impulse: independent noise per channel under an exponential decay curve. */
export function impulseSamples(
  t: ReverbTheme,
  sampleRate: number,
  rand: () => number,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const { seconds, decay } = REVERB[t];
  const n = Math.max(0, Math.round(seconds * sampleRate));
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const env = Math.pow(1 - i / n, decay);
    l[i] = (rand() * 2 - 1) * env;
    r[i] = (rand() * 2 - 1) * env;
  }
  return [l, r];
}

/** How much of a sound reaches the room in the current theme. */
export function sendFor(name: string): number {
  const wet = REVERB[theme].wet;
  if (name.startsWith("ui.")) return SEND.ui * wet;
  return (SFX[name]?.route === "crowd" ? SEND.crowd : SEND.sfx) * wet;
}
