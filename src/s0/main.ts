/**
 * S0 phone test (s0.html). Test-only spike, not part of the game.
 * Loads the real board scene, then N times: free the board's GPU, run a real minigame in a
 * same-origin sandboxed iframe, take the result back by postMessage, restore the board.
 * Shows everything on screen with a Copy results button.
 */
import { createBoardHost, type BoardHost, type FreeMode } from "./boardHost";
import { runDmath, runRapier } from "./determinism";
import { isMgMessage, type MgMessage, type MgStats } from "./protocol";
import { heapMb, nextFrame, pct, round1, sampleFrames } from "./stats";

const params = new URLSearchParams(window.location.search);
const $ = (id: string): HTMLElement => document.getElementById(id)!;

interface Cycle {
  mode: FreeMode;
  n: number;
  pauseMs: number;
  iframeToFirstFrameMs: number;
  mgBootMs: number;
  roundMs: number;
  ctxRestoreMs: number;
  returnToBoardMs: number;
  mg: MgStats | null;
  boardAfterP50: number;
  boardAfterP95: number;
  heapMbAfter: number | null;
  ok: boolean;
  error?: string;
}

const results: Record<string, unknown> = {
  spike: "S0",
  build: __BUILD_ID__,
  startedAt: new Date().toISOString(),
  device: {
    ua: navigator.userAgent,
    dpr: window.devicePixelRatio,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: `${screen.width}x${screen.height}`,
  },
};
let board: BoardHost | null = null;
const cycles: Cycle[] = [];
let status = "loading board...";

function median(values: number[]): number {
  return round1(pct(values, 50));
}

function render(): void {
  const lines: string[] = [];
  const r = results as Record<string, any>;
  lines.push(`STATUS: ${status}`);
  if (r.board) {
    lines.push("", "BOARD");
    lines.push(`ready ${r.board.readyMs} ms (build ${r.board.buildMs} ms)`);
    lines.push(`draws ${r.board.draws}  tris ${r.board.tris}`);
    lines.push(`frame p50 ${r.board.frameP50} / p95 ${r.board.frameP95} ms`);
    lines.push(`heap ${r.board.heapMb ?? "n/a (Safari hides it)"}${r.board.heapMb != null ? " MB" : ""}`);
  }
  if (r.dmath) {
    lines.push("", "DETERMINISM (compare 2 devices)");
    lines.push(`dmath hash   ${r.dmath.dmathHash}`);
    lines.push(`native hash  ${r.dmath.nativeHash}`);
    lines.push(`max err vs Math  ${r.dmath.maxErrVsNative}`);
    lines.push(`rapier hash  ${r.rapier ? r.rapier.hash : "..."}${r.rapier && !r.rapier.ok ? " FAILED" : ""}`);
    if (r.rapier) lines.push(`rapier init ${r.rapier.initMs} ms, 300 steps ${r.rapier.stepMs} ms`);
  }
  for (const mode of ["keep", "lose"] as FreeMode[]) {
    const rows = cycles.filter((c) => c.mode === mode);
    if (rows.length === 0) continue;
    const good = rows.filter((c) => c.ok);
    lines.push("", `HANDOFF ${mode.toUpperCase()}  ${good.length}/${rows.length} ok`);
    if (good.length) {
      lines.push(`iframe to 1st frame  med ${median(good.map((c) => c.iframeToFirstFrameMs))} max ${Math.max(...good.map((c) => c.iframeToFirstFrameMs))} ms`);
      lines.push(`return to board      med ${median(good.map((c) => c.returnToBoardMs))} max ${Math.max(...good.map((c) => c.returnToBoardMs))} ms`);
      const mgd = good.filter((c) => c.mg);
      if (mgd.length) {
        lines.push(`minigame draws ${mgd[0].mg!.drawsP50}  tris ${mgd[0].mg!.trisP50}  frame p50 ${median(mgd.map((c) => c.mg!.frameP50))} p95 ${median(mgd.map((c) => c.mg!.frameP95))} ms`);
      }
      lines.push(`board after p50 ${median(good.map((c) => c.boardAfterP50))} p95 ${median(good.map((c) => c.boardAfterP95))} ms`);
      lines.push(`heap per cycle: ${good.map((c) => c.heapMbAfter ?? "n/a").join(", ")}`);
    }
    for (const c of rows.filter((x) => !x.ok)) lines.push(`FAIL #${c.n}: ${c.error}`);
  }
  if (board) {
    const c = board.counters;
    lines.push("", `CONTEXT lost ${c.lost} (planned ${c.intentionalLost}, UNPLANNED ${c.lost - c.intentionalLost})  restored ${c.restored}`);
  }
  $("out").textContent = lines.join("\n");
  results.cycles = cycles;
  if (board) results.boardContext = board.counters;
  $("json").textContent = JSON.stringify(results, null, 1);
}

function waitFor(frame: HTMLIFrameElement, type: MgMessage["type"], ms: number): Promise<MgMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener("message", onMsg);
      reject(new Error(`timeout waiting for ${type}`));
    }, ms);
    function onMsg(ev: MessageEvent): void {
      if (ev.source !== frame.contentWindow || ev.origin !== window.location.origin || !isMgMessage(ev.data)) return;
      if (ev.data.type === "error") {
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        reject(new Error(ev.data.message));
      } else if (ev.data.type === type) {
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve(ev.data);
      }
    }
    window.addEventListener("message", onMsg);
  });
}

async function cycle(mode: FreeMode, n: number, ms: number): Promise<Cycle> {
  const c: Cycle = {
    mode, n, pauseMs: 0, iframeToFirstFrameMs: 0, mgBootMs: 0, roundMs: 0, ctxRestoreMs: 0, returnToBoardMs: 0,
    mg: null, boardAfterP50: 0, boardAfterP95: 0, heapMbAfter: null, ok: false,
  };
  const frame = document.createElement("iframe");
  try {
    c.pauseMs = await board!.pause(mode);
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:100;background:#2b1d4e";
    const seed = 100 + n;
    frame.src = `./s0-mg.html?seed=${seed}&ms=${ms}`;
    const tFrame = performance.now();
    const first = waitFor(frame, "firstFrame", 20000);
    const ready = waitFor(frame, "ready", 20000);
    const result = waitFor(frame, "result", 20000 + ms);
    document.body.appendChild(frame);
    const rd = (await ready) as Extract<MgMessage, { type: "ready" }>;
    c.mgBootMs = round1(rd.bootMs);
    await first;
    c.iframeToFirstFrameMs = round1(performance.now() - tFrame);
    const tRound = performance.now();
    const res = (await result) as Extract<MgMessage, { type: "result" }>;
    c.roundMs = round1(performance.now() - tRound);
    c.mg = res.stats;
    const tBack = performance.now();
    frame.remove();
    const back = await board!.resume(mode);
    c.returnToBoardMs = round1(performance.now() - tBack);
    c.ctxRestoreMs = back.ctxMs;
    if (!back.ok) throw new Error("board context did not restore in 4 s");
    const after = await sampleFrames(30);
    c.boardAfterP50 = round1(pct(after, 50));
    c.boardAfterP95 = round1(pct(after, 95));
    c.heapMbAfter = heapMb();
    c.ok = true;
  } catch (err) {
    c.error = String(err);
    frame.remove();
    try {
      await board!.resume(mode);
    } catch {
      /* the failure is already recorded */
    }
  }
  return c;
}

let running = false;
async function runTest(): Promise<void> {
  if (running || !board) return;
  running = true;
  ($("run") as HTMLButtonElement).disabled = true;
  cycles.length = 0;
  const n = Math.max(1, Math.min(20, Number(($("n") as HTMLInputElement).value) || 5));
  const modeSel = ($("mode") as HTMLSelectElement).value;
  const modes: FreeMode[] = modeSel === "both" ? ["keep", "lose"] : [modeSel as FreeMode];
  const ms = Number(params.get("ms") ?? "2500");
  results.runStartedAt = new Date().toISOString();
  results.heapMbAtRunStart = heapMb();
  status = "determinism checks...";
  render();
  await nextFrame();
  results.dmath = runDmath();
  render();
  results.rapier = await runRapier();
  render();
  for (const mode of modes) {
    for (let i = 1; i <= n; i++) {
      status = `RUNNING ${mode} ${i}/${n}`;
      render();
      const c = await cycle(mode, i, ms);
      cycles.push(c);
      render();
      if (!c.ok) break; // a failed handoff: stop this mode, keep the evidence
    }
  }
  results.heapMbAtRunEnd = heapMb();
  results.finishedAt = new Date().toISOString();
  status = "DONE. Tap Copy results and paste it back.";
  render();
  ($("run") as HTMLButtonElement).disabled = false;
  running = false;
}

async function copyResults(): Promise<void> {
  const text = JSON.stringify(results, null, 1);
  try {
    await navigator.clipboard.writeText(text);
    $("copy").textContent = "Copied!";
  } catch {
    const area = $("json") as HTMLTextAreaElement;
    area.style.display = "block";
    const range = document.createRange();
    range.selectNodeContents(area);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    $("copy").textContent = "Select the text below and copy";
  }
  setTimeout(() => ($("copy").textContent = "Copy results"), 2500);
}

async function main(): Promise<void> {
  $("n").setAttribute("value", params.get("n") ?? "5");
  if (params.get("mode")) ($("mode") as HTMLSelectElement).value = params.get("mode")!;
  $("run").addEventListener("click", () => void runTest());
  $("copy").addEventListener("click", () => void copyResults());
  render();
  await nextFrame(); // let the page paint "loading" first
  board = createBoardHost($("app"));
  await nextFrame();
  await nextFrame();
  const readyMs = round1(performance.now()); // since navigation start
  const frames = await sampleFrames(60);
  const info = board.info();
  results.board = {
    readyMs,
    buildMs: board.buildMs,
    draws: info.draws,
    tris: info.tris,
    frameP50: round1(pct(frames, 50)),
    frameP95: round1(pct(frames, 95)),
    heapMb: heapMb(),
  };
  status = "board ready. Tap RUN TEST.";
  render();
  ($("run") as HTMLButtonElement).disabled = false;
  if (params.get("auto") === "1") void runTest();
}

void main().catch((err: unknown) => {
  status = `ERROR: ${String(err)}`;
  render();
});
