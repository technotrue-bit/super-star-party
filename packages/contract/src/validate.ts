/**
 * Runtime validators. Every message is checked on receipt; a message that fails
 * is a `contract` crash, never applied. Validators never throw and never mutate.
 */
import type {
  MgDown,
  MgInput,
  MgResult,
  MgSeat,
  MgStamped,
  MgStart,
  MgUp,
} from "./types";
import {
  MAX_AVATAR_PNG_CHARS,
  MAX_FRAME_INPUTS,
  MAX_MESSAGE_CHARS,
  MAX_ROUND_ID_CHARS,
  MAX_START_CHARS,
  MG_CONTRACT_VERSION,
} from "./version";

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

type Obj = Record<string, unknown>;

const ok = <T>(value: T): Checked<T> => ({ ok: true, value });
const bad = <T>(error: string): Checked<T> => ({ ok: false, error });

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => isNum(v) && Number.isInteger(v);
const isStr = (v: unknown, max = 256): v is string => typeof v === "string" && v.length <= max;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isUnit = (v: unknown): v is number => isNum(v) && v >= -0.5 && v <= 1.5; // normalized screen coords, with slack for edge drags
const optNum = (v: unknown): boolean => v === undefined || isNum(v);

function sizeOf(v: unknown): number {
  try {
    return JSON.stringify(v)?.length ?? Infinity;
  } catch {
    return Infinity;
  }
}

export function isRoundId(v: unknown): v is string {
  return isStr(v, MAX_ROUND_ID_CHARS) && v.length > 0;
}

const SEAT_IDS = [0, 1, 2, 3] as const;
const CONTROLS = new Set(["local", "remote", "cpu"]);
const FORMATS = new Set(["ffa", "1v3", "2v2", "1v1"]);
const EFFECTS = new Set(["off", "low", "high"]);
const PHASES = new Set(["load", "setup", "sim", "render", "gl", "watchdog", "net", "contract"]);
const KEYS = new Set(["up", "down", "left", "right", "confirm"]);

function checkSeat(s: unknown, i: number): string | null {
  if (!isObj(s)) return `seats[${i}] is not an object`;
  if (!isInt(s.id) || s.id < 0 || s.id > 3) return `seats[${i}].id must be 0..3`;
  if (!isStr(s.kind, 32) || !s.kind) return `seats[${i}].kind`;
  if (!isStr(s.name, 64)) return `seats[${i}].name`;
  if (!isStr(s.color, 32)) return `seats[${i}].color`;
  if (!CONTROLS.has(s.control as string)) return `seats[${i}].control`;
  if (s.avatarPng !== undefined && (!isStr(s.avatarPng, MAX_AVATAR_PNG_CHARS) || !s.avatarPng.startsWith("data:image/png"))) {
    return `seats[${i}].avatarPng`;
  }
  return null;
}

/** Check an MgStart. Wrong `v` is reported with the prefix "version" so the board can show "Refresh". */
export function validateStart(m: unknown): Checked<MgStart> {
  if (!isObj(m) || m.type !== "start") return bad("not a start message");
  if (m.v !== MG_CONTRACT_VERSION) return bad(`version mismatch: got ${String(m.v)}, want ${MG_CONTRACT_VERSION}`);
  if (sizeOf(m) > MAX_START_CHARS) return bad("start message too large");
  if (!isRoundId(m.roundId)) return bad("roundId");
  if (m.attempt !== 1 && m.attempt !== 2) return bad("attempt must be 1 or 2");
  if (!isStr(m.minigameId, 64) || !/^[a-z0-9_]+$/.test(m.minigameId)) return bad("minigameId");
  if (!isInt(m.seed) || m.seed < 0 || m.seed > 0xffffffff) return bad("seed must be a uint32");
  if (!Array.isArray(m.seats) || m.seats.length !== 4) return bad("seats must have 4 entries");
  for (let i = 0; i < 4; i++) {
    const err = checkSeat(m.seats[i], i);
    if (err) return bad(err);
  }
  const ids = new Set((m.seats as MgSeat[]).map((s) => s.id));
  if (ids.size !== 4) return bad("seat ids must be distinct");
  if (!FORMATS.has(m.format as string)) return bad("format");
  if (!isNum(m.cpuSkill) || m.cpuSkill <= 0 || m.cpuSkill > 4) return bad("cpuSkill");
  if (!isBool(m.online) || !isBool(m.practice)) return bad("online/practice");
  if (m.online && m.practice) return bad("online rounds have no practice beat");
  if (!isNum(m.timeLimitSec) || m.timeLimitSec <= 0 || m.timeLimitSec > 600) return bad("timeLimitSec");
  if (!isInt(m.inputDelayTicks) || m.inputDelayTicks < 0 || m.inputDelayTicks > 60) return bad("inputDelayTicks");
  const v = m.view;
  if (!isObj(v) || !isNum(v.w) || !isNum(v.h) || !isNum(v.dpr) || v.w <= 0 || v.h <= 0 || v.dpr <= 0) return bad("view");
  if (!isBool(v.touch) || !EFFECTS.has(v.effects as string)) return bad("view.touch/effects");
  if (m.testFlags !== undefined && (!isObj(m.testFlags) || (m.testFlags.freezeCpu !== undefined && !isBool(m.testFlags.freezeCpu)))) {
    return bad("testFlags");
  }
  return ok(m as unknown as MgStart);
}

export function validateInput(e: unknown): Checked<MgInput> {
  if (!isObj(e)) return bad("input is not an object");
  switch (e.k) {
    case "pointer":
      return isUnit(e.x) && isUnit(e.y) && isBool(e.down) ? ok(e as MgInput) : bad("pointer");
    case "drag":
      return isUnit(e.x) && isUnit(e.y) ? ok(e as MgInput) : bad("drag");
    case "key":
      return KEYS.has(e.action as string) ? ok(e as MgInput) : bad("key.action");
    case "stick":
      return isNum(e.x) && isNum(e.y) && Math.abs(e.x) <= 1.5 && Math.abs(e.y) <= 1.5 ? ok(e as MgInput) : bad("stick");
    case "hold":
      return isBool(e.down) && isNum(e.heldSec) && e.heldSec >= 0 && e.heldSec <= 60 ? ok(e as MgInput) : bad("hold");
    case "swipe":
      return isNum(e.dx) && isNum(e.dy) && isNum(e.power) && e.power >= 0 && e.power <= 1 ? ok(e as MgInput) : bad("swipe");
    case "button":
      return (e.which === "a" || e.which === "b") && isBool(e.down) ? ok(e as MgInput) : bad("button");
    case "dial":
      return isNum(e.deltaRad) && Math.abs(e.deltaRad) <= 64 ? ok(e as MgInput) : bad("dial");
    case "draw":
      return (e.phase === "start" || e.phase === "move" || e.phase === "end") && isUnit(e.x) && isUnit(e.y)
        ? ok(e as MgInput)
        : bad("draw");
    case "takeover":
      return e.control === "cpu" ? ok(e as MgInput) : bad("takeover");
    default:
      return bad(`unknown input kind ${String(e.k)}`);
  }
}

export function validateStamped(s: unknown): Checked<MgStamped> {
  if (!isObj(s)) return bad("stamped input is not an object");
  if (!isInt(s.tick) || s.tick < 0) return bad("tick");
  if (!isInt(s.seat) || s.seat < 0 || s.seat > 3) return bad("seat");
  const ev = validateInput(s.ev);
  return ev.ok ? ok(s as unknown as MgStamped) : bad(ev.error);
}

/** True when `ranking` is a permutation of `seatIds`. */
export function isPermutation(ranking: readonly number[], seatIds: readonly number[]): boolean {
  if (ranking.length !== seatIds.length) return false;
  const want = new Set(seatIds);
  const seen = new Set<number>();
  for (const id of ranking) {
    if (!want.has(id) || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

/** Check a result against the round it claims to finish. */
export function validateResult(m: unknown, seatIds: readonly number[] = SEAT_IDS): Checked<MgResult> {
  if (!isObj(m) || m.type !== "result") return bad("not a result message");
  if (!isRoundId(m.roundId)) return bad("roundId");
  if (m.attempt !== 1 && m.attempt !== 2) return bad("attempt");
  if (!isInt(m.endTick) || m.endTick < 0) return bad("endTick");
  if (!Array.isArray(m.ranking) || !m.ranking.every(isInt)) return bad("ranking");
  if (!isPermutation(m.ranking as number[], seatIds)) return bad("ranking is not a permutation of the seats");
  if (m.coinWinners !== undefined) {
    if (!Array.isArray(m.coinWinners) || !m.coinWinners.every(isInt)) return bad("coinWinners");
    const cw = m.coinWinners as number[];
    if (cw.length === 0 || cw.length > seatIds.length) return bad("coinWinners size");
    if (new Set(cw).size !== cw.length || !cw.every((id) => seatIds.includes(id))) return bad("coinWinners must be distinct seats");
  }
  if (m.scores !== undefined) {
    if (!isObj(m.scores)) return bad("scores");
    for (const [k, v] of Object.entries(m.scores)) {
      if (!/^[0-3]$/.test(k)) return bad("scores key");
      if (!(isNum(v) || isStr(v, 16))) return bad("scores value");
    }
  }
  if (!isStr(m.simHash, 16) || !/^[0-9a-f]{8}$/.test(m.simHash)) return bad("simHash");
  if (m.forced !== undefined && !isBool(m.forced)) return bad("forced");
  return ok(m as unknown as MgResult);
}

/** Check any runtime -> board message. */
export function validateUp(m: unknown, seatIds: readonly number[] = SEAT_IDS): Checked<MgUp> {
  if (!isObj(m)) return bad("message is not an object");
  if (sizeOf(m) > MAX_MESSAGE_CHARS) return bad("message too large");
  switch (m.type) {
    case "ready":
      if (m.v !== MG_CONTRACT_VERSION) return bad(`version mismatch: got ${String(m.v)}, want ${MG_CONTRACT_VERSION}`);
      if (!isStr(m.id, 64)) return bad("ready.id");
      if (m.rapier !== undefined && !isBool(m.rapier)) return bad("ready.rapier");
      return ok(m as unknown as MgUp);
    case "hb":
      return isInt(m.tick) && m.tick >= 0 && isNum(m.fps) && m.fps >= 0 ? ok(m as unknown as MgUp) : bad("hb");
    case "input": {
      if (!isRoundId(m.roundId)) return bad("roundId");
      const s = validateStamped({ tick: m.tick, seat: m.seat, ev: m.ev });
      return s.ok ? ok(m as unknown as MgUp) : bad(s.error);
    }
    case "sfx":
      if (!isStr(m.name, 64) || !m.name) return bad("sfx.name");
      if (!optNum(m.volume) || !optNum(m.pitch) || !optNum(m.rate)) return bad("sfx options");
      if (m.volume !== undefined && ((m.volume as number) < 0 || (m.volume as number) > 4)) return bad("sfx.volume");
      return ok(m as unknown as MgUp);
    case "music":
      if (m.intensity !== undefined && (!isNum(m.intensity) || m.intensity < 0 || m.intensity > 1)) return bad("music.intensity");
      if (m.theme !== undefined && !isStr(m.theme, 64)) return bad("music.theme");
      return ok(m as unknown as MgUp);
    case "hash":
      if (!isRoundId(m.roundId) || !isInt(m.tick) || m.tick < 0) return bad("hash");
      return isStr(m.hash, 16) && /^[0-9a-f]{8}$/.test(m.hash) ? ok(m as unknown as MgUp) : bad("hash.hash");
    case "result":
      return validateResult(m, seatIds) as Checked<MgUp>;
    case "crash":
      if (!isRoundId(m.roundId) && m.roundId !== "") return bad("roundId");
      if (!isInt(m.attempt) || (m.attempt as number) < 0 || (m.attempt as number) > 2) return bad("attempt");
      if (!PHASES.has(m.phase as string)) return bad("crash.phase");
      if (!isStr(m.message, 2000)) return bad("crash.message");
      if (m.tick !== undefined && (!isInt(m.tick) || m.tick < 0)) return bad("crash.tick");
      return ok(m as unknown as MgUp);
    default:
      return bad(`unknown message type ${String(m.type)}`);
  }
}

/** Check any board -> runtime message. */
export function validateDown(m: unknown): Checked<MgDown> {
  if (!isObj(m)) return bad("message is not an object");
  switch (m.type) {
    case "start":
      return validateStart(m) as Checked<MgDown>;
    case "frame": {
      if (sizeOf(m) > MAX_MESSAGE_CHARS * 4) return bad("frame too large");
      if (!isRoundId(m.roundId) || !isInt(m.toTick) || m.toTick < 0) return bad("frame");
      if (!Array.isArray(m.inputs) || m.inputs.length > MAX_FRAME_INPUTS) return bad("frame.inputs");
      let last = -1;
      for (const s of m.inputs) {
        const c = validateStamped(s);
        if (!c.ok) return bad(`frame.inputs: ${c.error}`);
        if (c.value.tick > (m.toTick as number)) return bad("frame input after toTick");
        if (c.value.tick < last) return bad("frame inputs out of tick order");
        last = c.value.tick;
      }
      return ok(m as unknown as MgDown);
    }
    case "view":
      return isNum(m.w) && isNum(m.h) && isNum(m.dpr) && m.w > 0 && m.h > 0 && m.dpr > 0 ? ok(m as unknown as MgDown) : bad("view");
    case "abort":
      return isRoundId(m.roundId) ? ok(m as unknown as MgDown) : bad("abort.roundId");
    default:
      return bad(`unknown message type ${String(m.type)}`);
  }
}

/**
 * Stale filter: a message from an older round or attempt (a frame that was torn
 * down late) is ignored, not treated as a crash.
 */
export function isCurrent(m: { roundId?: unknown; attempt?: unknown }, roundId: string, attempt: number): boolean {
  if (m.roundId !== roundId) return false;
  if (m.attempt !== undefined && m.attempt !== attempt) return false;
  return true;
}
