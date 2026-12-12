// Probe: the board camera while a match plays (autoplay, no drawing).
//
// Samples the camera every frame for a few turns and checks the moves ported
// from main's board camera onto W1's director:
//   - walking never bobs the camera. The match is a Toybox match with low-gravity
//     hops, whose 1.45-unit arc is on the token's height (normal hops arc on the
//     rig only). For each stretch where the director follows a walker with no
//     crane arc running (it lifts on purpose), the camera's up-and-down travel
//     (total height travel minus the net change) stays within BOB_MAX;
//   - the FOV breathes (it is not one fixed value) and never jumps more than
//     FOV_STEP_MAX degrees between frames (a ceremony used to cut it);
//   - no page errors.
// Prints the measurements and PASS/FAIL; exit code 1 on any fail.
//
//   node tools/probe-board-camera.mjs        env: SSP_URL, SSP_BOARD=carnival, SSP_SEED=7, SSP_TURNS=3
import { launch } from "./lib/browser.mjs";

const BASE = (process.env.SSP_URL ?? "http://127.0.0.1:5177").replace(/\/$/, "");
const BOARD = process.env.SSP_BOARD ?? "carnival";
const SEED = Number(process.env.SSP_SEED ?? 7);
const TURNS = Number(process.env.SSP_TURNS ?? 3);
// Measured on carnival seed 7, one turn: 0.100 with ground tracking off, 0.060 with it on.
const BOB_MAX = 0.08;
const FOV_STEP_MAX = 1;

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let failed = false;
const check = (name, ok, detail = "") => {
  if (!ok) failed = true;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
};

try {
  await page.goto(`${BASE}/?board=${BOARD}&seed=${SEED}&screen=board&autoplay=1&audio=0&speed=2&draw=0`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => !!window.__SSP__, null, { timeout: 60000 });
  // Low-gravity hops (dev server: the page's own toybox module instance).
  await page.evaluate(async () => {
    const toy = await import("/src/game/toybox.ts");
    toy.setActiveToybox({ isToyboxMatch: true, lowGravityHops: true });
  });
  await page.waitForFunction(() => window.__SSP__?.state().match?.turn >= 1, null, { timeout: 240000 });
  const samples = await page.evaluate(async (turns) => {
    const out = [];
    const t0 = performance.now();
    const startTurn = window.__SSP__.state().match.turn;
    while (performance.now() - t0 < 600000) {
      const s = window.__SSP__.state();
      if (s.screen === "board" && s.camera) out.push({ t: performance.now(), shot: s.camera.shot, y: s.camera.pos[1], lift: s.camera.lift, fov: s.camera.fov });
      if (s.match.turn >= startTurn + turns) break;
      await new Promise((r) => requestAnimationFrame(r));
    }
    return out;
  }, TURNS);

  // Bob: height minus its centred 1 s average, over frames where the director
  // follows a walker and no crane arc is in the window (the crane back from a
  // star reveal mid-walk is meant to lift).
  let bob = 0;
  let walkFrames = 0;
  let stretch = [];
  const closeStretch = () => {
    if (stretch.length > 2) {
      let travel = 0;
      for (let k = 1; k < stretch.length; k++) travel += Math.abs(stretch[k] - stretch[k - 1]);
      bob = Math.max(bob, travel - Math.abs(stretch[stretch.length - 1] - stretch[0]));
    }
    stretch = [];
  };
  for (const smp of samples) {
    if (smp.shot === "followWalker" && smp.lift === 0) {
      stretch.push(smp.y);
      walkFrames++;
    } else closeStretch();
  }
  closeStretch();
  let fovMin = Infinity;
  let fovMax = -Infinity;
  let fovStep = 0;
  for (let i = 0; i < samples.length; i++) {
    fovMin = Math.min(fovMin, samples[i].fov);
    fovMax = Math.max(fovMax, samples[i].fov);
    if (i) fovStep = Math.max(fovStep, Math.abs(samples[i].fov - samples[i - 1].fov));
  }
  console.log(`board ${BOARD} seed ${SEED}: ${samples.length} frames, ${walkFrames} walking`);
  check("walking never bobs the camera", walkFrames > 30 && bob <= BOB_MAX, `bob ${bob.toFixed(3)} (max ${BOB_MAX})`);
  check("the FOV breathes", fovMax - fovMin > 1, `FOV ${fovMin.toFixed(2)}..${fovMax.toFixed(2)}`);
  check("the FOV never jumps", fovStep <= FOV_STEP_MAX, `largest step ${fovStep.toFixed(2)}° (max ${FOV_STEP_MAX})`);
} catch (e) {
  check("probe ran", false, String(e).slice(0, 300));
}
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
