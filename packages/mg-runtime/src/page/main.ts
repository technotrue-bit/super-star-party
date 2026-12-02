/**
 * Isolated minigame runtime page (mg/index.html), S3. Runs ONE minigame
 * round in its own document, renderer and WebGL context, and talks to the
 * board only through the versioned @ssp/contract messages (postMessage, same
 * origin). The board decides seeds, seats, payout and the results podium; this
 * page owns the arena, avatars, HUD, countdown, pads and the fixed-step loop.
 *
 * Never imports the board (src/**): tools/check-boundaries.mjs E2.
 */
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import type { MgStart, MgUp } from "@ssp/contract";
import { installScreenLock } from "@ssp/shared/screenLock";
import { createMgRuntime, type MgRuntime } from "../runtime";
import type { MgGame } from "../game";
import { wrapLegacy, type IsoMinigame, type LegacyHandle } from "../legacy";
import { createPageView } from "./view";
import { createPageInput } from "./input";
import { ISO_GAME_LOADERS } from "./games";

interface MgProbe {
  readonly state: string;
  readonly tick: number;
  readonly phase: string;
  readonly id: string | null;
  readonly inputs: string[];
  readonly simHash: string;
  ranking: number[] | null;
  readonly sent: string[];
}

const params = new URLSearchParams(window.location.search);
installScreenLock();
const container = document.getElementById("app") ?? document.body;
const view = createPageView(container);
const parentWin = window.parent !== window ? window.parent : null;
const sent: string[] = [];
let runtime: MgRuntime | null = null;
let handle: LegacyHandle | null = null;
let ranking: number[] | null = null;

const post = (m: MgUp) => {
  sent.push(m.type);
  if (m.type === "result") {
    ranking = [...m.ranking];
    input.end();
  }
  if (m.type === "crash") input.end();
  parentWin?.postMessage(m, window.location.origin);
};

const input = createPageInput((seat, ev) => runtime?.localInput(seat, ev));
view.onBeginPlay = (mg, localSeat) => input.begin(mg, localSeat);

const factories: Record<string, () => MgGame> = {};
const loaded = new Map<string, Promise<(() => IsoMinigame) | null>>();
function loadGame(id: string): Promise<(() => IsoMinigame) | null> {
  let p = loaded.get(id);
  if (!p) {
    const loader = ISO_GAME_LOADERS[id];
    p = loader ? loader().catch((err) => (console.error("[mg] game failed to load", id, err), null)) : Promise.resolve(null);
    loaded.set(id, p);
  }
  return p;
}

// Start downloading the game the board opened us for, before `start` arrives.
const wanted = params.get("mg");
if (wanted) void loadGame(wanted);

runtime = createMgRuntime({ post, games: factories, dev: import.meta.env.DEV });

window.addEventListener("message", (e: MessageEvent) => {
  if (e.source !== parentWin || e.origin !== window.location.origin) return;
  const msg = e.data as Partial<MgStart> | null;
  if (msg && typeof msg === "object" && msg.type === "start" && typeof msg.minigameId === "string") {
    const id = msg.minigameId;
    // Load the game first; an unknown or broken id is left out, and the runtime reports a `load` crash.
    void loadGame(id).then((make) => {
      if (make) {
        factories[id] = () => {
          handle = wrapLegacy(id, make, view);
          return handle.game;
        };
      } else {
        delete factories[id];
      }
      runtime?.receive(e.data);
    });
    return;
  }
  runtime?.receive(e.data);
});

let last = performance.now();
function frame(now: number): void {
  const elapsed = Math.max(0, now - last);
  last = now;
  input.tick(Math.min(elapsed, 500) / 1000);
  runtime?.frame(elapsed);
  view.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const probe: MgProbe = {
  get state() {
    return runtime?.state ?? "idle";
  },
  get tick() {
    return runtime?.tick ?? 0;
  },
  get phase() {
    return runtime?.state === "running" ? (handle?.phase ?? "") : (runtime?.state ?? "");
  },
  get id() {
    return runtime?.start?.minigameId ?? null;
  },
  get inputs() {
    return view.probe.inputs;
  },
  get simHash() {
    return runtime?.simHash ?? "";
  },
  get ranking() {
    return ranking;
  },
  set ranking(v) {
    ranking = v;
  },
  get sent() {
    return sent;
  },
};
(window as unknown as { __MG__: MgProbe }).__MG__ = probe;
