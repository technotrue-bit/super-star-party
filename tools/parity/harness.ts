/**
 * Headless parity harness for the minigame engine split (S1).
 *
 * Runs one of TODAY's minigames in Node (happy-dom for the few DOM/canvas calls),
 * without a renderer, the board, the minigame screen or a browser:
 *   - seed: roundSeed(matchSeed, turn, round) from @ssp/contract, bit-identical
 *     to minigameScreen.ts minigameDie(), so it is the seed the live game would use.
 *   - seats: pip / bounce / glimmer / tusk, seat 0 local, 1-3 cpu, autoplay ON
 *     (src/core/debug is mocked to isAutoplay() = true), so every seat is driven by
 *     the game's own CPU code. That is today's autoplay/probe path.
 *   - clock: fixed dt = 1/60 per tick, the same order of calls the minigame screen
 *     makes in its "play" phase: avatars update, TAP cooldown (unless the game
 *     ticks it), minigame.update(dt), then the time-limit safety net with
 *     today's forcedRanking rule.
 *   - Math.random / performance.now / Date.now are replaced with seeded and
 *     tick-driven stand-ins during the run (counted, so stray calls show up in
 *     the golden as an audit line). Nothing in src/ is changed.
 *
 * Every HASH_EVERY ticks it records:
 *   sim   generic sim hash (contract sampleText: tick, rng draws, HUD scores,
 *         avatar x/y/z/yaw at 1e-2). This is the PARITY gate for ports.
 *   scene hash of every Object3D's local position/rotation/scale/visibility
 *         at 1e-2 (stricter, includes arena state such as balloons or pipes).
 * and once at the end: ranking, coinWinners, end tick, forced flag, final
 * scores, the announce/sfx/hud-tag event log hash.
 */
import * as THREE from "three";
import { createSimHasher, fnv1a, fnv1aInt, mulberry32, q2, roundSeed, sampleText, type SimPose } from "@ssp/contract";
import type { Minigame, MinigameContext, MinigameHud } from "../../src/minigames/framework";
import { setKitGates } from "@ssp/shared/kit/gates";

export const HASH_EVERY = 30;
export const FIXED_DT = 1 / 60;
export const SEAT_KINDS = ["pip", "bounce", "glimmer", "tusk"] as const;
export const SEAT_NAMES = ["YOU", "Bounce", "Glimmer", "Tusk"] as const;
export const SEAT_COLORS = ["#ff5a7a", "#3fb7ff", "#ffd23f", "#7ee081"] as const;

export interface GoldenSample {
  tick: number;
  sim: string;
  scene: string;
}

export interface Golden {
  id: string;
  harness: number;
  seed: { match: number; turn: number; round: number; value: number };
  seats: { id: number; kind: string; controller: string }[];
  autoplay: true;
  /** Contact games: whether Rapier was live (null for non-contact games). */
  rapier: boolean | null;
  dt: string;
  hashEvery: number;
  samples: GoldenSample[];
  result: {
    finished: boolean;
    forced: boolean;
    endTick: number;
    ranking: number[] | null;
    coinWinners: number[] | null;
    scores: Record<string, number | string>;
    simHash: string;
    sceneHash: string;
    rngDraws: number;
  };
  events: { count: number; hash: string; first: string[] };
  audit: {
    /** Math.random calls by caller file. three.js's own (Object3D uuids) are listed but are not gameplay. */
    mathRandom: Record<string, number>;
    perfNow: Record<string, number>;
    dateNow: Record<string, number>;
    setupError: string | null;
    updateError: string | null;
  };
  coverage: "full" | "partial";
  notes: string[];
}

/** Bump when the harness itself changes what it records (forces a re-record, reviewed). */
export const HARNESS_VERSION = 1;

type Loader = () => Promise<Minigame>;

export async function loadGame(id: string): Promise<Minigame> {
  const mod = (await import(`../../src/minigames/${id}/index.ts`)) as Record<string, unknown>;
  const key = Object.keys(mod).find((k) => k.startsWith("load") && typeof mod[k] === "function");
  if (!key) throw new Error(`no load* export in src/minigames/${id}/index.ts`);
  const mg = await (mod[key] as Loader)();
  if (mg.id !== id) throw new Error(`loader for ${id} returned ${mg.id}`);
  return mg;
}

/**
 * The frame that called the stand-in, as a repo-relative file, or <pkg>/<file>
 * for a dependency (three's Object3D uuids, happy-dom timers). Only repo files
 * are flagged in notes.
 */
function callerFile(): string {
  const stack = new Error().stack?.split("\n").slice(1) ?? [];
  for (const line of stack) {
    if (line.includes("tools/parity/")) continue;
    const m = /\(?((?:file:\/\/)?\/[^\s():]+)/.exec(line);
    if (!m) continue;
    const f = m[1].split("?")[0];
    const nm = f.lastIndexOf("node_modules/");
    if (nm >= 0) {
      const rest = f.slice(nm + "node_modules/".length).split("/");
      const pkg = rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
      return `${pkg}/${rest[rest.length - 1]}`;
    }
    const src = f.indexOf("/src/");
    return src >= 0 ? f.slice(src + 1) : f;
  }
  return "unknown";
}

function poseOf(group: THREE.Object3D): SimPose {
  return { x: group.position.x, y: group.position.y, z: group.position.z, yaw: group.rotation.y };
}

function sceneHash(scene: THREE.Scene): string {
  let h = 0x811c9dc5;
  scene.traverse((o) => {
    const p = o.position;
    const r = o.rotation;
    const s = o.scale;
    h = fnv1aInt(
      `${o.type}:${o.visible ? 1 : 0}:${q2(p.x)},${q2(p.y)},${q2(p.z)}:${q2(r.x)},${q2(r.y)},${q2(r.z)}:${q2(s.x)},${q2(s.y)},${q2(s.z)};`,
      h,
    );
  });
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Today's forcedRanking (minigameScreen.ts): best HUD number first, ties by a per-round shuffle. */
function forcedRanking(ids: number[], matchSeed: number, turn: number, scores: Map<number, number | string>): number[] {
  const die = mulberry32(roundSeed(matchSeed, turn, 7));
  const order = new Map(ids.map((id) => [id, die()]));
  const num = (id: number): number => {
    const v = scores.get(id);
    return typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) || 0 : 0;
  };
  return [...ids].sort((a, b) => num(b) - num(a) || (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

export interface RunOptions {
  matchSeed?: number;
  turn?: number;
  round?: number;
  /** Extra ticks past timeLimit before the harness gives up (the safety net normally ends it). */
  graceTicks?: number;
  /** Seconds of the default settings.minigameTimeLimit when the game sets none. */
  defaultTimeLimit?: number;
}

export interface Framework {
  resetTapCooldown(): void;
  setPracticeBeat(on: boolean): void;
  tapClockIsSim(): boolean;
  tickTapCooldown(dt: number): void;
}

export async function runGolden(
  id: string,
  deps: {
    framework: Framework;
    createCharacter: (kind: string) => import("@ssp/shared/characters/characterFactory").Character;
    defaultTimeLimit: number;
    /** src/physics/contact.ts: the screen loads Rapier before setup for the three contact games. */
    contact: { isContactMinigame(id: string): boolean; loadRapier(): Promise<void>; rapierStatus(): { loaded: boolean } };
  },
  opts: RunOptions = {},
): Promise<Golden> {
  const matchSeed = opts.matchSeed ?? 7;
  const turn = opts.turn ?? 1;
  const round = opts.round ?? 0;
  const seedValue = roundSeed(matchSeed, turn, round);
  const notes: string[] = [];

  // The runs are autoplay (debug is mocked so): set the kit gate the board and
  // minigame screens set from isAutoplay(), so no hit-stop stretches a beat.
  setKitGates({ autoplay: true });

  // ---- deterministic stand-ins for the three ambient clocks/randoms ----
  const realRandom = Math.random;
  const realPerf = performance.now.bind(performance);
  const realDate = Date.now;
  const audit = {
    mathRandom: {} as Record<string, number>,
    perfNow: {} as Record<string, number>,
    dateNow: {} as Record<string, number>,
    setupError: null as string | null,
    updateError: null as string | null,
  };
  const bump = (bucket: Record<string, number>) => {
    const k = callerFile();
    bucket[k] = (bucket[k] ?? 0) + 1;
  };
  const cosmetic = mulberry32(0xc05e7c);
  let tick = 0;
  Math.random = () => {
    bump(audit.mathRandom);
    return cosmetic();
  };
  performance.now = () => {
    bump(audit.perfNow);
    return 1000 + tick * (1000 / 60);
  };
  Date.now = () => {
    bump(audit.dateNow);
    return 1_700_000_000_000 + Math.floor(tick * (1000 / 60));
  };

  try {
    const mg = await loadGame(id);
    const contactGame = deps.contact.isContactMinigame(id);
    if (contactGame) {
      try {
        await deps.contact.loadRapier();
      } catch {
        /* same as the screen: the game keeps its own collision */
      }
    }
    const rapier = contactGame ? deps.contact.rapierStatus().loaded : null;
    if (contactGame) notes.push(rapier ? "contact game: Rapier wasm loaded before setup, as the live screen does" : "contact game: Rapier failed to load; fallback collision");
    const fw = deps.framework;
    fw.resetTapCooldown();
    fw.setPracticeBeat(false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 390 / 844, 0.1, 400);
    // Same party angle the minigame screen sets before setup (portrait phone).
    camera.position.set(0, Math.sin(1.05) * 46, Math.cos(1.05) * 46);
    camera.lookAt(0, 0.4, 0);

    const characters = SEAT_KINDS.map((kind, i) => {
      const ch = deps.createCharacter(kind);
      ch.group.position.set((i - 1.5) * 2.4, 0, 5.4);
      ch.setFacing(0);
      ch.anim.idle();
      scene.add(ch.group);
      return ch;
    });

    const scores = new Map<number, number | string>();
    const events: string[] = [];
    let eventHash = 0x811c9dc5;
    const log = (e: string) => {
      const line = `${tick}:${e}`;
      events.push(line);
      eventHash = fnv1aInt(line + "\n", eventHash);
    };
    const hud: MinigameHud = {
      score: (pid, v) => {
        scores.set(pid, v);
      },
      tag: (pid, text) => log(`tag ${pid} ${text ?? "-"}`),
      timer: () => {},
      unit: (text) => log(`unit ${text}`),
    };

    let draws = 0;
    const rngFn = mulberry32(seedValue);
    let finished = false;
    let forced = false;
    let ranking: number[] | null = null;
    let coinWinners: number[] | null = null;
    let endTick = -1;
    let playT = 0;

    const ctx: MinigameContext = {
      players: SEAT_KINDS.map((kind, i) => ({
        id: i,
        kind,
        name: SEAT_NAMES[i],
        color: SEAT_COLORS[i],
        controller: i === 0 ? "local" : "cpu",
      })),
      characters,
      scene,
      camera,
      rng: () => {
        draws++;
        return rngFn();
      },
      get time() {
        return playT;
      },
      announce: (text) => log(`announce ${text}`),
      playSfx: (name) => log(`sfx ${name}`),
      finish: (r, cw) => {
        if (finished) {
          log(`finish-again ${r.join(",")}`);
          return;
        }
        finished = true;
        ranking = [...r];
        coinWinners = cw ? [...cw] : null;
        endTick = tick;
        log(`finish ${r.join(",")}${cw ? ` / ${cw.join(",")}` : ""}`);
      },
      input: { pointer: () => {}, key: () => {} },
      hud,
    };

    try {
      mg.setup(ctx);
    } catch (err) {
      audit.setupError = String((err as Error)?.stack ?? err).split("\n").slice(0, 3).join(" | ");
    }

    const sim = createSimHasher();
    const samples: GoldenSample[] = [];
    const timeLimit = mg.timeLimit ?? deps.defaultTimeLimit;
    const maxTicks = Math.ceil((timeLimit + 1) * 60) + (opts.graceTicks ?? 60);
    const sample = () => {
      const s = {
        tick,
        rngDraws: draws,
        scores: Object.fromEntries([...scores.entries()].sort((a, b) => a[0] - b[0])),
        poses: characters.map((c) => poseOf(c.group)),
      };
      samples.push({ tick, sim: sim.add(s), scene: sceneHash(scene) });
    };

    if (!audit.setupError) {
      sample();
      while (!finished && tick < maxTicks) {
        tick++;
        for (const ch of characters) ch.update(FIXED_DT);
        if (!fw.tapClockIsSim()) fw.tickTapCooldown(FIXED_DT);
        playT += FIXED_DT;
        try {
          mg.update(FIXED_DT);
        } catch (err) {
          audit.updateError = `tick ${tick}: ${String((err as Error)?.stack ?? err).split("\n").slice(0, 3).join(" | ")}`;
          break;
        }
        if (!finished && playT > timeLimit) {
          finished = true;
          forced = true;
          ranking = forcedRanking([0, 1, 2, 3], matchSeed, turn, scores);
          endTick = tick;
          log(`forced ${ranking.join(",")}`);
        }
        if (tick % HASH_EVERY === 0 || finished) sample();
      }
    }
    try {
      mg.teardown();
    } catch (err) {
      notes.push(`teardown threw: ${String(err)}`);
    }
    if (scene.children.length > characters.length) {
      notes.push(`teardown left ${scene.children.length - characters.length} object(s) in the scene (the screen's exit sweep removes them today)`);
    }

    const coverage: "full" | "partial" = audit.setupError || audit.updateError || !finished ? "partial" : "full";
    if (audit.setupError) notes.push(`setup failed headless: ${audit.setupError}`);
    if (audit.updateError) notes.push(`update failed headless at ${audit.updateError}`);
    if (!finished) notes.push(`did not finish within ${maxTicks} ticks`);
    if (forced) notes.push("ended by the time-limit safety net (forcedRanking), as the live screen would");
    const flagged = [audit.mathRandom, audit.perfNow, audit.dateNow].flatMap((b, i) =>
      Object.entries(b)
        .filter(([file]) => file.startsWith("src/"))
        .map(([file, n]) => `${["Math.random", "performance.now", "Date.now"][i]} x${n} from ${file}`),
    );
    if (flagged.length) {
      notes.push(`ambient calls outside three.js (seeded/tick stand-ins in this harness; check they are cosmetic before online): ${flagged.join("; ")}`);
    }

    return {
      id,
      harness: HARNESS_VERSION,
      seed: { match: matchSeed, turn, round, value: seedValue },
      seats: ctx.players.map((p) => ({ id: p.id, kind: p.kind, controller: p.controller })),
      autoplay: true,
      rapier,
      dt: "1/60",
      hashEvery: HASH_EVERY,
      samples,
      result: {
        finished,
        forced,
        endTick,
        ranking,
        coinWinners,
        scores: Object.fromEntries([...scores.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => [String(k), typeof v === "number" ? Number(q2(v)) / 100 : v])),
        simHash: sim.value,
        sceneHash: samples.length ? samples[samples.length - 1].scene : "",
        rngDraws: draws,
      },
      events: { count: events.length, hash: (eventHash >>> 0).toString(16).padStart(8, "0"), first: events.slice(0, 12) },
      audit,
      coverage,
      notes,
    };
  } finally {
    Math.random = realRandom;
    performance.now = realPerf;
    Date.now = realDate;
  }
}

export { fnv1a, sampleText };
