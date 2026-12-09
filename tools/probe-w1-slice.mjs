// W1 exit gate probe (Kits on a slice, Task 9).
//
//   node tools/probe-w1-slice.mjs [--base http://127.0.0.1:5177] [--baseline http://127.0.0.1:5178]
//
// --baseline is the W0 build (3ba5ad2) served from its own worktree. Four parts:
//   1. A/B captures, seed 7, flags as shipped ("on") vs
//      ?feel=0&shake=0&hitstop=0&audioMix=0&reverb=0&voiceLimit=0 ("off"):
//      dice land, the star ceremony at t=0.3 s, the blue-space coin gain, and a
//      Cake Dash jump, into tools/out/w1/<beat>-on.png and -off.png. The board
//      beats are natural, not staged: seed 7 under autoplay plays all three in
//      its first turn.
//   2. Turn time: a 4-CPU match (no autoplay, speed 1, ?fixedstep=1 so game
//      time is frame-exact). A turn runs announce to announce: turn:start to
//      the next turn:start, or to phase:minigame for the round's last turn
//      (minigame:start waits on a START MINI GAME press that no CPU makes).
//      The mean of turns 2-4 with flags on minus off must be <= 0.5 s.
//   3. Perf: __SSP__.perf() on the idle overview at a fixed game time (fixed
//      step, SETTLE_FRAMES in: the opening flyover has settled and both builds
//      frame the same view, as draw calls follow the camera), flags on and
//      off, and the same on the baseline. Draw calls <= baseline + 2 and
//      triangles <= baseline x 1.02 (medians of 5 reads). Headless fps is
//      reported, not gated.
//   4. Summary: JSON to stdout and tools/out/w1/summary.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { launch, repoRoot } from "./lib/browser.mjs";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return (i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt).replace(/\/$/, "");
};
const BASE = arg("--base", "http://127.0.0.1:5177");
const BASELINE = arg("--baseline", "http://127.0.0.1:5178");
const OUT = resolve(repoRoot, "tools/out/w1");
const OFF = "&feel=0&shake=0&hitstop=0&audioMix=0&reverb=0&voiceLimit=0";
const VARIANTS = [
  ["on", ""],
  ["off", OFF],
];
const HEROES = ["pip", "bounce", "glimmer", "tusk"];
const NAMES = ["Pip", "Bounce", "Glimmer", "Tusk"];
const BUDGET_S = 0.5;
const TURN_CAP_MS = 60 * 60 * 1000;
const SETTLE_FRAMES = 3600;
mkdirSync(OUT, { recursive: true });

const fails = [];
const check = (ok, msg) => {
  console.error(`${ok ? "  ok  " : "  FAIL"} ${msg}`);
  if (!ok) fails.push(msg);
};

/** Wait `n` rendered frames (with ?fixedstep=1, n/60 s of game time). */
const frames = (page, n) =>
  page.evaluate(
    (k) =>
      new Promise((done) => {
        let i = 0;
        const f = () => (++i >= k ? done() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

const rollVisible = () =>
  [...document.querySelectorAll("button")].some(
    (b) => /ROLL/.test(b.textContent ?? "") && b.getBoundingClientRect().width > 0 && getComputedStyle(b).display !== "none" && !b.disabled,
  );

/** Record every feel moment (name -> first feel-clock t) on every frame; moments() is a 64-entry ring. */
async function watchMoments(page) {
  await page.evaluate(() => {
    const first = new Map();
    const order = [];
    const tick = () => {
      for (const m of window.__SSP__.moments()) {
        const k = `${m.name}@${m.t}`;
        if (!first.has(k)) {
          first.set(k, m);
          order.push(m);
        }
      }
      requestAnimationFrame(tick);
    };
    window.__W1 = order;
    requestAnimationFrame(tick);
  });
}

/** Resolves on the first frame a moment named `name` is seen (after `afterName`, when given). */
const waitMoment = (page, name, afterName = null, timeout = 240000) =>
  page.waitForFunction(
    ([n, after]) => {
      const o = window.__W1 ?? [];
      const from = after ? o.findIndex((m) => m.name === after) : 0;
      return from >= 0 && o.slice(from).some((m) => m.name === n);
    },
    [name, afterName],
    { polling: "raf", timeout },
  );

async function newPage(browser, viewport) {
  const page = await (await browser.newContext({ viewport })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  return { page, errors };
}

/* ---------------- 1. A/B captures ---------------- */

/**
 * One natural board run per variant: seed 7 under autoplay, unstaged. On this
 * seed the first turn (player 1) holds all three board beats in order: the
 * dice land, the star purchase, then a blue space. Autoplay turns hit-stop off
 * (kitGates), so these stills show shake, particles and the ceremony, not the freeze.
 */
async function boardRun(browser, tag, extra) {
  const { page, errors } = await newPage(browser, { width: 960, height: 540 });
  await page.goto(`${BASE}/?seed=7&screen=board&autoplay=1&audio=0&fixedstep=1${extra}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__SSP__?.state?.().match?.players?.length === 4, null, { timeout: 120000 });
  await watchMoments(page);
  // Should a minigame come first on some future seed, let it start (autoplay plays it).
  await page.evaluate(() => setInterval(() => document.querySelector("#mg-start-btn")?.click(), 1000));
  const shots = [];
  await waitMoment(page, "dice.land", null, 600000);
  await page.screenshot({ path: `${OUT}/dice-land-${tag}.png` });
  shots.push(`dice-land-${tag}.png`);
  await waitMoment(page, "star.get", null, 600000);
  await frames(page, 15); // star.get fires at ceremony t=0.05; +0.25 s
  await page.screenshot({ path: `${OUT}/star-ceremony-${tag}.png` });
  shots.push(`star-ceremony-${tag}.png`);
  await waitMoment(page, "coin.gain", "land.blue", 600000);
  await page.screenshot({ path: `${OUT}/coin-gain-${tag}.png` });
  shots.push(`coin-gain-${tag}.png`);
  const seen = await page.evaluate(() => window.__W1.map((m) => ({ name: m.name, channels: m.channels })));
  await page.context().close();
  return { shots, seen, errors };
}

async function cakeJump(browser, tag, extra) {
  const { page, errors } = await newPage(browser, { width: 390, height: 844 });
  await page.goto(`${BASE}/?seed=7&audio=0&fixedstep=1&minigame=cake_dash${extra}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!window.__SSP__?.startMatch, null, { timeout: 30000 });
  await page.evaluate(([h, n]) => {
    window.__SSP__.seed(7);
    window.__SSP__.startMatch(h, n);
  }, [HEROES, NAMES]);
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__SSP__.goto("minigame"));
  const t0 = Date.now();
  let phase = "";
  while (Date.now() - t0 < 300000) {
    phase = await page.evaluate(() => window.__SSP__.mgProbe().phase);
    if (phase === "play") break;
    if (phase === "vs-splash") await page.keyboard.press("Space");
    else if (phase === "") await page.getByText("START MINI GAME").click({ timeout: 500 }).catch(() => {});
    await page.waitForTimeout(150);
  }
  if (phase !== "play") throw new Error(`cake_dash ${tag}: never reached play (phase=${phase || "none"})`);
  await watchMoments(page);
  await page.keyboard.press("Space"); // the human's jump comes first: the hurdles are further on
  await waitMoment(page, "mg.jump", null, 60000);
  await frames(page, 6); // 0.1 s into the jump: take-off dust and the rising pose
  await page.screenshot({ path: `${OUT}/cake-jump-${tag}.png` });
  await page.context().close();
  return { shots: [`cake-jump-${tag}.png`], errors };
}

/* ---------------- 2. Turn time ---------------- */

async function turnTime(browser, tag, extra) {
  const { page, errors } = await newPage(browser, { width: 320, height: 180 });
  await page.goto(`${BASE}/?seed=7&audio=0&fixedstep=1${extra}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!window.__SSP__?.startMatch, null, { timeout: 30000 });
  await page.evaluate(([h, n]) => {
    window.__SSP__.seed(7);
    window.__SSP__.startMatch(h, n, ["cpu", "cpu", "cpu", "cpu"]);
  }, [HEROES, NAMES]);
  await watchMoments(page);
  const t0 = Date.now();
  let marks = [];
  while (Date.now() - t0 < TURN_CAP_MS) {
    await page.waitForTimeout(3000);
    marks = await page.evaluate(() => window.__SSP__.phaseLog().filter((m) => m.event === "turn:start" || m.event === "phase:minigame"));
    if (marks.filter((m) => m.event === "turn:start").length >= 4 && marks.some((m) => m.event === "phase:minigame")) break;
  }
  const starts = marks.filter((m) => m.event === "turn:start");
  const turns = [];
  for (let i = 1; i <= 3 && i < starts.length; i++) {
    const at = marks.indexOf(starts[i]);
    const end = marks[at + 1];
    if (end) turns.push({ turn: i + 1, player: starts[i].player, s: +(end.t - starts[i].t).toFixed(3) });
  }
  const stars = await page.evaluate(() => window.__W1.filter((m) => m.name === "star.get").length);
  await page.context().close();
  const mean = turns.length ? turns.reduce((a, b) => a + b.s, 0) / turns.length : NaN;
  return { turns, mean: +mean.toFixed(3), stars, wallMs: Date.now() - t0, errors };
}

/* ---------------- 3. Perf ---------------- */

async function perfIdle(browser, base, extra) {
  const { page, errors } = await newPage(browser, { width: 960, height: 540 });
  await page.goto(`${base}/?seed=7&screen=board&audio=0&fixedstep=1${extra}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!window.__SSP__?.perf, null, { timeout: 120000 });
  // Draw calls follow the camera, and the opening flyover moves it for about a minute: read at a
  // fixed game time (fixed step, so frame-exact under any CPU load) where both builds frame alike.
  await frames(page, SETTLE_FRAMES);
  const reads = [];
  for (let i = 0; i < 5; i++) {
    reads.push(await page.evaluate(() => ({ ...window.__SSP__.perf(), cam: window.__SSP__.state().camera?.pos })));
    await frames(page, 15);
  }
  await page.context().close();
  const med = (k) => reads.map((r) => r[k]).sort((a, b) => a - b)[2];
  return { calls: med("calls"), triangles: med("triangles"), fps: med("fps"), avgMs: med("avgMs"), cam: reads[2].cam, errors };
}

/* ---------------- run ---------------- */

const browser = await launch();
const summary = { base: BASE, baseline: BASELINE, ab: {}, turnTime: {}, perf: {}, errors: [] };
try {
  for (const [tag, extra] of VARIANTS) {
    const board = await boardRun(browser, tag, extra);
    const cake = await cakeJump(browser, tag, extra);
    summary.ab[tag] = { shots: [...board.shots, ...cake.shots] };
    summary.errors.push(...board.errors, ...cake.errors);
    const big = board.seen.filter((m) => ["dice.land", "coin.gain", "star.get"].includes(m.name) || m.name.startsWith("land."));
    if (tag === "on") {
      const flat = big.filter((m) => !m.channels.includes("sfx") || m.channels.length < 2);
      check(big.length > 0 && flat.length === 0, `on: every captured big beat has sound and picture (${big.length}${flat.length ? `; flat: ${flat.map((m) => m.name)}` : ""})`);
    } else {
      check(big.every((m) => m.channels.join() === "sfx"), `off: every captured big beat is its sound only (${big.length})`);
    }
  }
  check(summary.ab.on.shots.length === 4 && summary.ab.off.shots.length === 4, "A/B: 4 beats captured on and off");

  // Turn time and perf run after the captures, side by side: both are frame-exact (fixed step), so
  // sharing the CPU cannot skew them, but they starve the capture pages (a Cake Dash splash never ends).
  const perfRun = (async () => [await perfIdle(browser, BASE, ""), await perfIdle(browser, BASE, OFF), await perfIdle(browser, BASELINE, "")])();
  perfRun.catch(() => {}); // awaited below; this only keeps an early turn-time failure from orphaning it
  const [ton, toff] = await Promise.all(VARIANTS.map(([tag, extra]) => turnTime(browser, tag, extra)));
  summary.turnTime = { on: ton, off: toff, delta: +(ton.mean - toff.mean).toFixed(3), budget: BUDGET_S };
  summary.errors.push(...ton.errors, ...toff.errors);
  check(ton.turns.length === 3 && toff.turns.length === 3, `turn time: turns 2-4 measured (on ${ton.turns.length}, off ${toff.turns.length})`);
  check(ton.mean - toff.mean <= BUDGET_S, `turn time: on ${ton.mean} s - off ${toff.mean} s = ${summary.turnTime.delta} s <= ${BUDGET_S} s`);

  const [pOn, pOff, pBase] = await perfRun;
  summary.perf = { on: pOn, off: pOff, baseline: pBase };
  summary.errors.push(...pOn.errors, ...pOff.errors, ...pBase.errors);
  check(pOn.calls <= pBase.calls + 2, `perf: draw calls on ${pOn.calls} <= baseline ${pBase.calls} + 2`);
  check(pOn.triangles <= pBase.triangles * 1.02, `perf: triangles on ${pOn.triangles} <= baseline ${pBase.triangles} x 1.02`);
  console.error(`       perf: fps on ${pOn.fps} / off ${pOff.fps} / baseline ${pBase.fps} (headless, reported only); calls off ${pOff.calls}; camera on ${pOn.cam} / baseline ${pBase.cam}`);

  check(summary.errors.length === 0, `zero page errors${summary.errors.length ? ` (${summary.errors.slice(0, 3).join(" | ")})` : ""}`);
} catch (e) {
  fails.push(String(e));
  console.error("  FAIL", String(e));
} finally {
  await browser.close();
}
summary.fails = fails;
summary.pass = fails.length === 0;
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
process.exit(fails.length ? 1 : 0);
