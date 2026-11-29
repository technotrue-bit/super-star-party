import { beforeEach, describe, expect, it } from "vitest";
import { reportReady, resetReadyForTest, scriptsWereCached } from "./ready";

const entry = (name: string, transferSize: number) => ({ name, transferSize }) as PerformanceResourceTiming;

describe("reportReady", () => {
  beforeEach(resetReadyForTest);

  it("tells the framing page once, with a rounded time", () => {
    const posted: { msg: unknown; target: string }[] = [];
    const parent = { postMessage: (msg: unknown, target: string) => void posted.push({ msg, target }) };
    expect(reportReady("super-star-party", parent, 1234.6)).toBe(true);
    expect(reportReady("super-star-party", parent, 2000)).toBe(false);
    expect(posted).toHaveLength(1);
    expect(posted[0].target).toBe("*");
    expect(posted[0].msg).toMatchObject({ type: "tag:game-ready", game: "super-star-party", v: 1, ms: 1235 });
  });

  it("sends nothing when the game is not framed", () => {
    expect(reportReady("super-star-party", null, 10)).toBe(false);
  });

  it("calls scripts cached only when none of them sent real bytes", () => {
    expect(scriptsWereCached([entry("https://x/assets/a.js", 0), entry("https://x/assets/b.js", 300)])).toBe(true);
    expect(scriptsWereCached([entry("https://x/assets/a.js", 0), entry("https://x/assets/b.js", 52000)])).toBe(false);
    expect(scriptsWereCached([])).toBe(false);
  });
});
