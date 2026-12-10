import { launch } from "./lib/browser.mjs";

const BASE = (process.env.SSP_URL ?? "http://127.0.0.1:5177").replace(/\/$/, "");
// SSP_BOARD=downtown|carnival|cruise|random plays that board (default: none = saved rule / carnival).
const boardQuery = process.env.SSP_BOARD ? `&board=${process.env.SSP_BOARD}` : "";
// State only: ?draw=0 runs the match without drawing frames (SSP_DRAW=1 draws).
// The sim never reads a drawn frame, so the hashes are the same either way.
const drawQuery = process.env.SSP_DRAW === "1" ? "" : "&draw=0";
const URL = `${BASE}/?seed=7&screen=board&autoplay=1&audio=0&speed=4${boardQuery}${drawQuery}`;
const TURNS = 9;
// A GitHub runner once matched turns 1–8 inside a 300s cap. On the current
// build a runner closed turn 5 at ~484s, so nine minutes ran out before turn 6.
// Twelve minutes was not enough on a slower runner either: turn 7 closed at
// ~684s and turn 8 was still running at the cap. Sixteen minutes lets all nine
// turns finish on a slow runner. The match is the same, only slower.
// Speed stays 4: past five sim steps per frame, a faster speed does not shorten
// the minigames.
// The Wave 1 minigames run 45–52 s (the older ones ~30 s) and one is dealt
// every round, so a nine-turn match on a slow runner now needs more than 16
// minutes (turns 1–8 matched at ~886 s, turn 9 was cut off). Same check.
// The graphics lab's renderer (main 46fb408) costs software GL about four
// times as much per frame, and minigames cap their sim steps per frame, so they
// run in slow motion on a runner. At half size (below) carnival closed turns 1–8
// in ~1370 s, ~170 s a turn, so nine turns need ~1530 s. 33 minutes leaves room.
const CAP_MS = 1980000;

async function play(page, label) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 180)));
  await page.goto(URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__SSP__?.state, null, { timeout: 20000 });
  await page.evaluate(() => {
    const log = [];
    let prev = null;
    const tick = () => {
      const st = window.__SSP__?.state?.() ?? {};
      const m = st.match ?? {};
      const ps = m.players ?? [];
      const row = {
        turn: m.turn ?? null,
        coins: ps.map((p) => p.coins),
        stars: ps.map((p) => p.stars),
        spaces: ps.map((p) => p.space),
        balloon: m.starBalloonPos ?? null,
        board: m.boardId ?? null,
        screen: st.screen ?? null,
      };
      if (row.turn != null && row.turn !== prev) {
        log.push(row);
        prev = row.turn;
      }
      requestAnimationFrame(tick);
    };
    window.__TWIN_ENDS = log;
    requestAnimationFrame(tick);
  });

  const t0 = Date.now();
  let ends = [];
  let reported = 0;
  while (Date.now() - t0 < CAP_MS) {
    await page.evaluate(() => {
      const btn = document.querySelector("#mg-start-btn");
      if (btn) btn.click();
    });
    ends = await page.evaluate(() => window.__TWIN_ENDS ?? []);
    const closed = ends.filter((row) => row.turn >= 2 && row.turn <= TURNS + 1);
    if (closed.length > reported) {
      reported = closed.length;
      console.log(`${label} turn ${reported} closed at ${Date.now() - t0}ms`);
    }
    if (closed.length >= TURNS) break;
    const screen = ends.length ? ends[ends.length - 1].screen : null;
    if (screen === "finale") break;
    await page.waitForTimeout(100);
  }
  return { ends, errors, ms: Date.now() - t0 };
}

function endOfTurn(ends, turn) {
  return ends.find((row) => row.turn === turn + 1) ?? null;
}

function same(a, b) {
  return (
    JSON.stringify(a.coins) === JSON.stringify(b.coins) &&
    JSON.stringify(a.stars) === JSON.stringify(b.stars) &&
    a.balloon === b.balloon &&
    JSON.stringify(a.spaces) === JSON.stringify(b.spaces)
  );
}

const browser = await launch();
// Half the phone size, same aspect. The check compares match state and page
// errors, never pixels, and software GL on a runner spends most of each frame
// filling pixels: at 195×422 a page draws about twice the frames of 390×844,
// so the match moves twice as fast against the cap. Same portrait framing.
const context = await browser.newContext({ viewport: { width: 195, height: 422 }, hasTouch: true });
const pageA = await context.newPage();
const pageB = await context.newPage();

let failed = false;
try {
  const [a, b] = await Promise.all([play(pageA, "A"), play(pageB, "B")]);
  console.log(`A ${a.ms}ms errors ${a.errors.length}`);
  console.log(`B ${b.ms}ms errors ${b.errors.length}`);
  if (a.errors.length || b.errors.length) {
    console.log("page errors", JSON.stringify([...a.errors, ...b.errors]));
    failed = true;
  }
  const boards = [...new Set([...a.ends, ...b.ends].filter((r) => r.coins.length > 0).map((r) => r.board).filter(Boolean))];
  const want = process.env.SSP_BOARD === "downtown" ? "downtown" : process.env.SSP_BOARD === "cruise" ? "cruise-ship" : process.env.SSP_BOARD === "carnival" ? "fizzy-fairground" : null;
  console.log(`board ${JSON.stringify(boards)}${want ? ` expected ${want}` : ""}`);
  if (boards.length !== 1 || (want && boards[0] !== want)) failed = true;
  for (let turn = 1; turn <= TURNS; turn++) {
    const left = endOfTurn(a.ends, turn);
    const right = endOfTurn(b.ends, turn);
    if (!left || !right) {
      console.log(`turn ${turn} missing A=${JSON.stringify(left)} B=${JSON.stringify(right)}`);
      failed = true;
      continue;
    }
    const row = {
      coins: left.coins,
      stars: left.stars,
      balloon: left.balloon,
      spaces: left.spaces,
    };
    console.log(`turn ${turn} ${JSON.stringify(row)} ${same(left, right) ? "match" : "DIFFER " + JSON.stringify({ coins: right.coins, stars: right.stars, balloon: right.balloon, spaces: right.spaces })}`);
    if (!same(left, right)) failed = true;
  }
} finally {
  await browser.close();
}

process.exit(failed ? 1 : 0);
