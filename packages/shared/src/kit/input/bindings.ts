/**
 * SUPER STAR PARTY — control bindings: what each pad action is on a keyboard
 * and a standard-mapping gamepad. Saved per device in localStorage.
 */

export type PadAction = "confirm" | "back" | "up" | "down" | "left" | "right" | "hold";

export const PAD_ACTIONS: readonly PadAction[] = ["confirm", "back", "up", "down", "left", "right", "hold"];

export interface Bindings {
  keyboard: Record<PadAction, string[]>;
  gamepad: Record<PadAction, number[]>;
}

export const BINDINGS_KEY = "ssp.bindings.v1";

/** Standard mapping: A 0, B 1, LT 6, RT 7, D-pad 12–15. */
export const DEFAULT_BINDINGS: Bindings = {
  keyboard: {
    confirm: ["Enter"],
    back: ["Escape", "Backspace"],
    up: ["ArrowUp", "w", "W"],
    down: ["ArrowDown", "s", "S"],
    left: ["ArrowLeft", "a", "A"],
    right: ["ArrowRight", "d", "D"],
    hold: [" "],
  },
  gamepad: { confirm: [0], back: [1], up: [12], down: [13], left: [14], right: [15], hold: [6, 7] },
};

const copy = (b: Bindings): Bindings => JSON.parse(JSON.stringify(b)) as Bindings;

function validList<T>(v: unknown, kind: "string" | "number"): v is T[] {
  return Array.isArray(v) && v.every((x) => typeof x === kind);
}

/** Saved bindings over the defaults; anything missing, malformed or unreadable falls back to the defaults. */
export function loadBindings(storage: Pick<Storage, "getItem"> | null): Bindings {
  const out = copy(DEFAULT_BINDINGS);
  try {
    const raw = storage?.getItem(BINDINGS_KEY);
    if (!raw) return out;
    const saved = JSON.parse(raw) as Partial<Bindings>;
    for (const a of PAD_ACTIONS) {
      const k = saved.keyboard?.[a];
      const g = saved.gamepad?.[a];
      if (validList<string>(k, "string")) out.keyboard[a] = [...k];
      if (validList<number>(g, "number")) out.gamepad[a] = [...g];
    }
    return out;
  } catch {
    return copy(DEFAULT_BINDINGS);
  }
}

export function saveBindings(b: Bindings, storage: Pick<Storage, "setItem"> | null): void {
  try {
    storage?.setItem(BINDINGS_KEY, JSON.stringify(b));
  } catch {
    /* private mode or full: the bindings just don't persist */
  }
}
