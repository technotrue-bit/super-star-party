/**
 * SUPER STAR PARTY — minigame module list (Wave 3).
 *
 * Each minigame batch APPENDS its lazy loader here as it lands. The
 * framework (src/minigames/framework.ts) resolves and registers every
 * module's id/name with the registry at load time, and the minigame screen
 * loads the picked minigame through the same list.
 *
 *   MINIGAME_MODULES.push(() => import("../minigames/bumperBalls/bumperBalls"));
 *
 * (the imported module's default or named export must be a `Minigame`).
 */
import type { Minigame } from "./framework";

/** Lazy loaders for every minigame module in the game. */
export const MINIGAME_MODULES: Array<() => Promise<Minigame>> = [
  // ---- Wave 3 batch 1 ----
  () => import("./bumper_balls/index").then((m) => m.loadBumperBalls()),
  () => import("./cake_dash/index").then((m) => m.loadCakeDash()),
  () => import("./coin_cannon/index").then((m) => m.loadCoinCannon()),
  () => import("./memory_match/index").then((m) => m.loadMemoryMatch()),
  // ---- Wave 3 batch 2 ----
  () => import("./drum_solo/index").then((m) => m.loadDrumSolo()),
  () => import("./balloon_pop/index").then((m) => m.loadBalloonPop()),
  () => import("./coin_grab/index").then((m) => m.loadCoinGrab()),
  () => import("./pipe_puzzle/index").then((m) => m.loadPipePuzzle()),
  // ---- Wave 4 batch 1 (1-vs-3) ----
  () => import("./push_of_war/index").then((m) => m.loadPushOfWar()),
  // ---- 1-vs-1 duels (free play; never dealt by the 4-player roulette) ----
  () => import("./quick_draw/index").then((m) => m.loadQuickDraw()),
  // ---- Fifty: Wave 1 ----
  () => import("./slingshot_summit/index").then((m) => m.loadSlingshotSummit()),
  () => import("./pie_flick/index").then((m) => m.loadPieFlick()),
  () => import("./row_rumble/index").then((m) => m.loadRowRumble()),
  () => import("./crank_coaster/index").then((m) => m.loadCrankCoaster()),
  () => import("./chalk_trails/index").then((m) => m.loadChalkTrails()),
  // ---- v1.0 Update (2v2 tournament) ----
  () => import("./tic_tac_toe/index").then((m) => m.loadTicTacToe()),
  // ---- Hidden test rigs (never in the menu or the roulette) ----
  () => import("./control_lab/index").then((m) => m.loadControlLab()),
];
