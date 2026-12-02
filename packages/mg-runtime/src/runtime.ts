/**
 * Minigame runtime core (S1 stub). Transport-agnostic: the iframe page (S3)
 * wires `post` to parent.postMessage and `receive` to the message listener;
 * tests call them directly. The runtime:
 *   - announces `ready` with the contract version,
 *   - validates every message (bad message = `crash{contract}`, never applied),
 *   - owns the fixed-step loop (FIXED_DT, at most MAX_STEPS_PER_FRAME per frame),
 *   - offline: queues local inputs for the next tick; online: sends them up and
 *     only steps to the host's `frame.toTick`, applying the host's input log,
 *   - sends heartbeats, sim hashes (online), sfx/music, and exactly one result,
 *   - catches setup/step throws and reports `crash` with the phase and tick,
 *   - ends a round that overruns timeLimitSec with a `forced` result.
 */
import {
  createSimHasher,
  FIXED_DT,
  HASH_EVERY_TICKS,
  HEARTBEAT_MS,
  MAX_STEPS_PER_FRAME,
  MG_CONTRACT_VERSION,
  isCurrent,
  mulberry32,
  validateDown,
  validateInput,
  validateResult,
  validateUp,
  type MgDown,
  type MgInput,
  type MgPhase,
  type MgStamped,
  type MgStart,
  type MgUp,
} from "@ssp/contract";
import type { MgGame, MgGameContext } from "./game";

export type RuntimeState = "idle" | "running" | "done" | "crashed" | "aborted";

export interface MgRuntimeOptions {
  /** Send one message to the board. */
  post(msg: MgUp): void;
  /** Game factories by minigame id. A fresh game per attempt. */
  games: Record<string, () => MgGame>;
  /** Dev/CI builds honor `testFlags`; production ignores them. */
  dev?: boolean;
  /** Rapier status for `ready` (contact games). */
  rapier?: boolean;
}

export interface MgRuntime {
  receive(msg: unknown): void;
  /** Advance by real elapsed time (ms). Returns the number of fixed steps run. */
  frame(elapsedMs: number): number;
  /** A local human input (from the pads). */
  localInput(seat: number, ev: MgInput): void;
  readonly state: RuntimeState;
  readonly tick: number;
  readonly simHash: string;
  readonly start: MgStart | null;
}

export function createMgRuntime(opts: MgRuntimeOptions): MgRuntime {
  let state: RuntimeState = "idle";
  let start: MgStart | null = null;
  let game: MgGame | null = null;
  let tick = 0;
  let acc = 0;
  let hbAcc = 0;
  let fpsFrames = 0;
  let fpsMs = 0;
  let hasher = createSimHasher();
  let draws = 0;
  let scores: Record<number, number | string> = {};
  let pending: MgStamped[] = [];
  /** Online: the host lets the sim run up to this tick. */
  let allowedTick = 0;

  const send = (m: MgUp) => {
    // Self-check: the runtime never sends something the board would reject.
    const c = validateUp(m);
    if (!c.ok) {
      if (m.type !== "crash") crash("contract", `runtime built an invalid ${m.type}: ${c.error}`);
      return;
    }
    opts.post(m);
  };

  function crash(phase: MgPhase, message: string, roundId = start?.roundId ?? "", attempt = start?.attempt ?? 0): void {
    if (state === "crashed" || state === "aborted") return;
    const wasRunning = state === "running";
    state = start ? "crashed" : state;
    try {
      game?.teardown?.();
    } catch {
      /* already crashing */
    }
    opts.post({ type: "crash", roundId, attempt, phase, message: message.slice(0, 2000), ...(wasRunning ? { tick } : {}) });
  }

  function finish(ranking: number[], coinWinners?: number[], forced = false): void {
    if (state !== "running" || !start) return; // once
    const result: MgUp = {
      type: "result",
      roundId: start.roundId,
      attempt: start.attempt,
      endTick: tick,
      ranking: [...ranking],
      ...(coinWinners ? { coinWinners: [...coinWinners] } : {}),
      scores: Object.fromEntries(Object.entries(scores)),
      simHash: hasher.value,
      ...(forced ? { forced: true } : {}),
    };
    const c = validateResult(result, start.seats.map((s) => s.id));
    if (!c.ok) {
      crash("contract", `invalid result: ${c.error}`);
      return;
    }
    state = "done";
    opts.post(result);
    try {
      game?.teardown?.();
    } catch {
      /* the result already went out */
    }
  }

  function sample(): void {
    if (!game) return;
    hasher.add({
      tick,
      rngDraws: draws,
      scores,
      poses: game.poses?.() ?? [],
      extra: game.hashState?.(),
    });
    if (start?.online && tick % HASH_EVERY_TICKS === 0) send({ type: "hash", roundId: start.roundId, tick, hash: hasher.value });
  }

  function begin(s: MgStart): void {
    const make = opts.games[s.minigameId];
    if (!make) {
      start = s;
      state = "running";
      crash("load", `unknown minigame ${s.minigameId}`);
      return;
    }
    start = s;
    state = "running";
    tick = 0;
    acc = 0;
    hbAcc = 0;
    hasher = createSimHasher();
    draws = 0;
    scores = {};
    pending = [];
    allowedTick = s.online ? 0 : Infinity;
    const rngFn = mulberry32(s.seed);
    try {
      game = make();
    } catch (err) {
      crash("load", String(err));
      return;
    }
    const ctx: MgGameContext = {
      seats: s.seats,
      format: s.format,
      cpuSkill: s.cpuSkill,
      online: s.online,
      rng: () => {
        draws++;
        return rngFn();
      },
      get tick() {
        return tick;
      },
      score: (seat, value) => {
        scores[seat] = value;
      },
      finish: (ranking, coinWinners) => finish(ranking, coinWinners),
      sfx: (name, o) => send({ type: "sfx", name, ...o }),
      music: (cue) => send({ type: "music", ...cue }),
    };
    try {
      game.setup(ctx);
    } catch (err) {
      crash("setup", String((err as Error)?.message ?? err));
      return;
    }
    send({ type: "ready", v: MG_CONTRACT_VERSION, id: s.minigameId, ...(opts.rapier !== undefined ? { rapier: opts.rapier } : {}) });
    sample();
  }

  function stepOnce(): boolean {
    if (state !== "running" || !game || !start) return false;
    if (tick + 1 > allowedTick) return false;
    tick++;
    const now = pending.filter((p) => p.tick <= tick);
    if (now.length) pending = pending.filter((p) => p.tick > tick);
    try {
      for (const p of now) game.input?.(p.seat, p.ev);
      game.step(tick);
    } catch (err) {
      crash("sim", String((err as Error)?.message ?? err));
      return false;
    }
    if (state !== "running") return false;
    if (tick % HASH_EVERY_TICKS === 0) sample();
    if (tick * FIXED_DT > start.timeLimitSec) {
      // Safety net: best HUD number first, ties by seat order.
      const num = (id: number) => {
        const v = scores[id];
        return typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) || 0 : 0;
      };
      const ranking = start.seats.map((s) => s.id).sort((a, b) => num(b) - num(a) || a - b);
      sample();
      finish(ranking, undefined, true);
    }
    return true;
  }

  // Announce ourselves before any start: the board's load watchdog waits for this.
  opts.post({ type: "ready", v: MG_CONTRACT_VERSION, id: "" });

  return {
    receive(raw: unknown): void {
      if (state === "aborted") return;
      const c = validateDown(raw);
      if (!c.ok) {
        const r = (typeof raw === "object" && raw !== null ? raw : {}) as { type?: unknown; roundId?: unknown; attempt?: unknown };
        const roundId = typeof r.roundId === "string" && r.roundId.length <= 64 ? r.roundId : "";
        const attempt = r.attempt === 1 || r.attempt === 2 ? r.attempt : 0;
        if (r.type === "start") {
          // A bad start always gets an answer; it never begins a round. A "version" error means refresh.
          if (state === "running") crash("contract", c.error);
          else opts.post({ type: "crash", roundId, attempt, phase: "contract", message: c.error });
        } else if (state === "running" && start && roundId === start.roundId) {
          crash("contract", c.error); // a broken message about the live round
        }
        // Anything else (no round, an old round) is ignored as stale.
        return;
      }
      const m: MgDown = c.value;
      switch (m.type) {
        case "start": {
          const s = opts.dev ? m : { ...m, testFlags: undefined };
          begin(s);
          return;
        }
        case "frame":
          if (!start || !isCurrent(m, start.roundId, start.attempt) || !start.online) return; // stale or offline
          for (const inp of m.inputs) pending.push(inp);
          allowedTick = Math.max(allowedTick, m.toTick);
          return;
        case "view":
          return; // layout only (renderer arrives in S3)
        case "abort":
          if (start && m.roundId === start.roundId) {
            state = "aborted";
            try {
              game?.teardown?.();
            } catch {
              /* leaving anyway */
            }
          }
          return;
      }
    },

    frame(elapsedMs: number): number {
      if (state !== "running" || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
      fpsFrames++;
      fpsMs += elapsedMs;
      hbAcc += elapsedMs;
      acc += elapsedMs / 1000;
      let steps = 0;
      while (acc >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
        if (!stepOnce()) break;
        acc -= FIXED_DT;
        steps++;
      }
      // Dropped catch-up time is not replayed later (no spiral of death).
      if (steps === MAX_STEPS_PER_FRAME || (start?.online && tick >= allowedTick)) acc = Math.min(acc, FIXED_DT);
      if (hbAcc >= HEARTBEAT_MS && state === "running") {
        const fps = fpsMs > 0 ? Math.round((fpsFrames * 1000 * 10) / fpsMs) / 10 : 0;
        send({ type: "hb", tick, fps });
        hbAcc %= HEARTBEAT_MS;
        fpsFrames = 0;
        fpsMs = 0;
      }
      return steps;
    },

    localInput(seat: number, ev: MgInput): void {
      if (state !== "running" || !start) return;
      const seatInfo = start.seats.find((s) => s.id === seat);
      if (!seatInfo || seatInfo.control !== "local") return; // only this device's humans
      if (!validateInput(ev).ok) return;
      if (start.online) {
        // The host sequences it and sends it back in a frame for tick + delay.
        send({ type: "input", roundId: start.roundId, tick: tick + start.inputDelayTicks, seat, ev });
      } else {
        pending.push({ tick: tick + 1, seat, ev });
      }
    },

    get state() {
      return state;
    },
    get tick() {
      return tick;
    },
    get simHash() {
      return hasher.value;
    },
    get start() {
      return start;
    },
  };
}
