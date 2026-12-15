// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COVER_HOLD_MAX_MS, playWipe } from "./transitions";

const covering = (): boolean => !!document.querySelector(".ssp-wipe--covering");

describe("wipe hold under cover", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("opens straight after the swap when the swap returns nothing", () => {
    const onCover = vi.fn();
    const onDone = vi.fn();
    playWipe({ kind: "curtain", onCover, onDone });
    vi.advanceTimersByTime(300);
    expect(onCover).toHaveBeenCalledTimes(1);
    expect(covering()).toBe(false);
    vi.advanceTimersByTime(300);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("stays closed until the warm-up settles, then opens", async () => {
    let finish!: () => void;
    const warm = new Promise<void>((r) => (finish = r));
    const onDone = vi.fn();
    playWipe({ kind: "curtain", onCover: () => warm, onDone });
    vi.advanceTimersByTime(300);
    expect(covering()).toBe(true);
    vi.advanceTimersByTime(200);
    expect(covering()).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(covering()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("opens after the cap when the warm-up never settles", async () => {
    const onDone = vi.fn();
    playWipe({ kind: "curtain", onCover: () => new Promise(() => undefined), onDone });
    await vi.advanceTimersByTimeAsync(300 + COVER_HOLD_MAX_MS - 50);
    expect(covering()).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(covering()).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
