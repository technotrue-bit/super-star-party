/**
 * Long work done in small pieces.
 *
 * On TrueAIGaming the game starts up inside the site's page, and a phone runs the two on one thread: while the game
 * builds its first scene in one go, nothing on the page answers, not a tap, a scroll or the back button. So the slow
 * parts of starting are written as steps (generators that `yield` wherever it's fine to stop for a moment), and
 * `inSlices` works through them a few milliseconds at a time, letting the page have a turn in between. `drain` runs the
 * same steps in one go, for a board built behind a wipe and for the tests.
 */

export type Steps<T> = Generator<Promise<unknown> | void, T, void>;

/** How long one piece of work may run before the page gets a turn: half a frame, so the page can still draw 60 a second. */
export const SLICE_MS = 8;

/** Runs the steps to the end at once. Steps run this way must not yield a promise: nothing here waits for it. */
export function drain<T>(steps: Steps<T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

interface Clock {
  now(): number;
  /** Gives the page (taps, scrolls, its own drawing) a turn. */
  turn(): Promise<void>;
  /** False while nobody is looking, when there is no turn to give: browsers slow timers to one a second then. */
  seen(): boolean;
}

const page: Clock = {
  now: () => performance.now(),
  turn: () => new Promise((ok) => setTimeout(ok, 0)),
  seen: () => typeof document === "undefined" || document.visibilityState !== "hidden",
};

/** Runs the steps a slice at a time, with a turn for the page between slices. A step that yields a promise waits for it. */
export async function inSlices<T>(steps: Steps<T>, ms = SLICE_MS, clock: Clock = page): Promise<T> {
  let began = clock.now();
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (r.value) {
      await r.value;
      began = clock.now();
    } else if (clock.now() - began >= (clock.seen() ? ms : 250)) {
      await clock.turn();
      began = clock.now();
    }
  }
}
