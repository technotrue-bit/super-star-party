import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Every minigame's how-to names its control, so a first-time player knows what
 * to press. The playtest (tools/smoke-play.mjs) checks the same words on the
 * how-to card of each game it plays; it plays a random seed, so a game whose
 * how-to misses them fails only some runs. This test reads every game's
 * `howTo:` text from its source (loading the games needs a real canvas).
 */
const CONTROL_WORDS = /tap|drag|hold|swipe|spin|draw/i;
const DIR = join(__dirname);

function howTos(game: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(join(DIR, game))) {
    if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
    const src = readFileSync(join(DIR, game, f), "utf8");
    for (const m of src.matchAll(/howTo:\s*(["'`])((?:\\.|(?!\1).)*)\1/g)) out.push(m[2]);
  }
  return out;
}

describe("minigame how-to text", () => {
  const games = readdirSync(DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  it("finds every game's how-to", () => {
    expect(games.length).toBeGreaterThanOrEqual(17);
    for (const g of games) expect(howTos(g).length, g).toBeGreaterThan(0);
  });

  it("every how-to names a control", () => {
    const missing = games.flatMap((g) => howTos(g).filter((t) => !CONTROL_WORDS.test(t)).map((t) => `${g}: ${t}`));
    expect(missing).toEqual([]);
  });
});
