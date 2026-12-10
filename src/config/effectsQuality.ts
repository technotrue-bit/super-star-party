/**
 * SUPER STAR PARTY — the effects-quality names and storage key.
 * Kept apart from settings.ts so the flags registry can read them without an
 * import cycle (settings.ts re-exports everything here).
 */

/** Post look. Off does not load the postprocessing chunk. */
export const effectsQualityChoices = ["off", "low", "high"] as const;
export type EffectsQuality = (typeof effectsQualityChoices)[number];

/** Same key the pause menu writes. `?fx=` overrides it for one session. */
export const EFFECTS_QUALITY_STORAGE_KEY = "ssp.effectsQuality";

export function isEffectsQuality(value: string | null | undefined): value is EffectsQuality {
  return value === "off" || value === "low" || value === "high";
}
