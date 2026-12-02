// Probe (engine split S3): CONTROL LAB in the isolated runtime, `?mgIsolate=1`.
//   1. The MINI GAME TIME card is up and the sandboxed iframe is already mounted, hidden (preload).
//   2. START -> VS splash (board DOM, the loading screen) -> the iframe is shown, the board renderer
//      is paused (world.paused, canvas 1x1), the runtime runs its own 3-2-1-GO, then play.
//   3. Keyboard input reaches the game inside the iframe: Space held ~800 ms -> hold:1:0.00, hold:0:0.8x.
//   4. After 30 s the runtime posts a validated result; the iframe is removed, the board renderer is back
//      at full size, and the board's own results beat runs with ranking [0, 1, 2, 3], then home.
//   5. Default path (same URL without mgIsolate): no iframe is ever created and the lab reaches play in-page.
// Screenshots to $SSP_SHOTS (default ./shots-mg-isolate). PASS/FAIL lines; exit 1 on any fail.
// Env: SSP_URL (default http://127.0.0.1:5177/), SSP_PAD (default hold).
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

const BASE = (process.env.SSP_URL ?? "http://127.0.0.1:5177/").replace(/\/?$/, "/");
const SHOTS = process.env.SSP_SHOTS ?? "shots-mg-isolate";
const TAG = process.env.SSP_VIEW === "phone" ? "phone-" : "";
const PAD = process.env.SSP_PAD ?? "hold";
const PHONE = process.env.SSP_VIEW === "phone";
const VIEW = PHONE ? { width: 390, height: 844 } : { width: 1280, height: 720 };
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
let failed = false;
const pass = (m) => console.log(`PASS ${m}`);
const fail = (m) => {
  failed = true;
  console.log(`FAIL ${m}`);
};
const shot = async (page, name) => {
  const p = path.join(SHOTS, `${TAG}${name}.png`);
  await page.screenshot({ path: p });
  console.log(`  shot ${p}`);
};

async function boot(iso) {
  const page = await browser.newPage(PHONE ? { viewport: VIEW, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: VIEW });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  // Vercel Web Analytics only exists on Vercel; a local `vite preview` 404s it.
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().includes("/_vercel/")) errors.push(`http ${r.status()}: ${r.url()}`);
  });
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  const url = `${BASE}?seed=7&audio=0&minigame=control_lab&pad=${PAD}${iso ? "&mgIsolate=1" : ""}`;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForFunction(() => !!window.__SSP__, null, { timeout: 30000 });
  await page.evaluate(() => {
    window.__SSP__.seed(7);
    window.__SSP__.startMatch(["pip", "bounce", "glimmer", "tusk"], ["Pip", "Bounce", "Glimmer", "Tusk"]);
  });
  await page.waitForTimeout(700);
  return { page, errors };
}

const boardPhase = (page) => page.evaluate(() => window.__SSP__.mgProbe().phase);
const mgFrame = (page) => page.frames().find((f) => f.url().includes("/mg/index.html"));

async function waitFor(fn, ms, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

// ---------------- isolated path ----------------
{
  const { page, errors } = await boot(true);
  try {
    await page.evaluate(() => window.__SSP__.goto("minigame"));
    await page.getByText("START MINI GAME").waitFor({ timeout: 20000 });
    // 1. preload behind the card
    const pre = await waitFor(
      () => page.evaluate(() => {
        const f = document.querySelector("iframe[data-mg-isolate='control_lab']");
        return f ? { vis: f.style.visibility, sandbox: f.getAttribute("sandbox"), src: f.getAttribute("src") } : null;
      }),
      5000,
      "preloaded iframe",
    );
    if (pre.vis === "hidden" && pre.sandbox === "allow-scripts allow-same-origin" && /mg\/index\.html\?b=.+&mg=control_lab/.test(pre.src)) pass(`preload: hidden sandboxed iframe mounted while the card is up (${pre.src})`);
    else fail(`preload: ${JSON.stringify(pre)}`);
    await waitFor(() => mgFrame(page)?.evaluate(() => !!window.__MG__), 15000, "runtime page booted");
    await shot(page, "1-card-with-preload");

    // 2. START -> VS splash -> isolated
    await page.getByText("START MINI GAME").click();
    await waitFor(async () => (await boardPhase(page)) === "vs-splash", 15000, "VS splash");
    await page.waitForTimeout(450);
    await shot(page, "2-vs-splash");
    await waitFor(async () => (await boardPhase(page)) === "isolated", 15000, "isolated phase");
    const host = await page.evaluate(() => {
      const f = document.querySelector("iframe[data-mg-isolate]");
      const c = document.querySelector("#app canvas");
      return { vis: f?.style.visibility, paused: window.__SSP_ISO__?.boardPaused, cw: c?.width, ch: c?.height };
    });
    if (host.vis === "visible" && host.paused && host.cw <= 3 && host.ch <= 3) pass(`board paused (canvas 1x1 CSS px = ${host.cw}x${host.ch} device px, context kept) and iframe shown`);
    else fail(`board/iframe state while isolated: ${JSON.stringify(host)}`);
    const fr = mgFrame(page);
    await waitFor(() => fr.evaluate(() => window.__MG__.state === "running" && window.__MG__.tick > 20), 10000, "runtime running");
    await shot(page, "3-countdown-in-iframe");
    await waitFor(() => fr.evaluate(() => window.__MG__.phase === "play"), 10000, "play");
    const ready = await page.evaluate(() => window.__SSP_ISO__.ready);
    if (ready) pass("runtime sent ready for control_lab after setup");
    else fail("no ready{id} from the runtime");

    // 3. input inside the iframe
    if (PAD === "hold") {
      await page.keyboard.down("Space");
      await page.waitForTimeout(800);
      await page.keyboard.up("Space");
      await page.waitForTimeout(300);
      const inputs = await fr.evaluate(() => [...window.__MG__.inputs]);
      if (inputs.length === 2 && inputs[0] === "hold:1:0.00" && /^hold:0:(0\.[5-9]\d|1\.[0-2]\d)$/.test(inputs[1])) pass(`keyboard hold reached the game in the iframe: ${JSON.stringify(inputs)}`);
      else fail(`hold inputs ${JSON.stringify(inputs)}`);
    }
    await shot(page, "4-play-in-iframe");

    // 4. result -> board results
    await waitFor(async () => (await boardPhase(page)) === "results", 45000, "board results");
    const after = await page.evaluate(() => ({
      iframe: !!document.querySelector("iframe[data-mg-isolate]"),
      paused: window.__SSP_ISO__.boardPaused,
      cw: document.querySelector("#app canvas")?.width,
      ranking: window.__SSP__.mgProbe().ranking,
      result: window.__SSP_ISO__.result,
      sfx: window.__SSP_ISO__.sfx,
      music: window.__SSP_ISO__.music,
    }));
    if (!after.iframe && !after.paused && after.cw > 1) pass(`iframe removed, board renderer resumed (canvas ${after.cw}px wide)`);
    else fail(`after result: ${JSON.stringify({ iframe: after.iframe, paused: after.paused, cw: after.cw })}`);
    if (JSON.stringify(after.ranking) === "[0,1,2,3]" && after.result?.roundId && /^[0-9a-f]{8}$/.test(after.result.simHash)) pass(`result validated: ranking ${JSON.stringify(after.ranking)}, roundId ${after.result.roundId}, endTick ${after.result.endTick}, simHash ${after.result.simHash}, forced ${after.result.forced ?? false}`);
    else fail(`result ${JSON.stringify(after.result)} ranking ${JSON.stringify(after.ranking)}`);
    if (after.sfx.filter((n) => n === "minigame.count").length === 3 && after.sfx.includes("minigame.go") && after.music.includes("minigame_a")) pass(`sfx/music proxied to the board: ${after.sfx.join(",")} / ${after.music.join(",")}`);
    else fail(`sfx ${JSON.stringify(after.sfx)} music ${JSON.stringify(after.music)}`);
    await page.waitForTimeout(1500);
    await shot(page, "5-board-results-after-iframe");
    await waitFor(async () => (await boardPhase(page)) === "", 30000, "back home");
    pass("round left the minigame screen");
    if (errors.length) fail(`page errors: ${JSON.stringify(errors.slice(0, 5))}`);
    else pass("no page errors (isolated)");
  } catch (e) {
    fail(`isolated: ${e.message}`);
    await shot(page, "x-isolated-fail").catch(() => {});
  }
  await page.close();
}

// ---------------- default path (no flag) ----------------
{
  const { page, errors } = await boot(false);
  try {
    await page.evaluate(() => window.__SSP__.goto("minigame"));
    await page.getByText("START MINI GAME").waitFor({ timeout: 20000 });
    await page.getByText("START MINI GAME").click();
    let phase = "";
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      phase = await boardPhase(page);
      if (phase === "play") break;
      if (phase === "vs-splash") await page.keyboard.press("Space");
      await page.waitForTimeout(150);
    }
    const iframes = await page.evaluate(() => document.querySelectorAll("iframe").length);
    const iso = await page.evaluate(() => typeof window.__SSP_ISO__);
    if (phase === "play" && iframes === 0 && iso === "undefined") pass("default path: in-page control_lab reaches play, no iframe, no host");
    else fail(`default path: phase ${phase}, iframes ${iframes}, __SSP_ISO__ ${iso}`);
    await shot(page, "6-default-path-in-page");
    if (errors.length) fail(`page errors (default): ${JSON.stringify(errors.slice(0, 5))}`);
  } catch (e) {
    fail(`default: ${e.message}`);
  }
  await page.close();
}

await browser.close();
console.log(failed ? "FAIL probe-mg-isolate" : "PASS probe-mg-isolate");
process.exit(failed ? 1 : 0);
