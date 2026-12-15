// Probe: how smooth the menus feel on a phone, from the title to the board.
//
// Walks the real party path with taps, on an iPhone-sized screen with the CPU
// slowed down like a phone's: PLAY → Party → swap heroes → Next → browse the
// boards → Next → PLAY! → the board. For each step it reports:
//   - wait:  ms from the tap until the next screen is open (the wipe has finished)
//   - worst: the longest single piece of main-thread work (a freeze) in the step
//   - frozen: total main-thread time spent in pieces over 50 ms (what a player feels as lag)
//   - gap:   the longest time between two frames
// It only measures; it fails only when the path breaks (a page error or a screen
// that never opens). Compare two builds by running it on each.
//
//   SSP_URL=http://127.0.0.1:4173 node tools/probe-menu-smoothness.mjs
//   env: SSP_LABEL=name  SSP_CPU=4 (CPU slow-down)  SSP_DRAW=0|1 (draw frames; 1 by default)
//        SSP_JSON=file (also write the numbers as JSON)
import { launch } from "./lib/browser.mjs";
import fs from "node:fs";

const BASE = (process.env.SSP_URL ?? "http://127.0.0.1:5177").replace(/\/$/, "");
const LABEL = process.env.SSP_LABEL ?? BASE;
const CPU = Number(process.env.SSP_CPU ?? 4);
const DRAW = process.env.SSP_DRAW !== "0";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.7 Mobile/15E148 Safari/604.1";

const browser = await launch({ args: ["--disable-dev-shm-usage", "--disable-gpu", "--enable-unsafe-swiftshader"] });
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  userAgent: UA,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
});
const page = await ctx.newPage();
const errors = [];
let markTotals = {};
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));

// Long tasks and frame gaps, recorded from the first script on.
await page.addInitScript(() => {
  const rec = { tasks: [], gaps: [], last: 0 };
  window.__smooth = rec;
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) rec.tasks.push([e.startTime, e.duration]);
    }).observe({ type: "longtask", buffered: true });
  } catch {
    /* no long-task timing in this browser */
  }
  const tick = (t) => {
    if (rec.last) rec.gaps.push([rec.last, t - rec.last]);
    rec.last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const state = () => page.evaluate(() => window.__SSP__.state());
const now = () => page.evaluate(() => performance.now());

async function waitOpen(screen, timeout = 90000) {
  await page.waitForFunction(
    (s) => {
      const st = window.__SSP__?.state?.();
      return !!st && st.screen === s && !st.isWiping;
    },
    screen,
    { timeout },
  );
}

/** Numbers for the window [from, to] (page clock, ms). */
async function measure(from, to) {
  return page.evaluate(
    ([a, b]) => {
      const rec = window.__smooth;
      const tasks = rec.tasks.filter(([s, d]) => s + d >= a && s <= b);
      const gaps = rec.gaps.filter(([s, d]) => s + d >= a && s <= b);
      return {
        worst: Math.round(Math.max(0, ...tasks.map(([, d]) => d))),
        frozen: Math.round(tasks.reduce((sum, [, d]) => sum + d, 0)),
        gap: Math.round(Math.max(0, ...gaps.map(([, d]) => d))),
      };
    },
    [from, to],
  );
}

const rows = [];
async function step(name, act, target, settleMs = 1500) {
  const t0 = await now();
  await act();
  let wait = null;
  if (target) {
    await waitOpen(target);
    wait = Math.round((await now()) - t0);
  }
  await page.waitForTimeout(settleMs);
  const t1 = await now();
  const m = await measure(t0, t1);
  rows.push({ step: name, wait, ...m });
  console.log(
    `  ${name.padEnd(28)} wait ${String(wait ?? "-").padStart(5)}  worst ${String(m.worst).padStart(5)}  frozen ${String(m.frozen).padStart(6)}  gap ${String(m.gap).padStart(5)}`,
  );
}

const tap = (selector) => page.evaluate((sel) => document.querySelector(sel)?.click(), selector);

let failed = false;
try {
  console.log(`menu smoothness — ${LABEL} (CPU x${CPU}, ${DRAW ? "drawing" : "not drawing"})`);
  await page.goto(`${BASE}/?audio=0&fx=off${DRAW ? "" : "&draw=0"}`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => !!window.__SSP__, null, { timeout: 60000 });
  await waitOpen("title");
  // Let the title settle (and load what it loads in the background) before slowing the CPU.
  await page.waitForTimeout(4000);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });

  await step("title → PLAY", () => tap('button[aria-label^="Play"]'), "mode");
  await step("mode → Party", () => tap('[data-ssp-mode="party"]'), "select", 2500);
  await step("Pick a Hero: next hero", () => tap('button[aria-label="Next hero"]'), null, 900);
  await step("Pick a Hero: next hero", () => tap('button[aria-label="Next hero"]'), null, 900);
  await step("Pick a Hero → boards", () => tap(".ssp-sel-start"), "boards", 600);
  // Browse the boards the way a player does: a look at each, a tap, another look.
  for (let i = 0; i < 4; i++) {
    await step("boards: next board", () => tap('button[aria-label="Next board"]'), null, 1200);
  }
  await step("boards → line-up", () => tap(".ssp-bm__next"), "lineup", 1500);
  await step("line-up → board (PLAY!)", () => tap(".ssp-lu__play"), "board", 3000);

  const total = rows.reduce(
    (acc, r) => ({ frozen: acc.frozen + r.frozen, worst: Math.max(acc.worst, r.worst) }),
    { frozen: 0, worst: 0 },
  );
  console.log(`  ${"whole path".padEnd(28)} worst ${String(total.worst).padStart(5)}  frozen ${String(total.frozen).padStart(6)}`);
  rows.push({ step: "whole path", wait: null, worst: total.worst, frozen: total.frozen, gap: null });
  // What the game's own timing marks say the expensive parts cost.
  const marks = await page.evaluate(() => {
    const out = {};
    for (const m of performance.getEntriesByType("measure")) {
      if (!m.name.startsWith("ssp:")) continue;
      const k = (out[m.name] ??= { count: 0, total: 0, max: 0 });
      k.count += 1;
      k.total += m.duration;
      k.max = Math.max(k.max, m.duration);
    }
    return out;
  });
  for (const [name, m] of Object.entries(marks)) {
    console.log(`  ${name.padEnd(28)} x${m.count}  total ${Math.round(m.total)}  max ${Math.round(m.max)}`);
  }
  markTotals = marks;
  const st = await state();
  if (st.screen !== "board") {
    failed = true;
    console.log(`FAIL ended on ${st.screen}, not the board`);
  }
} catch (e) {
  failed = true;
  console.log(`FAIL ${String(e).slice(0, 300)}`);
} finally {
  await browser.close();
}
if (errors.length) {
  failed = true;
  console.log(`FAIL page errors: ${errors.join(" | ")}`);
}
if (process.env.SSP_JSON) fs.writeFileSync(process.env.SSP_JSON, JSON.stringify({ label: LABEL, cpu: CPU, draw: DRAW, rows, marks: markTotals }, null, 2));
process.exit(failed ? 1 : 0);
