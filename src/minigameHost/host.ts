/**
 * Board-side host for an isolated minigame (engine split S3, `?mgIsolate=1`).
 *
 * One same-origin sandboxed iframe per round runs the minigame runtime
 * (mg/index.html). The board and the runtime only exchange @ssp/contract
 * messages; every message from the iframe is validated before it is used.
 *   preload(id)  while the MINI GAME TIME card is up: mount the iframe hidden
 *                so its cold load (S0: about 1.3 s) hides behind the card.
 *   run(start)   after the VS splash: pause the board renderer (keep the WebGL
 *                context, S0 decision), show and focus the iframe, send `start`.
 *                `sfx` / `music` play on the board's audio engine (no second
 *                AudioContext in the iframe). A valid `result` for this round
 *                removes the iframe, resumes the board renderer, then reports.
 *   stop()       leave at any time: remove the iframe and resume the board.
 * Crash replay, the 3-coin fallback and the watchdogs are S4; in S3 a `crash`
 * message just tears down and is reported to the caller.
 *
 * The board never imports minigame or runtime code (check-boundaries E3).
 */
import {
  MG_CONTRACT_VERSION,
  isCurrent,
  validateResult,
  validateUp,
  type MgCrash,
  type MgResult,
  type MgStart,
} from "@ssp/contract";
import { audio } from "../audio/audioEngine";
import { pauseBoardRender, resumeBoardRender } from "../main";

/** Debug params the iframe also needs (control_lab's pad picker). */
const FORWARD_PARAMS = ["pad", "steer"] as const;

export interface IsoCallbacks {
  onResult(result: MgResult): void;
  onCrash(crash: Pick<MgCrash, "phase" | "message">): void;
}

interface Frame {
  id: string;
  el: HTMLIFrameElement;
  announced: boolean;
  onAnnounce: Array<() => void>;
}

let frame: Frame | null = null;
let live: { start: MgStart; cb: IsoCallbacks } | null = null;

/** What probes read (`__SSP__.mgIsolate()`); never read by gameplay. */
export const isoProbe = {
  phase: "" as "" | "preloaded" | "running" | "done" | "crashed",
  id: null as string | null,
  preloadedAt: 0,
  startedAt: 0,
  boardPaused: false,
  ready: false,
  result: null as MgResult | null,
  crash: null as Pick<MgCrash, "phase" | "message"> | null,
  sfx: [] as string[],
  music: [] as string[],
};

// Probes read the host state as window.__SSP_ISO__, only when the flag is on.
if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mgIsolate") === "1") {
  (window as unknown as { __SSP_ISO__?: typeof isoProbe }).__SSP_ISO__ = isoProbe;
}

function iframeUrl(id: string): string {
  const here = new URLSearchParams(window.location.search);
  const q = new URLSearchParams({ b: typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev", mg: id });
  for (const k of FORWARD_PARAMS) {
    const v = here.get(k);
    if (v != null) q.set(k, v);
  }
  return `./mg/index.html?${q.toString()}`;
}

function onMessage(e: MessageEvent): void {
  const f = frame;
  if (!f || e.source !== f.el.contentWindow || e.origin !== window.location.origin) return;
  const seatIds = live?.start.seats.map((s) => s.id);
  const c = validateUp(e.data, seatIds);
  if (!c.ok) {
    console.warn("[mgHost] rejected a message from the minigame:", c.error);
    if (live) fail({ phase: "contract", message: c.error });
    return;
  }
  const m = c.value;
  switch (m.type) {
    case "ready":
      if (m.id === "") {
        if (!f.announced) {
          f.announced = true;
          const waiting = f.onAnnounce.splice(0);
          for (const fn of waiting) fn();
        }
      } else if (live && m.id === live.start.minigameId) {
        isoProbe.ready = true;
      }
      return;
    case "sfx":
      if (!live) return;
      isoProbe.sfx.push(m.name);
      audio.sfx.play(m.name, { volume: m.volume, pitch: m.pitch, rate: m.rate });
      return;
    case "music":
      if (!live) return;
      if (m.theme) {
        isoProbe.music.push(m.theme);
        audio.music.play(m.theme, { intensity: m.intensity ?? 1 });
      }
      return;
    case "result": {
      const l = live;
      if (!l || !isCurrent(m, l.start.roundId, l.start.attempt)) return; // stale
      const r = validateResult(m, l.start.seats.map((s) => s.id));
      if (!r.ok) {
        fail({ phase: "contract", message: r.error });
        return;
      }
      live = null;
      isoProbe.phase = "done";
      isoProbe.result = r.value;
      teardown();
      l.cb.onResult(r.value);
      return;
    }
    case "crash":
      if (!live || (m.roundId !== "" && !isCurrent(m, live.start.roundId, live.start.attempt))) return;
      fail({ phase: m.phase, message: m.message });
      return;
    case "hb":
    case "hash":
    case "input":
      return; // watchdog (S4) and online (S11)
  }
}

function fail(crash: Pick<MgCrash, "phase" | "message">): void {
  const l = live;
  live = null;
  isoProbe.phase = "crashed";
  isoProbe.crash = crash;
  console.error(`[mgHost] minigame crashed (${crash.phase}): ${crash.message}`);
  teardown();
  l?.cb.onCrash(crash);
}

function mount(id: string): Frame {
  if (frame && frame.id === id) return frame;
  teardown();
  const el = document.createElement("iframe");
  el.src = iframeUrl(id);
  el.setAttribute("sandbox", "allow-scripts allow-same-origin");
  el.setAttribute("allow", "");
  el.setAttribute("title", "Minigame");
  el.dataset.mgIsolate = id;
  // Hidden but laid out at full size, so the runtime builds at the right size.
  el.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483000;visibility:hidden;pointer-events:none;background:transparent;";
  window.addEventListener("message", onMessage);
  document.body.appendChild(el);
  frame = { id, el, announced: false, onAnnounce: [] };
  isoProbe.id = id;
  isoProbe.phase = "preloaded";
  isoProbe.preloadedAt = performance.now();
  isoProbe.ready = false;
  isoProbe.result = null;
  isoProbe.crash = null;
  isoProbe.sfx = [];
  isoProbe.music = [];
  return frame;
}

function teardown(): void {
  if (frame) {
    frame.el.remove();
    frame = null;
    window.removeEventListener("message", onMessage);
  }
  if (isoProbe.boardPaused) {
    isoProbe.boardPaused = false;
    resumeBoardRender();
  }
}

/** Mount the runtime for `id` hidden, so it loads behind the MINI GAME TIME card. */
export function preloadIsolatedMinigame(id: string): void {
  if (live) return;
  mount(id);
}

/** Show the runtime and start the round. The board renderer pauses until it ends. */
export function runIsolatedMinigame(start: Omit<MgStart, "type" | "v">, cb: IsoCallbacks): void {
  const f = mount(start.minigameId);
  const msg: MgStart = { type: "start", v: MG_CONTRACT_VERSION, ...start };
  live = { start: msg, cb };
  isoProbe.phase = "running";
  isoProbe.startedAt = performance.now();
  pauseBoardRender();
  isoProbe.boardPaused = true;
  f.el.style.visibility = "visible";
  f.el.style.pointerEvents = "auto";
  const send = () => {
    if (live?.start !== msg || frame !== f) return;
    f.el.focus();
    f.el.contentWindow?.focus();
    f.el.contentWindow?.postMessage(msg, window.location.origin);
  };
  if (f.announced) send();
  else f.onAnnounce.push(send);
}

/** Leave: remove the iframe (if any) and resume the board renderer. */
export function stopIsolatedMinigame(): void {
  live = null;
  teardown();
  if (isoProbe.phase === "running" || isoProbe.phase === "preloaded") isoProbe.phase = "";
}
