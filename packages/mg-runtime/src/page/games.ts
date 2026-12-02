/**
 * Games the isolated runtime can run, by minigame id. Lazy, so the iframe
 * only downloads the game it was opened for (the board puts `?mg=<id>` on the
 * iframe URL to start that download while the MINI GAME TIME card is up).
 * S3: control_lab only. S5-S10 add the 15 live games as they port.
 */
import type { IsoMinigame } from "../legacy";

export const ISO_GAME_LOADERS: Record<string, () => Promise<() => IsoMinigame>> = {
  control_lab: () => import("@ssp/minigame-control_lab").then((m) => m.createControlLab),
};
