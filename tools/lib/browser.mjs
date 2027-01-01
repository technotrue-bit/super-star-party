// Shared Playwright helpers for tools/*.mjs.
// Resolve this file with fileURLToPath so Windows does not get "/C:/..." paths
// (d3c0082). Callers that spawn sibling scripts should use toolsDir, not
// new URL(import.meta.url).pathname.
import { chromium, webkit } from "@playwright/test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const toolsDir = resolve(HERE, "..");
export const repoRoot = resolve(HERE, "../..");

const DEFAULT_ARGS = ["--disable-dev-shm-usage", "--disable-gpu"];
const DEFAULT_HEROES = ["pip", "bounce", "glimmer", "tusk"];
const DEFAULT_NAMES = ["Pip", "Bounce", "Glimmer", "Tusk"];

export function defaultBase() {
  return (process.env.SSP_URL ?? "http://127.0.0.1:5177").replace(/\/$/, "");
}

/**
 * Launch Chromium once, with CHROMIUM_PATH / SSP_CHROMIUM when set.
 * Default args match the CI probes; pass `args` to replace them.
 */
export async function launch(options = {}) {
  const opts = { ...options };
  const envPath = process.env.CHROMIUM_PATH || process.env.SSP_CHROMIUM;
  if (!opts.executablePath && envPath) opts.executablePath = envPath;
  if (opts.args === undefined) opts.args = DEFAULT_ARGS;
  return chromium.launch(opts);
}

/**
 * Launch WebKit (Safari engine). Same option shape as launch().
 * Used by the iPhone layout probe; Flag Pop can import this too.
 */
export async function launchWebkit(options = {}) {
  const opts = { ...options };
  const envPath = process.env.WEBKIT_PATH || process.env.SSP_WEBKIT;
  if (!opts.executablePath && envPath) opts.executablePath = envPath;
  return webkit.launch(opts);
}

export async function waitForServer(url, ms = 60000) {
  const until = Date.now() + ms;
  let last = "";
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = String(err?.cause?.code ?? err);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`dev server at ${url} was not ready (${last})`);
}

/**
 * Load a URL and wait for the debug API. Optional startMatch / title screen.
 */
export async function boot(page, url, opts = {}) {
  const timeout = opts.timeout ?? 30000;
  const readyTimeout = opts.readyTimeout ?? 20000;
  const retries = opts.retries ?? 1;
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout });
      await page.waitForFunction(() => !!window.__SSP__, null, { timeout: readyTimeout });
      if (opts.screen) {
        await page.waitForFunction(
          (s) => window.__SSP__?.state?.()?.screen === s,
          opts.screen,
          { timeout: opts.screenTimeout ?? timeout },
        );
      }
      if (opts.startMatch) {
        const seed = opts.seed ?? 7;
        const kinds = opts.kinds ?? DEFAULT_HEROES;
        const names = opts.names ?? DEFAULT_NAMES;
        await page.evaluate(
          ([s, k, n]) => {
            window.__SSP__.seed(s);
            window.__SSP__.startMatch(k, n);
          },
          [seed, kinds, names],
        );
      }
      if (opts.waitMs) await page.waitForTimeout(opts.waitMs);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt >= retries) throw lastErr;
    }
  }
}

/** Human dice phase with a still camera (board lively probes). */
export async function settle(page, { timeout = 60000, stillFrames = 4, interval = 250 } = {}) {
  let last = null;
  let still = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const st = await page.evaluate(() => {
      const s = window.__SSP__.state();
      const m = s.match ?? {};
      return { phase: m.phase, local: m.currentPlayer === 0, cam: JSON.stringify(s.camera?.pos ?? null) };
    });
    const ready = st.phase === "dice" && st.local && st.cam === last;
    still = ready ? still + 1 : 0;
    last = st.cam;
    if (still >= stillFrames) return true;
    await page.waitForTimeout(interval);
  }
  return false;
}

/**
 * Open a minigame and run splash / countdown / practice until phase === "play".
 * Matches the openRound helpers in the Wave 1 probe-mg-* scripts.
 */
export async function openMinigameRound(browser, id, opts = {}) {
  const fail = opts.fail ?? ((msg) => {
    throw new Error(msg);
  });
  const base = opts.base ?? defaultBase();
  const autoplay = !!opts.autoplay;
  const queryAutoplay = opts.queryAutoplay ?? autoplay;
  const touch = !!opts.touch;
  const startClickTimeout = opts.startClickTimeout ?? 300;
  const ctx = touch
    ? await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
    : await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  if (opts.level) await page.addInitScript((lv) => localStorage.setItem("ssp.cpuLevel", lv), opts.level);
  await page.goto(`${base}/?seed=7&${queryAutoplay ? "autoplay=1&" : ""}audio=0&minigame=${id}`, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  await page.waitForFunction(() => !!window.__SSP__, null, { timeout: 20000 });
  await page.evaluate(() => {
    window.__SSP__.seed(7);
    window.__SSP__.startMatch(["pip", "bounce", "glimmer", "tusk"], ["Pip", "Bounce", "Glimmer", "Tusk"]);
  });
  let known = false;
  for (let i = 0; i < 100 && !known; i++) {
    known = await page.evaluate((gameId) => (window.__SSP__.state().minigameRules?.catalog ?? []).some((m) => m.id === gameId), id);
    if (!known) await page.waitForTimeout(300);
  }
  if (!known) {
    await ctx.close();
    fail("unknown minigame");
  }
  await page.evaluate((auto) => {
    if (auto) window.__SSP__.autoplay(true);
    window.__SSP__.goto("minigame");
  }, autoplay);

  let phase = "";
  for (let i = 0; i < 400 && phase !== "play"; i++) {
    phase = await page.evaluate(() => window.__SSP__.mgProbe().phase);
    if (phase === "play") break;
    if (phase === "") await page.getByText("START MINI GAME").click({ timeout: startClickTimeout }).catch(() => {});
    await page.evaluate(() => window.__SSP__.advance(30));
    await page.waitForTimeout(30);
  }
  if (phase !== "play") fail(`never reached play (phase=${phase || "none"}) level=${opts.level ?? "normal"}`);
  return { page, ctx, errors };
}
