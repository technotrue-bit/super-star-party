import { describe, expect, it } from "vitest";
import { drain, inSlices, type Steps } from "./slices";

function* counting(n: number, work: (i: number) => void): Steps<string> {
  for (let i = 0; i < n; i++) {
    work(i);
    yield;
  }
  return "done";
}

/** A clock that only moves when work says so. */
function fakeClock(seen = true) {
  let t = 0;
  const turns: number[] = [];
  return {
    clock: { now: () => t, turn: async () => void turns.push(t), seen: () => seen },
    spend: (ms: number) => (t += ms),
    turns,
  };
}

describe("work in slices", () => {
  it("gives the page a turn each time a slice is used up, and returns what the steps return", async () => {
    const { clock, spend, turns } = fakeClock();
    const out = await inSlices(counting(10, () => spend(3)), 8, clock);
    expect(out).toBe("done");
    // 3 ms a step: every third step uses a slice up.
    expect(turns).toEqual([9, 18, 27]);
  });

  it("works a little longer at a time where the page takes long over its turns, so opening isn't mostly waiting", async () => {
    const { clock, spend, turns } = fakeClock();
    const turn = async () => void (await clock.turn(), spend(20));
    let [longest, since] = [0, 0];
    const work = () => (longest = Math.max(longest, spend(1) - since));
    await inSlices(counting(200, work), 8, { ...clock, turn: async () => { await turn(); since = clock.now(); } });
    // 200 ms of work: at 8 ms a slice it would stop 25 times.
    expect(turns.length).toBeLessThanOrEqual(8);
    expect(longest).toBeLessThanOrEqual(33);
  });

  it("runs on in long slices while nobody is looking", async () => {
    const { clock, spend, turns } = fakeClock(false);
    await inSlices(counting(100, () => spend(3)), 8, clock);
    expect(turns).toEqual([252]);
  });

  it("waits for a promise a step gives", async () => {
    const { clock } = fakeClock();
    const order: string[] = [];
    function* steps(): Steps<void> {
      order.push("asked");
      yield Promise.resolve().then(() => void order.push("there"));
      order.push("went on");
    }
    await inSlices(steps(), 8, clock);
    expect(order).toEqual(["asked", "there", "went on"]);
  });

  it("does the same work in one go", () => {
    const did: number[] = [];
    expect(drain(counting(4, (i) => did.push(i)))).toBe("done");
    expect(did).toEqual([0, 1, 2, 3]);
  });
});
