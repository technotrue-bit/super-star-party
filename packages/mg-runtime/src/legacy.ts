/**
 * Runs a game written in today's `Minigame` shape (setup(ctx) / update(dt) /
 * teardown) inside the runtime, so a port keeps its behaviour (plan 3.4):
 *   - fixed step: update() always gets FIXED_DT; the runtime owns the clock,
 *   - the 3-2-1-GO countdown is a tick range of the same timeline (plan 4.1):
 *     COUNTDOWN_TICKS ticks, then play,
 *   - inputs arrive tick-stamped and seat-tagged and are handed to the game's
 *     ctx.input handlers at the start of their tick, only during play,
 *   - the HUD score feeds both the on-screen chips and the sim hash,
 *   - sounds and music go to the board as `sfx` / `music` messages.
 * What it draws on (scene, camera, avatars, HUD, countdown, pads) comes from a
 * `LegacyView` the iframe page provides, so this file stays testable in Node.
 */
import type * as THREE from "three";
import { FIXED_DT, type MgInput, type MgSeat } from "@ssp/contract";
import type { Character } from "@ssp/shared/characters/characterFactory";
import type { Minigame, MinigameContext, MinigameHud, MinigameInput } from "@ssp/shared/minigame/types";
import type { MgGame, MgGameContext } from "./game";

/** The board's settings.minigameCountdown (2.8 s): 3, 2, 1, GO in four equal beats. */
export const COUNTDOWN_SEC = 2.8;
export const COUNTDOWN_TICKS = Math.round(COUNTDOWN_SEC / FIXED_DT);
const BEATS = 4;

/** Action genres get the high-energy track, the rest the quirky one (as minigameScreen._beginPlay). */
const ACTION_GENRES = new Set(["survival", "race", "timing", "target", "collect"]);
export function musicThemeFor(genre: string | undefined): "minigame_a" | "minigame_b" {
  return ACTION_GENRES.has(genre ?? "race") ? "minigame_a" : "minigame_b";
}

/** The context an isolated game gets: today's context plus two runtime fields. */
export interface IsoContext extends MinigameContext {
  /** All seats driven by the game's own CPU code. Always false in S3 (the board has no autoplay hand-off yet). */
  readonly autoplay: boolean;
  /** Test-rig log (control_lab), readable as window.__MG__.inputs. */
  readonly probe: { inputs: string[] };
}

/** A game written in today's shape whose setup takes the isolated context. */
export interface IsoMinigame extends Omit<Minigame, "setup"> {
  setup(ctx: IsoContext): void;
}

export interface HudPlayer {
  id: number;
  name: string;
  color: string;
  you: boolean;
}

/** What the page provides. */
export interface LegacyView {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly probe: { inputs: string[] };
  /** Lights, sky, party floor, the four avatars and the party camera. Returns avatars by seat order. */
  buildArena(seats: readonly MgSeat[]): Character[];
  hud(players: HudPlayer[]): MinigameHud;
  announce(text: string, opts?: { durationMs?: number; sound?: string | null }): void;
  /** Countdown beat: 0, 1, 2 show 3, 2, 1; 3 shows GO. */
  countdown(beat: number): void;
  /** Play begins: clear the countdown, show the goal and the game's pads. */
  beginPlay(mg: IsoMinigame, localSeat: number): void;
  teardown(): void;
}

/** Hand one stamped input to the game's handlers. */
export function dispatchInput(input: MinigameInput, ev: MgInput): void {
  switch (ev.k) {
    case "pointer":
      input.pointer(ev.x, ev.y, ev.down);
      return;
    case "drag":
      input.drag?.(ev.x, ev.y);
      return;
    case "key":
      input.key(ev.action);
      return;
    case "stick":
      input.stick?.(ev.x, ev.y);
      return;
    case "hold":
      input.hold?.(ev.down, ev.heldSec);
      return;
    case "swipe":
      input.swipe?.(ev.dx, ev.dy, ev.power);
      return;
    case "button":
      input.button?.(ev.which, ev.down);
      return;
    case "dial":
      input.dial?.(ev.deltaRad);
      return;
    case "draw":
      input.draw?.(ev.phase, ev.x, ev.y);
      return;
    case "takeover":
      return; // online only (S11)
  }
}

export type LegacyPhase = "countdown" | "play";

export interface LegacyHandle {
  readonly game: MgGame;
  readonly phase: LegacyPhase;
  readonly minigame: IsoMinigame | null;
}

/** Wrap a game factory as a runtime game. `onPhase` lets the page follow countdown -> play. */
export function wrapLegacy(id: string, make: () => IsoMinigame, view: LegacyView, onPhase?: (p: LegacyPhase, mg: IsoMinigame) => void): LegacyHandle {
  let mg: IsoMinigame | null = null;
  let ctx: IsoContext | null = null;
  let mgctx: MgGameContext | null = null;
  let chars: Character[] = [];
  let phase: LegacyPhase = "countdown";
  let beat = -1;
  let playT = 0;

  const game: MgGame = {
    id,
    setup(c) {
      mgctx = c;
      phase = "countdown";
      beat = -1;
      playT = 0;
      mg = make();
      chars = view.buildArena(c.seats);
      const hud = view.hud(c.seats.map((s) => ({ id: s.id, name: s.name, color: s.color, you: s.control === "local" })));
      const input: MinigameInput = { pointer: () => {}, key: () => {} };
      ctx = {
        players: c.seats.map((s) => ({ id: s.id, kind: s.kind, name: s.name, color: s.color, controller: s.control })),
        characters: chars,
        scene: view.scene,
        camera: view.camera,
        rng: c.rng,
        get time() {
          return playT;
        },
        announce: (text, opts) => view.announce(text, opts),
        playSfx: (name, opts) => c.sfx(name, opts),
        finish: (ranking, coinWinners) => c.finish(ranking, coinWinners),
        input,
        hud: {
          score: (pid, value) => {
            hud.score(pid, value);
            c.score(pid, value);
          },
          tag: (pid, text) => hud.tag(pid, text),
          timer: (remaining, total) => hud.timer(remaining, total),
          unit: (text) => hud.unit(text),
        },
        autoplay: false,
        probe: view.probe,
      };
      mg.setup(ctx);
      onPhase?.("countdown", mg);
    },
    input(_seat, ev) {
      // Presses before GO never reach the game (as the in-page screen). S11 adds per-seat handlers.
      if (phase !== "play" || !ctx) return;
      dispatchInput(ctx.input, ev);
    },
    step(tick) {
      const c = mgctx!;
      for (const ch of chars) ch.update(FIXED_DT);
      if (phase === "countdown") {
        const b = Math.min(BEATS, Math.floor((tick - 1) / (COUNTDOWN_TICKS / BEATS)));
        if (b !== beat) {
          beat = b;
          if (b < BEATS) {
            view.countdown(b);
            c.sfx(b < BEATS - 1 ? "minigame.count" : "minigame.go");
          }
        }
        if (b < BEATS) return;
        phase = "play";
        const local = c.seats.find((s) => s.control === "local")?.id ?? c.seats[0].id;
        view.beginPlay(mg!, local);
        c.music({ theme: musicThemeFor(mg!.genre), intensity: 1 });
        onPhase?.("play", mg!);
      }
      playT += FIXED_DT;
      mg!.update(FIXED_DT);
    },
    poses: () => chars.map((ch) => ({ x: ch.group.position.x, y: ch.group.position.y, z: ch.group.position.z, yaw: ch.group.rotation.y })),
    teardown() {
      try {
        mg?.teardown();
      } finally {
        mg = null;
        ctx = null;
        view.teardown();
      }
    },
  };

  return {
    game,
    get phase() {
      return phase;
    },
    get minigame() {
      return mg;
    },
  };
}
