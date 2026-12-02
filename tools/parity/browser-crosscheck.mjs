// Cross-check the headless parity goldens against the REAL minigame screen in Chromium.
// Same seed (7), same seats, autoplay, ?fixedstep=1 (every frame = 1/60 s of game time).
// Compares the final ranking with tools/golden/mg-<id>-seed7.json. Diagnostic, not CI:
//   npx vite --port 5270 --strictPort &   then   node tools/parity/browser-crosscheck.mjs [ids...]
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const BASE = process.env.SSP_URL ?? "http://127.0.0.1:5270";
const ALL = ["bumper_balls", "coin_cannon", "push_of_war", "slingshot_summit", "crank_coaster", "drum_solo", "pipe_puzzle", "memory_match", "quick_draw", "pie_flick", "chalk_trails", "cake_dash", "balloon_pop", "coin_grab", "row_rumble"];
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const PAR = Number(process.env.SSP_PAR ?? 1); // parallel pages can catch a dev-server reload

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const rows = [];

async function one(id) {
  const want = JSON.parse(readFileSync(`tools/golden/mg-${id}-seed7.json`, "utf8")).result;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  try {
    await page.goto(`${BASE}/?seed=7&autoplay=1&audio=0&fixedstep=1&minigame=${id}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => !!window.__SSP__, null, { timeout: 60000 });
    await page.evaluate(() => {
      window.__SSP__.seed(7);
      window.__SSP__.startMatch(["pip", "bounce", "glimmer", "tusk"], ["Pip", "Bounce", "Glimmer", "Tusk"]);
    });
    for (let i = 0; i < 100; i++) {
      const known = await page.evaluate((mid) => (window.__SSP__.state().minigameRules?.catalog ?? []).some((m) => m.id === mid), id);
      if (known) break;
      await page.waitForTimeout(300);
    }
    const turn = await page.evaluate(() => window.__SSP__.state().turn ?? null);
    await page.evaluate(() => {
      window.__SSP__.autoplay(true);
      window.__SSP__.goto("minigame");
    });
    const t0 = Date.now();
    let probe = null;
    // Through the START card, splash and countdown, then step the round until finish.
    // Every step is 1/60 s (advance() and ?fixedstep=1 frames alike), as in the harness.
    while (Date.now() - t0 < 300000) {
      probe = await page.evaluate(() => {
        window.__SSP__.advance(30);
        return window.__SSP__.mgProbe();
      });
      if (probe.ranking) break;
      if (probe.phase === "") await page.getByText("START MINI GAME").click({ timeout: 300 }).catch(() => {});
      await page.waitForTimeout(20);
    }
    const got = probe?.ranking ?? null;
    const same = JSON.stringify(got) === JSON.stringify(want.ranking);
    rows.push({ id, turn, browser: got, golden: want.ranking, same, secs: Math.round((Date.now() - t0) / 1000), errors: errors.length });
  } catch (err) {
    rows.push({ id, browser: null, golden: want.ranking, same: false, error: String(err).slice(0, 160) });
  } finally {
    await page.close();
  }
}

const queue = [...ids];
await Promise.all(Array.from({ length: PAR }, async () => {
  while (queue.length) await one(queue.shift());
}));
await browser.close();
rows.sort((a, b) => ALL.indexOf(a.id) - ALL.indexOf(b.id));
for (const r of rows) console.log(JSON.stringify(r));
console.log(`MATCH ${rows.filter((r) => r.same).length}/${rows.length}`);
