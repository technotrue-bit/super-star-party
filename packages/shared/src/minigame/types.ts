/**
 * Minigame-facing types shared by the board's in-page minigame screen and the
 * isolated minigame runtime (S3). Moved out of src/minigames/framework.ts,
 * which re-exports them, so every existing import keeps working.
 */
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
