/**
 * smoke-play.mjs — "does the game work?" answered by playing it.
 *
 * Drives the real UI the way a player does: title -> PLAY -> PARTY -> character
 * select -> NEXT -> board menu -> NEXT -> line-up -> PLAY! -> ROLL! -> then lets
 * a full match autoplay to the finale. Reports what
 * actually happened (screens reached, phases, minigames, errors) rather than
 * trusting any prior claim.
 *
 * Foreground: node tools/smoke-play.mjs
 */
import { launch, waitForServer } from "./lib/browser.mjs";
import fs from "node:fs";

const OUT = "tools/critic/frames/smoke";
fs.mkdirSync(OUT, { recursive: true });

const fxArg = (process.env.SSP_FX ?? "").trim().toLowerCase();
const fxQuery = fxArg === "off" || fxArg === "low" || fxArg === "high" ? `&fx=${fxArg}` : "";
// SSP_SEED pins the match seed (and so the turn order). Unset = random, as before.
const seedArg = (process.env.SSP_SEED ?? "").trim();
const seedQuery = /^\d+$/.test(seedArg) ? `&seed=${seedArg}` : "";
// SSP_BOARD=downtown|carnival|cruise|random plays that board.
const boardQuery = process.env.SSP_BOARD ? `&board=${process.env.SSP_BOARD}` : "";
const BASE = process.env.SSP_URL ?? "http://localhost:5177";

const errors = [];
let page;

// The debug API nests everything under state().match (MatchState) - reading
// `s.players` at the top level returns undefined and made an earlier run of this
// probe claim "token moved: false" when the token had in fact moved.
const state = () =>
  page.evaluate(() => {
    const s = window.__SSP__?.state?.() ?? {};
    const m = s.match ?? {};
    const ps = m.players ?? [];
    return {
      screen: s.screen,
      phase: m.phase,
      round: m.round ?? m.turn ?? m.turnIndex,
      die: (window.__DIE_STATE ?? "n/a"),
      coins: ps.map((p) => p.coins),
      stars: ps.map((p) => p.stars),
      positions: ps.map((p) => p.space),
      current: m.current ?? m.turnOwner ?? null,
      history: (m.minigameHistory ?? m.history ?? []).length,
    };
  });

async function clickText(re, label) {
  const clicked = await page.evaluate(
    ([src, flags]) => {
      const rx = new RegExp(src, flags);
      const cands = Array.from(document.querySelectorAll("button, [role=button], .ssp-btn"));
      const hit = cands.find((b) => rx.test((b.textContent || "").trim()) &&
        b.offsetParent !== null && getComputedStyle(b).pointerEvents !== "none" &&
        parseFloat(getComputedStyle(b).opacity) > 0.5);
      if (hit) { hit.click(); return (hit.textContent || "").trim().slice(0, 24); }
      return null;
    },
    [re.source, re.flags]
  );
  console.log(clicked ? `  clicked "${clicked}" (${label})` : `  !! no clickable match for ${label}`);
  return clicked;
}

/**
 * Wait for a menu click to land on `screen`. Screens load on demand, and a cold
 * dev server on a slow runner can take several seconds to serve one: a fixed
 * pause let the next click hit the old screen's button.
 */
async function waitScreen(screen, ms = 60000) {
  const ok = await page
    .waitForFunction((s) => window.__SSP__?.state?.().screen === s, screen, { timeout: ms, polling: 100 })
    .then(() => true, () => false);
  if (!ok) console.log(`  !! still not on "${screen}" after ${ms / 1000} s`);
  return ok;
}

// CHROMIUM_PATH points Playwright at a Chromium binary when its bundled browser is not installed (as in render-music.mjs).
const b = await launch({ args: [] });
page = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });
page.on("pageerror", (e) => errors.push("PAGEERROR: " + String(e).slice(0, 160)));

console.log("1. boot");
await waitForServer(`${BASE}/`);
await page.goto(`${BASE}/?audio=1&speed=8${fxQuery}${seedQuery}${boardQuery}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
let st = await state();
console.log("   screen:", st.screen, "| canvas:", await page.evaluate(() => {
  const c = document.querySelector("canvas");
  return c ? `${c.width}x${c.height}` : "none";
}), "| effects:", await page.evaluate(() => window.__SSP__?.effectsQuality?.() ?? window.__SSP__?.state?.()?.effectsQuality ?? "n/a"));
await page.screenshot({ path: `${OUT}/01-title.png` });

console.log("2. PLAY -> PARTY ->");
await clickText(/play/i, "PLAY");
await waitScreen("mode");
console.log("   screen:", (await state()).screen);
await clickText(/PARTY/, "PARTY");
await waitScreen("select");
st = await state();
console.log("   screen:", st.screen);
await page.screenshot({ path: `${OUT}/02-selected.png` });

console.log("3. NEXT -> board menu -> NEXT -> line-up -> PLAY! ->");
await clickText(/next/i, "NEXT (hero)");
await waitScreen("boards");
console.log("   screen:", (await state()).screen);
await clickText(/next/i, "NEXT (board)");
await waitScreen("lineup");
console.log("   screen:", (await state()).screen);
await clickText(/^play!$/i, "PLAY!");
// The heroes hop into the screen one by one, then the board loads.
await page.waitForFunction(() => window.__SSP__?.state?.().screen === "board", null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(1200);
st = await state();
console.log("   screen:", st.screen, "| phase:", st.phase, "| coins:", JSON.stringify(st.coins));
await page.screenshot({ path: `${OUT}/03-board.png` });

console.log("4. ROLL! -> (human click)");
let before = st.positions;
// The turn-order ceremony runs on wall-clock timers (~5 s). The ROLL button
// is already drawn and enabled while it plays, but the turn loop ignores a
// press until its dice phase starts. The old check clicked as soon as the
// button looked ready: when a CPU went first a CPU token moved and the run
// passed without a real human roll; when the seed put the human first the
// early click was dropped, the die hovered forever and the run failed.
// Wait for the loop itself - the dice phase on the human (player 0) - then
// click, and check that the human's own token moves. (With the human last, three
// CPU turns come first: over a minute of them on a slow runner.)
let rollReady = "timeout";
try {
  const handle = await page.waitForFunction(() => {
    const m = window.__SSP__?.state?.()?.match ?? {};
    if (m.phase !== "dice" || m.currentPlayer !== 0) return false;
    const btn = Array.from(document.querySelectorAll("button")).find((b) =>
      /^roll!$/i.test((b.textContent || "").trim())
    );
    if (!btn || btn.disabled || btn.offsetParent === null) return false;
    const style = getComputedStyle(btn);
    if (style.display === "none" || style.pointerEvents === "none") return false;
    if (parseFloat(style.opacity) <= 0.5) return false;
    return "ready";
  }, null, { timeout: 180000 });
  rollReady = await handle.jsonValue();
} catch {
  rollReady = "timeout";
}
const turnOrder = await page.evaluate(() => window.__SSP__?.state?.()?.match?.turnOrder ?? []);
before = (await state()).positions;
console.log("   roll ready:", rollReady, "| turn order:", JSON.stringify(turnOrder),
  turnOrder[0] === 0 ? "(human first)" : "(CPU first, waited for the human turn)");
if (rollReady === "ready") await clickText(/^roll!$/i, "ROLL");
let sawDie = "hidden", moved = false;
for (let i = 0; i < 40; i++) {
  const s = await page.evaluate(() => window.__DIE_STATE ?? "n/a");
  if (s !== "hidden" && s !== "n/a") sawDie = s;
  const now = await state();
  if (now.positions[0] !== before[0]) { moved = true; break; } // the human token (player 0)
  await page.waitForTimeout(250);
}
st = await state();
console.log(`   die state seen: ${sawDie} | token moved: ${moved}`);
console.log(`   positions: ${JSON.stringify(before)} -> ${JSON.stringify(st.positions)}`);
await page.screenshot({ path: `${OUT}/04-rolled.png` });

console.log("5. autoplay a full match (speed 8, click START MINI GAME)");
// Steps 1-4 are drawn, as a player sees them. The autoplayed match is played
// without drawing frames (__SSP__.setDrawing): this step checks state and the
// DOM, and on a software-GL runner drawing a whole match at phone size takes
// two to three minutes a turn. Drawing comes back on for the finale shot.
const drawnBefore = await page.evaluate(() => window.__SSP__?.state?.().drawnFrames ?? 0);
await page.evaluate(() => window.__SSP__?.setDrawing?.(false));
await page.evaluate(() => window.__SSP__?.autoplay?.(true));
const seenScreens = new Set();
const seenMinigames = new Set();
const seenPhases = new Set();
const minigames = new Set();
const t0 = Date.now();
let reachedFinale = false;
let lastBalloon = null;
let minigameClicks = 0;
const howtoMisses = [];
// Eight minutes. The twin match needed more than five minutes for nine
// turns on a GitHub runner, and this run still has to reach the finale.
// Together with the twin's nine-minute cap, this fits the 20-minute job.
const MATCH_CAP_MS = 480000;
while (Date.now() - t0 < MATCH_CAP_MS) {
  const startGate = await page.evaluate(() => {
    const btn = document.querySelector("#mg-start-btn");
    if (!btn) return null;
    const how = document.querySelector("[data-mg-howto]");
    const text = (how?.textContent || "").replace(/\s+/g, " ").trim();
    const inView = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      if (parseFloat(style.opacity) === 0) return false;
      return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < window.innerHeight;
    };
    return {
      text,
      howVisible: inView(how),
      btnVisible: inView(btn),
      // The how-to must name the control. The pad games (Fifty, Wave 1) add swipe, spin and draw.
      controls: /tap|drag|hold|swipe|spin|draw/i.test(text),
    };
  });
  if (startGate) {
    if (!startGate.howVisible || !startGate.btnVisible || !startGate.controls) {
      howtoMisses.push(startGate.text.slice(0, 100) || "(missing how-to)");
    }
    await page.evaluate(() => document.querySelector("#mg-start-btn")?.click());
    minigameClicks += 1;
    console.log("  clicked START MINI GAME");
    console.log(`  how-to: ${startGate.text.slice(0, 110)}`);
  }
  const s = await page.evaluate(() => {
    const st = window.__SSP__?.state?.() ?? {};
    const m = st.match ?? {};
    const flow = m.minigameHistory ?? m.history ?? [];
    const last = flow.length ? flow[flow.length - 1] : null;
    return {
      screen: st.screen,
      phase: m.phase,
      round: m.round ?? m.turn,
      mg: (last && (last.id ?? last.minigame ?? last.game)) ?? (st.screen === "minigame" ? m.lastMinigameId ?? null : null),
      coins: (m.players ?? []).map((p) => p.coins),
      stars: (m.players ?? []).map((p) => p.stars),
      starBalloonPos: m.starBalloonPos,
    };
  });
  if (s.screen) seenScreens.add(s.screen);
  if (s.phase) seenPhases.add(s.phase);
  if (s.mg) minigames.add(s.mg);
  if (s.starBalloonPos !== lastBalloon) {
    console.log(`   balloon ${lastBalloon} -> ${s.starBalloonPos} | stars ${JSON.stringify(s.stars)} | coins ${JSON.stringify(s.coins)} | turn ${s.round}`);
    lastBalloon = s.starBalloonPos;
  }
  if (s.screen === "finale") { reachedFinale = true; break; }
  await page.waitForTimeout(400);
}
console.log(`   START MINI GAME clicks: ${minigameClicks}`);
console.log(`   how-to misses: ${howtoMisses.length ? howtoMisses.join(" | ") : "none"}`);
st = await state();
const mins = ((Date.now() - t0) / 60000).toFixed(1);
console.log(`   ran ${mins} min of match time`);
console.log(`   screens visited: ${[...seenScreens].join(", ")}`);
console.log(`   phases seen: ${[...seenPhases].join(", ")}`);
console.log(`   minigames played: ${[...minigames].join(", ") || "(none captured)"}`);
console.log(`   reached finale: ${reachedFinale}`);
console.log(`   coins now: ${JSON.stringify(st.coins)} | stars now: ${JSON.stringify(st.stars)} | round: ${st.round} | phase: ${st.phase}`);
const drawnDuring = (await page.evaluate(() => window.__SSP__?.state?.().drawnFrames ?? 0)) - drawnBefore;
console.log(`   drawing: on for steps 1-4 (${drawnBefore} frames), off for the match (${drawnDuring} one-off frames)`);
await page.evaluate(() => window.__SSP__?.setDrawing?.(true));
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/05-finale.png` });

fs.writeFileSync(`${OUT}/console-errors.txt`, errors.join("\n") || "(none)");
console.log(`\nconsole errors: ${errors.length ? errors.length + " -> " + JSON.stringify(errors.slice(0, 4)) : "none"}`);
const playedBoard = await page.evaluate(() => window.__SSP__?.state?.()?.match?.boardId ?? null);
const wantBoard = process.env.SSP_BOARD === "downtown" ? "downtown" : process.env.SSP_BOARD === "cruise" ? "cruise-ship" : process.env.SSP_BOARD === "carnival" || !process.env.SSP_BOARD ? "fizzy-fairground" : null;
const boardOk = wantBoard === null || playedBoard === wantBoard;
console.log(`board played: ${playedBoard}${wantBoard ? ` (expected ${wantBoard})` : ""}`);
// The music samples (this run has ?audio=1): the format must be Opus, the core set loaded, and no
// instrument may have given up on its recorded sound. A file that is missing or does not decode
// leaves its instrument on the synth stand-in, which sounds fine in a smoke run, so only this check
// can catch it. sets.core must read "ready": an empty failed list alone also holds when nothing loaded.
const samples = await page.evaluate(() => window.__SSP__?.state?.()?.audio?.samples ?? null);
const samplesOk = samples !== null && samples.format === "opus" && samples.sets?.core === "ready" && samples.failed.length === 0;
console.log(`music samples: format ${samples?.format ?? "n/a"} (expected opus) | core ${samples?.sets?.core ?? "n/a"} (expected ready) | failed: ${JSON.stringify(samples?.failed ?? "n/a")} (expected [])`);
const ok = errors.length === 0 && moved && reachedFinale && minigameClicks > 0 && howtoMisses.length === 0 && boardOk && samplesOk;
console.log(ok
  ? "\nVERDICT: the game plays end to end - title -> select -> a human ROLL that moves the token -> a full match -> finale, with zero console errors and every music sample loaded."
  : "\nVERDICT: something in the flow needs attention (see above).");
await b.close();
process.exitCode = ok ? 0 : 1;
