/**
 * SUPER STAR PARTY — cosmetic ids. Shared so the character factory (hats)
 * and the app's profile (what is owned and equipped) name them alike.
 */

export type HatId =
  | "hat_none"
  | "hat_crown"
  | "hat_party_cone"
  | "hat_captain"
  | "hat_beret"
  | "hat_tophat"
  | "hat_visor";

export type TrailId =
  | "trail_none"
  | "trail_gold"
  | "trail_rainbow"
  | "trail_mint"
  | "trail_candy"
  | "trail_starlight";

export type DiceSkinId =
  | "dice_classic"
  | "dice_gold"
  | "dice_mint"
  | "dice_galaxy"
  | "dice_candy"
  | "dice_midnight";

export type CosmeticSlot = "hat" | "trail" | "dice";
