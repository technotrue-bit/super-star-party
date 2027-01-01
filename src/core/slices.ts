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
/**
 * And at most: where the page takes long over its turns (a phone that's busy), a piece grows to twice what the last turn
 * took, up to this, so opening the game doesn't go mostly on waiting. A tap still gets its answer within two frames.
 */
const LONGEST_MS = 32;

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

/** What the page's turns come by, kept for as long as the game runs. */
let post: MessageChannel | undefined;
const waiting: Array<() => void> = [];
/**
 * A turn by message, not by timer: on a simulated iPhone a timer of nothing in a game inside another site's page took
 * about 20 ms to come back and a message about 3, which over a whole start came to more than the work itself.
 */
function pageTurn(): Promise<void> {
  if (typeof MessageChannel === "undefined") return new Promise((ok) => setTimeout(ok, 0));
  if (!post) {
    post = new MessageChannel();
    post.port1.onmessage = () => waiting.shift()?.();
  }
  const { port2 } = post;
  return new Promise((ok) => {
    waiting.push(ok);
    port2.postMessage(null);
  });
}

const page: Clock = {
  now: () => performance.now(),
  turn: pageTurn,
  seen: () => typeof document === "undefined" || document.visibilityState !== "hidden",
};

/** Runs the steps a slice at a time, with a turn for the page between slices. A step that yields a promise waits for it. */
export async function inSlices<T>(steps: Steps<T>, ms = SLICE_MS, clock: Clock = page): Promise<T> {
  let began = clock.now();
  let slice = ms;
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (r.value) {
      await r.value;
      began = clock.now();
    } else if (clock.now() - began >= (clock.seen() ? slice : 250)) {
      const stopped = clock.now();
      await clock.turn();
      began = clock.now();
      slice = Math.min(Math.max(ms, 2 * (began - stopped)), LONGEST_MS);
    }
  }
}

/** A turn for the page between two pieces of work that can't be split. */
export const breath = (): Promise<void> => (page.seen() ? page.turn() : Promise.resolve());
