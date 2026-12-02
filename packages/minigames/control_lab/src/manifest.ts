/**
 * Data-only facts about CONTROL LAB (plan 3.3 manifests). No code, no imports
 * of game logic, so the board can read it later without loading the game.
 */
import type { MinigameGenre, MinigamePad, MinigameRules } from "@ssp/shared/minigame/types";

export const LAB_SECONDS = 30;
export const LAB_PADS: readonly MinigamePad[] = ["hold", "swipe", "twin", "dial", "draw"];

export const manifest = {
  id: "control_lab",
  name: "Control Lab",
  genre: "timing" as MinigameGenre,
  hidden: true,
  padLabels: { a: "A", b: "B" },
  howTo: "A test rig for the controls. It records every press, swipe, turn and stroke.",
  goal: "Try the controls",
  tap: null,
  rules: {
    format: "ffa",
    length: "30 seconds",
    win: "Nobody wins: this is a test rig",
    touch: ["Use the control on screen"],
    keys: ["Space, arrows, Z, X, Q, E or the mouse, by pad"],
  } satisfies MinigameRules,
} as const;
