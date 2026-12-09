/**
 * SUPER STAR PARTY — input buffering and grace. A press a little early is
 * kept until the game can use it (buffer); a press a little late still
 * counts if the state changed just before it (grace, "coyote time").
 * Times are the caller's clock in ms (sim time in minigames).
 */

export interface InputBuffer {
  press(action: string, tMs: number): void;
  /** True once if `action` was pressed within `windowMs` before `tMs`; the press is spent either way. */
  consume(action: string, tMs: number, windowMs?: number): boolean;
  clear(): void;
}

export function createInputBuffer(): InputBuffer {
  const presses = new Map<string, number>();
  return {
    press(action, tMs) {
      presses.set(action, tMs);
    },
    consume(action, tMs, windowMs = 120) {
      const at = presses.get(action);
      if (at === undefined) return false;
      presses.delete(action);
      return tMs >= at && tMs - at <= windowMs;
    },
    clear() {
      presses.clear();
    },
  };
}

/** A late press still counts when the state it needed ended at most `windowMs` ago. */
export function grace(changedAtMs: number, nowMs: number, windowMs = 80): boolean {
  return nowMs >= changedAtMs && nowMs - changedAtMs <= windowMs;
}
