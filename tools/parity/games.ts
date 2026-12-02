/** The 15 live minigames (next-brief.md / src/minigames/index.ts, minus the hidden control_lab rig). */
export const LIVE_MINIGAMES = [
  "bumper_balls",
  "coin_cannon",
  "push_of_war",
  "slingshot_summit",
  "crank_coaster",
  "drum_solo",
  "pipe_puzzle",
  "memory_match",
  "quick_draw",
  "pie_flick",
  "chalk_trails",
  "cake_dash",
  "balloon_pop",
  "coin_grab",
  "row_rumble",
] as const;
export type LiveMinigame = (typeof LIVE_MINIGAMES)[number];
