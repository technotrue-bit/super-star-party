// Feel-kit probe (W1 Task 4): the board turn's big beats go through moment().
//
//   node tools/probe-feel.mjs        (SSP_URL to point at another server; SSP_ROUNDS, default 2)
//
// Plays seed 7 with autoplay for two rounds, twice: once as shipped and once
// with ?feel=0. Checks:
//   - coin gain/lose moments fired on the board
//   - every coin.gain, coin.lose, dice.land and land.* moment had sound AND a
//     picture channel (particles, flash, trauma, reaction, impact frame, hit-stop)
//   - the rng turn log is identical with the feel kit on and off (presentation
//     never draws from the match generator)
//   - zero page errors
import { launch } from "./lib/browser.mjs";

const BASE = (process.env.SSP_URL ?? "http://127.0.0.1:5177").replace(/\/$/, "");
const ROUNDS = Number(process.env.SSP_ROUNDS ?? 2);
const CAP_MS = 600000;
const PICTURE = ["particles", "flash", "trauma", "react", "impactFrame", "hitstop"];
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
  if (!ok) fails.push(msg);
};

async function play(browser, extra) {
  const url = `${BASE}/?seed=7&screen=board&autoplay=1&audio=0&speed=4${extra}`;
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__SSP__?.state && window.__SSP__?.moments, null, { timeout: 60000 });
  // moments() is a 64-entry ring: sample it every frame so a long round loses nothing.
  await page.evaluate(() => {
    const seen = new Map();
    const tick = () => {
      for (const m of window.__SSP__.moments()) seen.set(`${m.name}@${m.t}`, m);
      requestAnimationFrame(tick);
    };
    window.__FEEL = seen;
    requestAnimationFrame(tick);
  });
  const t0 = Date.now();
  let turn = 0;
  while (Date.now() - t0 < CAP_MS) {
    await page.evaluate(() => document.querySelector("#mg-start-btn")?.click());
    turn = await page.evaluate(() => window.__SSP__.state().match.turn);
    if (turn > ROUNDS) break;
    if ((await page.evaluate(() => window.__SSP__.state().screen)) === "finale") break;
    await page.waitForTimeout(150);
  }
  const moments = await page.evaluate(() => [...window.__FEEL.values()]);
  const marks = (await page.evaluate(() => window.__SSP__.rngTurnLog())).filter((m) => m.turn <= ROUNDS);
  await page.context().close();
  return { url, moments, marks, errors, turn, ms: Date.now() - t0 };
}

const browser = await launch();
try {
  const on = await play(browser, "");
  console.log(`feel on:  ${on.moments.length} moments over ${on.turn - 1} rounds in ${on.ms} ms`);
  const off = await play(browser, "&feel=0");
  console.log(`feel off: ${off.moments.length} moments over ${off.turn - 1} rounds in ${off.ms} ms`);

  check(on.turn > ROUNDS, `played ${ROUNDS} rounds with the feel kit on`);
  check(off.turn > ROUNDS, `played ${ROUNDS} rounds with the feel kit off`);
  const count = (name) => on.moments.filter((m) => m.name === name).length;
  const names = [...new Set(on.moments.map((m) => m.name))].sort();
  console.log(`       names: ${names.map((n) => `${n}×${count(n)}`).join(" ")}`);
  check(count("coin.gain") + count("coin.lose") > 0, "coin gain/lose moments fired on the board");
  check(count("dice.hit") > 0 && count("dice.land") > 0, "dice hit and land moments fired");
  check(count("hop") + count("hop.float") + count("hop.pip") > 0, "hop moments fired");
  check(on.moments.some((m) => m.name.startsWith("land.")), "landing moments fired");

  const big = on.moments.filter((m) => ["coin.gain", "coin.lose", "dice.land"].includes(m.name) || m.name.startsWith("land."));
  const flat = big.filter((m) => !m.channels.includes("sfx") || !m.channels.some((c) => PICTURE.includes(c)));
  check(flat.length === 0, `every coin, dice-land and landing moment has sound and picture (${big.length} checked${flat.length ? `; flat: ${flat.map((m) => m.name).join(",")}` : ""})`);
  check(off.moments.every((m) => m.channels.join() === "sfx" || m.channels.length === 0), "with ?feel=0 a moment is its sound only");

  const a = JSON.stringify(on.marks);
  const b = JSON.stringify(off.marks);
  check(on.marks.length > 0 && a === b, `rng turn log identical with feel on and off (${on.marks.length} marks)`);
  if (a !== b) {
    const i = on.marks.findIndex((m, k) => JSON.stringify(m) !== JSON.stringify(off.marks[k]));
    console.log("       first diff", JSON.stringify(on.marks[i]), "vs", JSON.stringify(off.marks[i]));
  }
  check(on.errors.length === 0 && off.errors.length === 0, `zero page errors (${[...on.errors, ...off.errors].join(" | ")})`);
} finally {
  await browser.close();
}
console.log(fails.length ? `\nFAIL: ${fails.length} check(s)` : "\nPASS");
process.exit(fails.length ? 1 : 0);
