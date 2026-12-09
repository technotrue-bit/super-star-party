/**
 * SUPER STAR PARTY — kit gates.
 *
 * One switchboard every polish kit reads before it acts: feel, shake,
 * hit-stop, haptics, impact frames, flashes, particles, gamepad, aim assist.
 * The app fills it from the flags registry (src/config/flags.ts) and the
 * comfort settings; a minigame runtime can fill it from contract messages.
 * The kits never import src/, so this object is how they hear about it.
 */

export interface KitGates {
  /** Master switch for moments (sound + picture recipes). */
  feel: boolean;
  /** Screen-shake scale 0..1 (comfort 0/50/100%, 0 under reduced motion). */
  shake: number;
  hitstop: boolean;
  haptics: boolean;
  /** The 1-2 frame ink flash on the biggest beats. */
  impactFrames: boolean;
  flashes: "on" | "reduced";
  /** "min" when Effects quality is Off. */
  particles: "full" | "min";
  reducedMotion: boolean;
  /** CI / debug fast-forward: no hit-stop, so pacing matches today's. */
  autoplay: boolean;
  gamepad: boolean;
  aimAssist: boolean;
}

const DEFAULTS: KitGates = {
  feel: true,
  shake: 1,
  hitstop: true,
  haptics: true,
  impactFrames: true,
  flashes: "on",
  particles: "full",
  reducedMotion: false,
  autoplay: false,
  gamepad: true,
  aimAssist: true,
};

const gates: KitGates = { ...DEFAULTS };

export function kitGates(): Readonly<KitGates> {
  return gates;
}

export function setKitGates(p: Partial<KitGates>): void {
  Object.assign(gates, p);
}

export function resetKitGates(): void {
  Object.assign(gates, DEFAULTS);
}
