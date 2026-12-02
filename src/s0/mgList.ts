/** Stands in for src/minigames/index.ts in the S0 minigame build: one real game, nothing else loads. */
import type { Minigame } from "../minigames/framework";

export const MINIGAME_MODULES: Array<() => Promise<Minigame>> = [
  () => import("../minigames/pipe_puzzle/index").then((m) => m.loadPipePuzzle()),
];
