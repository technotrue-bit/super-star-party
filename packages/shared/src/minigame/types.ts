/**
 * Minigame-facing types shared by the board's in-page minigame screen and the
 * isolated minigame runtime (S3). Moved out of src/minigames/framework.ts,
 * which re-exports them, so every existing import keeps working.
 */
import type * as THREE from "three";
import type { Character } from "../characters/characterFactory";
import type { SeatController } from "../seat";

export type MinigameGenre =
  | "survival"
  | "race"
  | "timing"
  | "memory"
  | "rhythm"
  | "target"
  | "collect"
  | "puzzle";

/** Static per-player info the framework hands to every minigame. */
export interface MinigamePlayerInfo {
  id: number;
  kind: string; // character key
  name: string;
  color: string;
  /** Who drives this seat. Local input belongs to "local" seats only. */
  controller: SeatController;
}

/** Input entry points — minigames assign handlers in setup(). */
export interface MinigameInput {
  /**
   * Human pointer, screen coords normalized 0..1. Called once with
   * down=true when a finger/button goes DOWN (a real press), and once with
   * down=false when it lifts. Moving a held finger never calls this, so a
   * press is always one tap.
   */
  pointer(x: number, y: number, down: boolean): void;
  /** A held finger/button moved (drag steering). Optional. */
  drag?(x: number, y: number): void;
  /** Human keyboard action: 'up' | 'down' | 'left' | 'right' | 'confirm'. */
  key(action: string): void;
  /**
   * Analog thumb stick, fed every frame while it is held.
   * +x screen-right, +y screen-down, magnitude about 0..1.
   * Minigames that only listen for the 4-direction key actions can omit it.
   */
  stick?(x: number, y: number): void;
  /**
   * Hold-and-release pad (`pad: "hold"`). down=true when the press starts
   * (heldSec 0), down=false when it ends (heldSec = how long it was held,
   * capped at the game's holdMax, default 1.5 s).
   * A lost window or a cancelled touch also ends the hold with down=false.
   */
  hold?(down: boolean, heldSec: number): void;
  /**
   * Swipe pad (`pad: "swipe"`). (dx, dy) is the unit swipe direction in
   * screen space (+x right, +y down). power is screen speed / 3 screens per
   * second, clamped 0..1. On a keyboard, power is the Space hold / 1 s.
   */
  swipe?(dx: number, dy: number, power: number): void;
  /** Two-button pad (`pad: "twin"`). Called on every press and release of A or B. */
  button?(which: "a" | "b", down: boolean): void;
  /**
   * Dial pad (`pad: "dial"`). A turn since the last call, in radians
   * (positive is clockwise on screen). A keyboard sends one per frame at
   * 1.5 turns per second.
   */
  dial?(deltaRad: number): void;
  /**
   * Draw pad (`pad: "draw"`). One stroke is start, move..., end, in
   * normalized 0..1 screen coords. move is capped at 60 events per second.
   */
  draw?(phase: "start" | "move" | "end", x: number, y: number): void;
}

/**
 * Shared on-screen scoreboard: one chip per player across the top (name,
 * score, YOU outline) plus an optional countdown. Games feed it; the screen
 * draws it the same way in every game, shows the scores on the results card,
 * and uses them if a game ever has to be force-finished. Display only.
 */
export interface MinigameHud {
  /** Score (or any short text) for a player id, e.g. 12 or "3/5". */
  score(id: number, value: number | string): void;
  /** Small tag on a player's chip ("OUT", "SOLO", "TEAM A", "DONE"), null clears. */
  tag(id: number, text: string | null): void;
  /** Countdown: seconds left of `total`. Null hides it. */
  timer(remaining: number | null, total?: number): void;
  /** Word after scores on the results card ("pops", "pts", "pairs"). */
  unit(text: string): void;
}

/**
 * What the START card shows (and the board's mini-game card). Short lines;
 * a phone shows `touch`, a keyboard player sees `keys`.
 */
export interface MinigameRules {
  /**
   * "ffa" free-for-all, "1v3", "2v2", or "1v1" (a duel: two of the four
   * play, the other two watch; free play only, never dealt by the roulette).
   */
  format: "ffa" | "1v3" | "2v2" | "1v1";
  /** How long / how it ends: "30 seconds", "Race to the cake", "Last one standing". */
  length: string;
  /** How you win, one line. */
  win: string;
  /** Phone controls, one short line each ("Tap a balloon to pop it"). */
  touch: string[];
  /** Keyboard/mouse controls, one short line each ("Space: jump"). */
  keys: string[];
}

/**
 * The on-screen control a minigame uses besides tap and the stick.
 * hold: press and hold, release to act. swipe: flick in a direction.
 * twin: two buttons, A and B. dial: turn a wheel. draw: trace with a finger.
 * Unset keeps the classic TAP button and MOVE stick.
 */
export type MinigamePad = "hold" | "swipe" | "twin" | "dial" | "draw";

export interface MinigameContext {
  /** The 4 players. A local seat is this device's human; the rest are CPU or remote. */
  players: MinigamePlayerInfo[];
  /** The 4 live avatars, by player id — the framework spawned them. */
  characters: Character[];
  /** The live render scene — add your arena objects here. */
  scene: THREE.Scene;
  /** The live camera — reposition it freely for your arena. */
  camera: THREE.PerspectiveCamera;
  /** Gameplay RNG (deterministic) — the ONLY randomness you may use. */
  rng: () => number;
  /** Seconds since the minigame started (after GO). */
  time: number;
  /** Big center banner (defaults silent, ~1.8s). */
  announce(text: string, opts?: { durationMs?: number; sound?: string | null }): void;
  /**
   * One-shot sound effect (names: coin.gain, pop, boing, whoosh, ...).
   * `pitch` is in semitones (12 = octave up); `rate` is a frequency
   * multiplier (2 = octave up, 0.8 = a little lower). They add up.
   */
  playSfx(name: string, opts?: { volume?: number; pitch?: number; rate?: number }): void;
  /**
   * Call ONCE when the minigame ends: player ids, best first.
   * `coinWinners` is every player who earned the coin pot (a winning team).
   * Omit it for a free-for-all so only ranking[0] is paid.
   */
  finish(ranking: number[], coinWinners?: number[]): void;
  input: MinigameInput;
  /** Shared scoreboard + countdown (see MinigameHud). */
  hud: MinigameHud;
}

export interface Minigame {
  id: string;
  name: string;
  genre: MinigameGenre;
  /** The control pad this game uses. Unset means the classic TAP and MOVE. */
  pad?: MinigamePad;
  /** Button words for the `twin` pad. */
  padLabels?: { a: string; b: string };
  /** Longest useful hold for the `hold` pad, in seconds. Default 1.5. */
  holdMax?: number;
  /**
   * Safety net: the screen force-finishes a round that is still running after
   * this many seconds of play. Default `settings.minigameTimeLimit` (30 s).
   * A game that runs longer sets it a little past its own clock.
   */
  timeLimit?: number;
  /**
   * Kept out of the MINIGAMES menu and the roulette. Reachable only by
   * `?minigame=<id>` (test rigs such as control_lab).
   */
  hidden?: boolean;
  /**
   * Shown on the START MINI GAME card. One or two short sentences:
   * how to touch, tap, or hold, and how to win. Required — a new game
   * does not typecheck without it, and registration refuses a blank one.
   */
  howTo: string;
  /**
   * One line during the practice beat and the first seconds of play.
   * The win condition, short enough to read while holding the phone.
   */
  goal: string;
  /**
   * Verb on the TAP button (DASH, PUSH, JUMP). Null hides the button
   * because TAP does nothing in this game.
   */
  tap: string | null;
  /** False hides the MOVE stick. The game never reads a direction. */
  steer: boolean;
  /** Seconds TAP must wait after a fire. 0 means mash. Omit for 0. */
  tapCooldown?: number;
  /** Sound for a practice TAP. A live round keeps the game's own sound. */
  tapSfx?: string;
  /**
   * False hides the TAP button on phones (the game is played by tapping the
   * world directly) while Space still does `tap` on a keyboard. Default true.
   */
  tapOnTouch?: boolean;
  /** Holding TAP re-fires every 140ms. Off by default: one press, one action. */
  tapRepeat?: boolean;
  /** The MOVE stick steps a cursor (grid games) instead of steering analog. */
  steerGrid?: boolean;
  /** START card content: format, length, win line, controls. */
  rules: MinigameRules;
  setup(ctx: MinigameContext): void;
  update(dt: number): void;
  teardown(): void;
}
