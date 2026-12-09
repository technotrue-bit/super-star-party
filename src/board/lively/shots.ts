/**
 * SUPER STAR PARTY — party camera shots (lively board, slice 2).
 *
 * The board screen's camera block hands its follow position and look target
 * to applyCameraShots() every frame. Two layers ride on top of the follow:
 *
 * 1. Lively shots: a one-at-a-time queue of curved swoops (an orbit arc
 *    around the subject that dips in or climbs, blended over the follow
 *    camera and eased back). Triggered by bus events: star:buy,
 *    balloon:fly, happening:event, stamp:jackpot, squeeze:hug, and the
 *    first turn:start of the last five turns (once a match). All six are
 *    real event names in core/events.ts; nothing needed remapping.
 * 2. The dice/ceremony punch (`_punch`), applied last so it always wins.
 *    While a punch runs, or while ceremony.holdCamera holds the camera, no
 *    shot starts and an active one fades out over shotCancelTime.
 *
 * Shots never gate the turn loop: they are stepped from the render update
 * only, the turn loop never calls, awaits, or reads anything here, and every
 * shot has a fixed board-time length. Queued shots go stale (shotMaxWait /
 * shotMaxAge) and the queue drops its oldest entry when full.
 *
 * With `?lively=0`, `settings.lively.shots` off, or `?speed=` above
 * shotMaxSpeed, nothing is subscribed and only the punch runs (same math as
 * before). Under prefers-reduced-motion no shot plays. No per-frame
 * allocations.
 */
import * as THREE from "three";
import { bus } from "../../core/events";
import { match } from "../../core/game";
import { activeBoard } from "../registry";
import { settings, livelyEnabled, playSpeed, prefersReducedMotion } from "../../config/settings";

/** Shape of the board screen's `_punch` (dice roll / ceremony focus). */
export interface CameraPunch {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  t: number;
}

/** What a shot needs from the board: the world position of a space. */
export interface ShotBoard {
  spaceWorldPos(i: number): THREE.Vector3;
}

export type ShotKind = "star" | "balloon" | "happening" | "jackpot" | "hug" | "last5" | "gate";
export const SHOT_KINDS: readonly ShotKind[] = ["star", "balloon", "happening", "jackpot", "hug", "last5", "gate"];

interface ShotStyle {
  /** Board seconds; each fits inside the beat it plays in. */
  dur: number;
  /** Orbit swing around the subject (rad). */
  swing: number;
  /** Fraction of the horizontal distance closed at mid-shot (<0 backs off). */
  close: number;
  /** Height multiplier at mid-shot (<1 dips, >1 climbs). */
  rise: number;
  /** Look target height above the subject. */
  lookY: number;
}

const STYLES: Record<ShotKind, ShotStyle> = {
  // Star buy: handled by the staged Star Ceremony crane shot (kept in table for type completeness).
  star: { dur: 1.8, swing: 0.36, close: 0.28, rise: 0.86, lookY: 1.4 },
  // Balloon: smooth sweeping glance when the balloon relocates outside a Star Ceremony (e.g. Star Shift).
  balloon: { dur: 2.5, swing: -0.45, close: 0.34, rise: 0.94, lookY: 2.0 },
  // Happening: graceful framing drift during green/grumpus happenings.
  happening: { dur: 2.1, swing: 0.48, close: 0.28, rise: 0.84, lookY: 1.2 },
  jackpot: { dur: 1.7, swing: -0.36, close: 0.32, rise: 0.85, lookY: 1.3 },
  hug: { dur: 1.5, swing: 0.32, close: 0.28, rise: 0.86, lookY: 1.1 },
  // Last five turns: regal climbing panorama around the board during the LAST 5 TURNS banner.
  last5: { dur: 1.9, swing: 0.52, close: -0.1, rise: 1.22, lookY: 0.4 },
  // Funhouse Gate flipped: smooth look over at the gate.
  gate: { dur: 1.8, swing: -0.4, close: 0.32, rise: 0.88, lookY: 1.4 },
};

/** Debug counters for probes. Never read by gameplay. */
const stats = {
  requested: 0,
  fired: 0,
  completed: 0,
  cancelled: 0,
  dropped: 0,
  stale: 0,
  skipped: 0,
  byKind: Object.fromEntries(SHOT_KINDS.map((k) => [k, 0])) as Record<ShotKind, number>,
};

interface QueuedShot {
  kind: ShotKind;
  /** Space index the shot frames, or -1 for the follow camera's look target. */
  space: number;
  /** Board seconds since the trigger. */
  age: number;
  /** Board seconds spent waiting while the camera was free. */
  wait: number;
}

const L = settings.lively;
const QUEUE_MAX = Math.max(1, L.shotQueue);

// Fixed-size queue, kept in order at queue[0..qLen); entries are reused.
const queue: QueuedShot[] = Array.from({ length: QUEUE_MAX }, () => ({ kind: "star" as ShotKind, space: 0, age: 0, wait: 0 }));
let qLen = 0;

// Active shot.
let active = false;
let activeKind: ShotKind = "star";
let u = 0; // board seconds into the shot
let fade = 1; // 1 normally; ramps to 0 when a punch or hold cancels the shot
let cancelling = false;
const subject = new THREE.Vector3();
let az0 = 0;
let dist0 = 0;
let height0 = 0;

let wired = false;
let last5Done = false;

/** Scales every shot's orbit swing; tuned for velvety, comfortable motion. */
const SWING_SCALE = 0.34;

const scratch = new THREE.Vector3();
const lookTo = new THREE.Vector3();

/** Lively shots for this page load: lively on, shots on, not too fast. */
const shotsAllowed = livelyEnabled() && L.shots && playSpeed() <= L.shotMaxSpeed;

function playerSpace(pid: number): number {
  return match.players[pid]?.space ?? -1;
}

/** Remove queue[k], keeping order. */
function removeAt(k: number): QueuedShot {
  const out = queue[k];
  for (let j = k; j < qLen - 1; j++) queue[j] = queue[j + 1];
  queue[qLen - 1] = out;
  qLen--;
  return out;
}

function request(kind: ShotKind, space: number): void {
  stats.requested++;
  if (prefersReducedMotion()) {
    stats.skipped++;
    return;
  }
  // Coalesce: a second trigger for a shot already waiting just retargets it.
  for (let k = 0; k < qLen; k++) {
    if (queue[k].kind === kind) {
      queue[k].space = space;
      return;
    }
  }
  if (qLen === QUEUE_MAX) {
    removeAt(0);
    stats.dropped++;
  }
  const q = queue[qLen++];
  q.kind = kind;
  q.space = space;
  q.age = 0;
  q.wait = 0;
}

let gateTurn = -1;

function clearShots(): void {
  qLen = 0;
  active = false;
}

function wire(): void {
  if (wired) return;
  wired = true;
  // Note: star:buy & post-purchase balloon reveals are owned by the staged Star Ceremony
  // crane arc, so we avoid queueing a redundant post-ceremony shot that yanks the camera back.
  bus.on("balloon:fly", ({ to }) => request("balloon", to));
  bus.on("happening:event", ({ player }) => request("happening", playerSpace(player)));
  bus.on("stamp:jackpot", ({ player }) => request("jackpot", playerSpace(player)));
  bus.on("squeeze:hug", ({ space }) => request("hug", space));
  // match:start fires on every board entry (after each minigame too), so the
  // once-a-match latch re-arms on any turn before the last five instead.
  // The gate flips at the round rollover (often under a minigame); show it on
  // the first turn of the new round, when the board is back on screen.
  bus.on("board:gate", ({ turn }) => {
    gateTurn = turn;
  });
  bus.on("turn:start", ({ turn }) => {
    if (gateTurn === turn) {
      gateTurn = -1;
      const g = activeBoard().gate;
      if (g) request("gate", g.from);
    }
  });
  bus.on("turn:start", ({ turn }) => {
    if (match.totalTurns <= 0) return;
    if (turn < match.totalTurns - 4) {
      last5Done = false;
      return;
    }
    if (last5Done) return;
    last5Done = true;
    request("last5", -1);
  });
  // Leaving the board (minigame, results) drops everything in flight.
  bus.on("screen:change", ({ from }) => {
    if (from === "board") clearShots();
  });
}

function start(q: QueuedShot, board: ShotBoard, followPos: THREE.Vector3, followLook: THREE.Vector3): void {
  activeKind = q.kind;
  if (q.space < 0) subject.copy(followLook).setY(0);
  else subject.copy(board.spaceWorldPos(q.space));
  scratch.subVectors(followPos, subject);
  az0 = Math.atan2(scratch.x, scratch.z);
  dist0 = Math.hypot(scratch.x, scratch.z);
  height0 = scratch.y;
  u = 0;
  fade = 1;
  cancelling = false;
  active = true;
  stats.fired++;
  stats.byKind[activeKind]++;
}

/** C² quintic smootherstep: zero velocity & zero acceleration at entry/exit. */
function smooth(x: number): number {
  const c = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return c * c * c * (c * (c * 6 - 15) + 10);
}

/**
 * Step the lively shot (if any) over the follow camera, then the punch.
 * `pos`/`look` hold the follow camera on entry and the final camera on exit.
 * Returns the punch to keep (null once it has finished).
 */
export function applyCameraShots(
  dt: number,
  pos: THREE.Vector3,
  look: THREE.Vector3,
  punch: CameraPunch | null,
  held: boolean,
  board: ShotBoard | null | undefined
): CameraPunch | null {
  if (shotsAllowed) {
    wire();
    // Reduced motion switched on mid-match: drop everything, no fade.
    if (prefersReducedMotion()) clearShots();
    else stepShots(dt, pos, look, punch !== null || held, board ?? null);
  }
  return stepPunch(dt, pos, look, punch);
}

function stepShots(dt: number, pos: THREE.Vector3, look: THREE.Vector3, blocked: boolean, board: ShotBoard | null): void {
  // Age the queue; stale entries go. A hold or punch pauses the wait clock
  // (so a balloon shot can follow the star ceremony) but not the age cap.
  for (let k = 0; k < qLen; ) {
    const q = queue[k];
    q.age += dt;
    if (!blocked) q.wait += dt;
    if (q.age > L.shotMaxAge || q.wait > L.shotMaxWait) {
      removeAt(k);
      stats.stale++;
      continue;
    }
    k++;
  }

  if (active && blocked && !cancelling) {
    cancelling = true;
    stats.cancelled++;
  }
  if (!active && !blocked && qLen > 0 && board) {
    const q = removeAt(0);
    if (q.space < 0 && q.kind !== "last5") stats.stale++; // player left the match
    else start(q, board, pos, look);
  }
  if (!active) return;

  const s = STYLES[activeKind];
  u += dt;
  if (cancelling) fade -= dt / L.shotCancelTime;
  const x = u / s.dur;
  if (x >= 1 || fade <= 0) {
    active = false;
    if (!cancelling) stats.completed++;
    return;
  }

  // Blend weight: silky ease in over the first 28%, smooth cushion out over the last 34%.
  const w = smooth(x / 0.28) * (1 - smooth((x - 0.66) / 0.34)) * smooth(fade);
  // Orbit arc: gentle curved drift with clamped safe framing distance & elevation.
  const e = smooth(x);
  const bump = Math.sin(Math.PI * e);
  const az = az0 + s.swing * SWING_SCALE * e;
  const d = Math.max(9.5, dist0 * (1 - s.close * 0.65 * bump));
  const y = Math.max(7.8, height0 * (1 + (s.rise - 1) * 0.65 * bump));
  scratch.set(subject.x + Math.sin(az) * d, subject.y + y, subject.z + Math.cos(az) * d);
  lookTo.set(subject.x, subject.y + s.lookY, subject.z);
  pos.lerp(scratch, w);
  look.lerp(lookTo, w);
}

/** The board screen's dice/ceremony punch: a smooth lean in, hold, and back. */
function stepPunch(dt: number, pos: THREE.Vector3, look: THREE.Vector3, p: CameraPunch | null): CameraPunch | null {
  if (!p) return null;
  p.t += dt;
  // Smoothstep in, hold, smoothstep out: no sudden start or stop.
  let k: number;
  if (p.t < 0.6) k = smooth(p.t / 0.6);
  else if (p.t < 1.5) k = 1;
  else k = 1 - smooth((p.t - 1.5) / 0.65);
  pos.lerpVectors(pos, p.pos, k);
  look.lerpVectors(look, p.look, k);
  return p.t > 2.15 ? null : p;
}

/** Probe view of the shot queue. */
export function livelyShotsDebug(): {
  enabled: boolean;
  wired: boolean;
  active: ShotKind | null;
  queued: number;
  requested: number;
  fired: number;
  completed: number;
  cancelled: number;
  dropped: number;
  stale: number;
  skipped: number;
  byKind: Record<ShotKind, number>;
} {
  return {
    enabled: shotsAllowed,
    wired,
    active: active ? activeKind : null,
    queued: qLen,
    requested: stats.requested,
    fired: stats.fired,
    completed: stats.completed,
    cancelled: stats.cancelled,
    dropped: stats.dropped,
    stale: stats.stale,
    skipped: stats.skipped,
    byKind: { ...stats.byKind },
  };
}
