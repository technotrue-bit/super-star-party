/**
 * Bubble Gum Mall camera framing (presentation only).
 *
 * The food-court opening used to sit at about y 5.9, so Floor 2's underside
 * cut across the top of the frame. These lifts look down onto the glass
 * balcony instead, on iPhone XS portrait/landscape and desktop.
 */
export function mallLineupLift(dist: number): number {
  // Look-point is ~1.9 above the start. This keeps the camera well above the
  // 4.2 balcony so the shot reads as a mall, not a gray ceiling.
  return 7.6 + dist * 0.55;
}

export function mallOverviewElev(portrait: boolean): number {
  // Default board elev is ~80deg portrait / ~57deg landscape. Landscape 57deg
  // is what put the balcony slab across the top of an iPhone XS 812x375 frame.
  return portrait ? 1.43 : 1.22;
}

/** Follow-camera offset from the walker (default board is +18 y, -12 z). */
export const MALL_FOLLOW_OFFSET = { y: 22, z: -13 } as const;

export function mallOverviewLookY(): number {
  return 1.7;
}
