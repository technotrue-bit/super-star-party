/**
 * iPhone XS layout probe (WebKit, real taps).
 *
 * Portrait 375×812 and landscape 812×375, DPR 3, hasTouch, isMobile.
 * Fails if a listed control is clipped, covered, or not tappable.
 *
 *   SSP_URL=http://127.0.0.1:5177 node tools/probe-iphone-layout.mjs
 *   SSP_SHOTS=dir   save a PNG per screen / size
 */
import fs from "node:fs";
import { resolve } from "node:path";
import { defaultBase, launchWebkit, waitForServer } from "./lib/browser.mjs";
import {
  assertNoOverlap,
  assertNotCoveredBy,
  assertTappable,
  assertUncovered,
  iphoneXsContext,
  tapControl,
} from "./layout/phone-layout.mjs";

const BASE = defaultBase();
const SHOTS = process.env.SSP_SHOTS ? resolve(process.env.SSP_SHOTS) : "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

let failed = 0;
const lines = [];
const log = (ok, name, extra = "") => {
  const line = `${ok ? "PASS" : "FAIL"} ${name}${extra ? "  " + extra : ""}`;
  lines.push(line);
  console.log(line);
  if (!ok) failed += 1;
};

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function waitWipe(page) {
  await page.waitForFunction(() => !document.querySelector(".ssp-wipe--covering"), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(200);
}

async function boot(page) {
  await page.goto(`${BASE}/?audio=0&draw=0&minigame=push_of_war`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => !!window.__SSP__, null, { timeout: 60000 });
  await waitWipe(page);
}

async function gotoScreen(page, id) {
  await page.evaluate((s) => window.__SSP__.goto(s), id);
  await page.waitForFunction((s) => window.__SSP__?.state?.()?.screen === s, id, { timeout: 20000 });
  await waitWipe(page);
}

async function checkTitleSettings(page, size) {
  await gotoScreen(page, "title");
  await page.waitForTimeout(400);
  await shot(page, `${size}-title`);
  const btn = page.locator(".ssp-title-stage").getByRole("button", { name: /^SETTINGS$/i });
  try {
    await btn.waitFor({ state: "visible", timeout: 15000 });
    await assertUncovered(page, { text: "SETTINGS", within: ".ssp-title-menu" }, `${size} title SETTINGS`);
    await assertNoOverlap(page, ".ssp-title-menu .ssp-title-btn:last-child", ".ssp-title-notice", `${size} SETTINGS vs notice`);
    await tapControl(btn);
    log(true, `${size} title SETTINGS`);
  } catch (e) {
    log(false, `${size} title SETTINGS`, String(e.message || e).slice(0, 240));
    // Still open Settings so CLOSE / packs can be checked on their own.
    await btn.tap({ force: true, timeout: 5000 }).catch(() => {});
  }
}

async function checkSettingsClose(page, size) {
  const close = page.locator(".ssp-title-settings__close");
  try {
    await close.waitFor({ state: "visible", timeout: 8000 });
    await page.waitForTimeout(250);
    await shot(page, `${size}-settings`);
    await assertUncovered(page, ".ssp-title-settings__close", `${size} Settings CLOSE`);
    const packs = page.locator('.ssp-pack-btn[data-ssp-role="rotation"]');
    const n = await packs.count();
    if (n < 3) throw new Error(`expected 3 pack buttons, got ${n}`);
    for (let i = 0; i < n; i++) {
      const pack = packs.nth(i);
      const name = ((await pack.textContent()) || `pack-${i}`).trim();
      await assertUncovered(page, `.ssp-pack-btn[data-ssp-role="rotation"][data-ssp-pack="${await pack.getAttribute("data-ssp-pack")}"]`, `${size} pack ${name}`);
      await assertNotCoveredBy(
        page,
        `.ssp-pack-btn[data-ssp-role="rotation"][data-ssp-pack="${await pack.getAttribute("data-ssp-pack")}"]`,
        ".ssp-title-settings__close",
        `${size} pack ${name} vs CLOSE`,
      );
    }
    await tapControl(close);
    log(true, `${size} Settings CLOSE + pack buttons`);
  } catch (e) {
    log(false, `${size} Settings CLOSE + pack buttons`, String(e.message || e).slice(0, 240));
  }
}

async function checkPickHero(page, size) {
  await gotoScreen(page, "select");
  await page.waitForSelector(".ssp-sel-start", { timeout: 20000 });
  await page.waitForTimeout(500);
  await shot(page, `${size}-select`);
  try {
    await assertUncovered(page, ".ssp-sel-start", `${size} Pick a Hero Next`);
    await assertUncovered(page, ".ssp-sel-roster", `${size} hero grid`);
    const tiles = await page.locator(".ssp-sel-heroTile").count();
    if (tiles < 8) throw new Error(`hero grid only has ${tiles} tiles`);
    const cards = page.locator(".ssp-sel-card");
    const n = await cards.count();
    if (n < 3) throw new Error(`expected 3 rival cards, got ${n}`);
    for (let i = 0; i < n; i++) {
      await assertNotCoveredBy(page, `.ssp-sel-card:nth-child(${i + 1})`, ".ssp-sel-start", `${size} rival ${i + 1}`);
      await assertUncovered(page, `.ssp-sel-card:nth-child(${i + 1})`, `${size} rival ${i + 1}`);
    }
    await assertNotCoveredBy(page, ".ssp-sel-roster", ".ssp-sel-start", `${size} hero grid vs Next`);
    await tapControl(page.locator(".ssp-sel-start"));
    log(true, `${size} Pick a Hero Next + grid + rivals`);
  } catch (e) {
    log(false, `${size} Pick a Hero Next + grid + rivals`, String(e.message || e).slice(0, 240));
  }
}

async function checkFriends(page, size) {
  await gotoScreen(page, "friends");
  await page.waitForSelector(".ssp-friends__card", { timeout: 15000 });
  await page.waitForTimeout(300);
  await shot(page, `${size}-friends`);
  try {
    const back = page.locator(".ssp-friends__card").getByRole("button", { name: /^BACK$/i });
    await assertTappable(page, back, { text: "BACK", within: ".ssp-friends__card" }, `${size} With Friends BACK`);
    await page.waitForFunction(() => window.__SSP__?.state?.()?.screen === "title", null, { timeout: 10000 });
    await gotoScreen(page, "friends");
    await page.waitForSelector('[data-party="create"]', { timeout: 15000 });
    await waitWipe(page);
    await tapControl(page.locator('[data-party="create"]'));
    await page.waitForSelector('[data-party="start"]', { timeout: 10000 });
    await assertUncovered(page, '[data-party="start"]', `${size} START MATCH`);
    log(true, `${size} With Friends BACK + START MATCH`);
  } catch (e) {
    log(false, `${size} With Friends BACK + START MATCH`, String(e.message || e).slice(0, 240));
  }
  await shot(page, `${size}-friends-room`);
}

async function checkMinigameIntro(page, size) {
  try {
    await page.evaluate(() => {
      window.__SSP__.seed(7);
      window.__SSP__.startMatch(["pip", "bounce", "glimmer", "tusk"], ["Pip", "Bounce", "Glimmer", "Tusk"]);
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__SSP__.goto("minigame"));
    await page.waitForSelector("#mg-start-btn", { timeout: 20000 });
    await page.waitForTimeout(200);
    await shot(page, `${size}-minigame-intro`);
    await assertTappable(page, page.locator("#mg-start-btn"), "#mg-start-btn", `${size} START MINI GAME`);
    log(true, `${size} START MINI GAME`);
  } catch (e) {
    log(false, `${size} START MINI GAME`, String(e.message || e).slice(0, 240));
  }
}

const sizes = [
  { id: "portrait", orientation: "portrait" },
  { id: "landscape", orientation: "landscape" },
];

await waitForServer(BASE);
const browser = await launchWebkit();

for (const size of sizes) {
  const ctx = await browser.newContext(iphoneXsContext(size.orientation));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  try {
    await boot(page);
    await checkTitleSettings(page, size.id);
    await checkSettingsClose(page, size.id);
    await checkFriends(page, size.id);
    await checkPickHero(page, size.id);
    await checkMinigameIntro(page, size.id);
  } catch (e) {
    log(false, `${size.id} probe ran`, String(e).slice(0, 300));
  }
  if (errors.length) log(false, `${size.id} page errors`, errors.join(" | "));
  await ctx.close();
}

await browser.close();
console.log(failed ? `\nFAILED (${failed})` : "\nALL PASS");
process.exit(failed ? 1 : 0);
