/**
 * SUPER STAR PARTY — gamepad polling. Turns the browser's polled pads into
 * press/release edges per action (any connected pad counts) and a shaped
 * left stick. A pad that disappears releases whatever it held.
 */
import { DEFAULT_BINDINGS, PAD_ACTIONS, type Bindings, type PadAction } from "./bindings";
import { shapeStick } from "./stick";

export interface PadPoll {
  pressed: PadAction[];
  released: PadAction[];
  /** Left stick after the dead zone and response curve. */
  stick: { x: number; y: number; mag: number };
}

export function createGamepadPoller(
  read: () => readonly (Gamepad | null)[],
  bindings: Bindings = DEFAULT_BINDINGS,
): { poll(): PadPoll } {
  let held = new Set<PadAction>();
  return {
    poll(): PadPoll {
      const now = new Set<PadAction>();
      let sx = 0;
      let sy = 0;
      let pads: readonly (Gamepad | null)[] = [];
      try {
        pads = read();
      } catch {
        pads = [];
      }
      for (const pad of pads) {
        if (!pad || pad.connected === false) continue;
        for (const a of PAD_ACTIONS) {
          for (const i of bindings.gamepad[a]) {
            const b = pad.buttons[i];
            if (b && (b.pressed || b.value > 0.5)) now.add(a);
          }
        }
        const ax = pad.axes[0] ?? 0;
        const ay = pad.axes[1] ?? 0;
        if (ax * ax + ay * ay > sx * sx + sy * sy) {
          sx = ax;
          sy = ay;
        }
      }
      const pressed: PadAction[] = [];
      const released: PadAction[] = [];
      for (const a of now) if (!held.has(a)) pressed.push(a);
      for (const a of held) if (!now.has(a)) released.push(a);
      held = now;
      return { pressed, released, stick: shapeStick(sx, sy) };
    },
  };
}
