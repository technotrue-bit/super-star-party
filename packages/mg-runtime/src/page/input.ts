/**
 * This device's controls inside the iframe: keyboard, mouse/finger and the
 * phone pads (the same touchPad + padKeys the in-page screen uses, from
 * @ssp/shared). Everything becomes a contract `MgInput` for the local seat and
 * goes through the runtime (tick-stamped, applied at the start of the next
 * fixed step), so solo and online play share one input path (plan 4.4).
 *
 * Mirrors the play-phase routing in src/screens/minigameScreen.ts:
 *   - a pad game reads its pad keys (+ steer keys when it also steers),
 *   - otherwise arrows/WASD are key actions and Space/Enter is TAP ("confirm")
 *     when the game has a TAP verb,
 *   - pointer down/up is `pointer`, a held move is `drag` (draw pad: strokes),
 *   - a press only counts in play; a release only reaches the game when its
 *     press did, so nothing is left stuck.
 * Not yet here (later slices): the practice beat, keys held through GO, the
 * TAP cooldown ring.
 */
import type { MgInput } from "@ssp/contract";
import { createPadKeys, type PadKeys } from "@ssp/shared/minigame/padKeys";
import { createTouchPad, type TouchPad } from "@ssp/shared/minigame/touchPad";
import type { IsoMinigame } from "../legacy";

function keyAction(key: string): "up" | "down" | "left" | "right" | "confirm" | null {
  switch (key) {
    case "ArrowUp":
    case "w":
    case "W":
      return "up";
    case "ArrowDown":
    case "s":
    case "S":
      return "down";
    case "ArrowLeft":
    case "a":
    case "A":
      return "left";
    case "ArrowRight":
    case "d":
    case "D":
      return "right";
    case " ":
    case "Enter":
      return "confirm";
    default:
      return null;
  }
}

function teachKeys(mg: IsoMinigame): string {
  if (mg.rules?.keys?.length) return mg.rules.keys.join("  ·  ");
  const parts: string[] = [];
  if (mg.steer) parts.push("WASD move");
  if (mg.tap) parts.push(`Space = ${mg.tap}`);
  return parts.join("  ·  ");
}

export interface PageInput {
  /** Play began: mount the pads for this game and start listening. */
  begin(mg: IsoMinigame, localSeat: number): void;
  /** Once per animation frame while playing (keyboard dial, hold caps). */
  tick(dtSec: number): void;
  /** The round ended: release everything held, remove pads and listeners. */
  end(): void;
}

export function createPageInput(send: (seat: number, ev: MgInput) => void): PageInput {
  let mg: IsoMinigame | null = null;
  let seat = 0;
  let playing = false;
  let padKeys: PadKeys | undefined;
  let touch: TouchPad | undefined;
  const open = { hold: false, a: false, b: false, draw: false };
  const local = (ev: MgInput) => send(seat, ev);

  const sink = {
    hold: (down: boolean, heldSec: number) => {
      if (down ? !playing : !open.hold) return;
      open.hold = down;
      local({ k: "hold", down, heldSec: Math.max(0, Math.min(60, heldSec)) });
    },
    swipe: (dx: number, dy: number, power: number) => {
      if (playing) local({ k: "swipe", dx, dy, power: Math.max(0, Math.min(1, power)) });
    },
    button: (which: "a" | "b", down: boolean) => {
      if (down ? !playing : !open[which]) return;
      open[which] = down;
      local({ k: "button", which, down });
    },
    dial: (deltaRad: number) => {
      if (playing) local({ k: "dial", deltaRad });
    },
    draw: (phase: "start" | "move" | "end", x: number, y: number) => {
      if (phase === "start" ? !playing : !open.draw) return;
      open.draw = phase !== "end";
      local({ k: "draw", phase, x, y });
    },
  };

  const tap = () => {
    if (!playing || !mg?.tap) return;
    touch?.pulse();
    local({ k: "key", action: "confirm" });
  };

  const px = (e: PointerEvent): [number, number] => [
    Math.min(1, Math.max(0, e.clientX / window.innerWidth)),
    Math.min(1, Math.max(0, e.clientY / window.innerHeight)),
  ];
  const onPad = (e: Event): boolean => (e.target as HTMLElement | null)?.closest?.(".ssp-touch") != null;

  const onPointerDown = (e: PointerEvent) => {
    if (onPad(e) || !playing) return;
    const [x, y] = px(e);
    if (mg?.pad === "draw") padKeys?.stroke("start", x, y);
    else local({ k: "pointer", x, y, down: true });
  };
  const onPointerMove = (e: PointerEvent) => {
    if (onPad(e) || !playing || !(e.buttons & 1)) return;
    const [x, y] = px(e);
    if (mg?.pad === "draw") padKeys?.stroke("move", x, y);
    else local({ k: "drag", x, y });
  };
  const onPointerUp = (e: PointerEvent) => {
    if (onPad(e) || !playing) return;
    const [x, y] = px(e);
    if (mg?.pad === "draw") padKeys?.stroke("end", x, y);
    else local({ k: "pointer", x, y, down: false });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!playing || !mg) return;
    if (padKeys) {
      if (padKeys.keyDown(e.key, e.repeat, e.timeStamp)) e.preventDefault();
      const steer = mg.steer ? keyAction(e.key) : null;
      if (steer && steer !== "confirm") local({ k: "key", action: steer });
      return;
    }
    const action = keyAction(e.key);
    if (!action) return;
    e.preventDefault();
    if (action === "confirm") {
      if (!e.repeat) tap();
      return;
    }
    local({ k: "key", action });
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (padKeys?.keyUp(e.key, e.timeStamp)) e.preventDefault();
  };
  const onBlur = () => padKeys?.release();

  return {
    begin(game, localSeat) {
      mg = game;
      seat = localSeat;
      playing = true;
      padKeys = game.pad ? createPadKeys(game.pad, () => sink, undefined, game.holdMax) : undefined;
      touch = createTouchPad({
        onSteer: (action) => {
          if (!playing || (mg?.pad && !mg.steer)) return;
          local({ k: "key", action });
        },
        onStick: (x, y) => {
          if (!playing || (mg?.pad && !mg.steer)) return;
          local({ k: "stick", x: Math.max(-1.5, Math.min(1.5, x)), y: Math.max(-1.5, Math.min(1.5, y)) });
        },
        onAction: tap,
        onPad: sink,
      });
      touch.configure({
        verb: game.tap,
        steer: game.steer,
        keys: teachKeys(game),
        repeat: game.tapRepeat === true,
        grid: game.steerGrid === true,
        touchVerb: game.tapOnTouch !== false,
        pad: game.pad,
        padLabels: game.padLabels,
        holdMax: game.holdMax,
      });
      touch.show();
      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
    },
    tick(dt) {
      if (playing) padKeys?.tick(dt);
    },
    end() {
      padKeys?.release();
      playing = false;
      padKeys = undefined;
      touch?.destroy();
      touch = undefined;
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    },
  };
}
