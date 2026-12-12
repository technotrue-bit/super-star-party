/**
 * SUPER STAR PARTY — the camera director.
 *
 * The board camera's layers, in one module, in a fixed order:
 *   1. base shot     the screen computes the ideal pose for a named shot
 *                    (overview, follow, followWalker, dicePunch, ceremonyHold,
 *                    reveal, aim) and passes it in;
 *   2. damping       one critically damped spring each for position and look,
 *                    settle time picked per shot;
 *   3. swoops        the lively shots and the dice punch (a callback);
 *   4. output spring a short spring over the composed pose;
 *   5. trauma shake  from the feel kit, added in camera space AFTER the output
 *                    spring (a 0.22 s spring would filter an 18 Hz shake away).
 *
 * Ceremonies request a shot by owner and must release it; a request that
 * outlives its beat by `watchdogGrace` seconds is released for them.
 * Minigames keep framing.ts / followCamera.ts and never shake (camera lock):
 * the feel kit's shake is zero outside board mode.
 *
 * Presentation only. No per-frame allocations.
 */
import * as THREE from "three";
import { shakeOffset } from "../feel/feel";
import { kitGates } from "../gates";

export type ShotName = "overview" | "follow" | "followWalker" | "dicePunch" | "ceremonyHold" | "reveal" | "aim";

export const CAM = {
  /** Seconds to settle: steady by default, gentler when aiming. */
  settle: 0.36,
  settleSoft: 0.75,
  /** Tighter while a token walks, so the camera keeps up (the lead covers the rest). */
  settleMove: 0.26,
  /** Toward a ceremony hold ("THE STAR IS HERE!"): there in about a second. */
  settleHold: 0.4,
  /** Final smoothing over swoops and punches. */
  outputSmooth: 0.22,
  /** Seconds of averaged walking velocity the camera aims ahead (≈ total smoothing lag). */
  leadTime: 0.48,
  /** Velocity averaging window (s): spans a couple of hops, so no per-hop bob. */
  leadAvg: 0.3,
  /** Lead never more than this (world units); a per-frame jump above leadJump is a teleport. */
  leadMax: 4,
  leadJump: 2.5,
  /** Share of the gap to the next two spaces the walk lead leans toward. */
  leanAhead: 0.25,
  /** A requested shot not released within beat + this many seconds is released. */
  watchdogGrace: 2,
  /**
   * Field of view (degrees) each shot breathes toward: a touch wider while a
   * token walks, closer for the dice, a ceremony and a star reveal.
   */
  fov: {
    overview: 44.5,
    follow: 44.5,
    followWalker: 46,
    dicePunch: 42.4,
    ceremonyHold: 40.5,
    reveal: 39.5,
    aim: 43,
  } satisfies Record<ShotName, number>,
  /**
   * Crane arcs: a move to a ceremony or star reveal lifts the camera on a
   * parabola mid-flight (lift = distance x k, clamped), so the player reads
   * the route; the way back lifts at most `back`. Moves under `minMove` don't
   * crane. The FOV opens by `breath` (big arcs) or `breathSmall` mid-flight.
   */
  crane: {
    reveal: { k: 0.21, min: 2.2, max: 9.5, back: 4.8 },
    ceremonyHold: { k: 0.09, min: 0.8, max: 4.2, back: 1.6 },
    minMove: 1,
    /**
     * An arc also ends on time (seconds = durBase + distance x durPerUnit,
     * clamped): a moving target (a walker) keeps the springs trailing it, so
     * distance alone could leave the camera lifted.
     */
    durBase: 0.6,
    durPerUnit: 0.015,
    durMin: 0.8,
    durMax: 1.4,
    bigArc: 3,
    breath: 2.6,
    breathSmall: 0.8,
  },
  /** Seconds the framed ground height takes to settle (stairs, ramps; hops never reach it). */
  groundSettle: 0.36,
  /** Seconds the FOV takes to settle on a new shot. */
  fovSettle: 0.42,
  /** FOV a reset snaps to when none is given. */
  fovDefault: 44.5,
} as const;

function dampAxis(cur: number, target: number, vel: { v: number }, omega: number, dt: number, k: number): number {
  const change = cur - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * k;
  return target + (change + temp) * k;
}

const axisVel = { v: 0 };

/**
 * Critically damped spring toward `target` (per axis), like Unity's
 * SmoothDamp: eases in AND out, never overshoots, and a target that jumps
 * never jerks the camera into motion. `vel` is kept between frames.
 */
export function smoothDampV(cur: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, smoothTime: number, dt: number): void {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  axisVel.v = vel.x;
  cur.x = dampAxis(cur.x, target.x, axisVel, omega, dt, k);
  vel.x = axisVel.v;
  axisVel.v = vel.y;
  cur.y = dampAxis(cur.y, target.y, axisVel, omega, dt, k);
  vel.y = axisVel.v;
  axisVel.v = vel.z;
  cur.z = dampAxis(cur.z, target.z, axisVel, omega, dt, k);
  vel.z = axisVel.v;
}

/**
 * Long moves (the next player across the board, the star reveal) settle
 * longer so they glide instead of whipping: about a second across a big board.
 */
export function settleFor(base: number, distance: number): number {
  return Math.max(base, Math.min(1.15, 0.25 + distance * 0.016));
}

export interface DirectorPose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  /** Vertical field of view (degrees). */
  fov: number;
  /** The crane arc's lift this frame (world units, 0 when no arc runs); already in `pos`. */
  lift: number;
  /** Camera roll (radians) from the shake; apply after lookAt. */
  roll: number;
}

export interface Director {
  /** Spring state after layer 2 (read-only for callers: punches lean from here). */
  readonly follow: { readonly pos: THREE.Vector3; readonly look: THREE.Vector3 };
  /** Spring state after layer 4, before shake (fov: the FOV spring). */
  readonly out: { readonly pos: THREE.Vector3; readonly look: THREE.Vector3; readonly fov: number };
  /**
   * Walk lead for the followWalker shot: the token's averaged velocity times
   * leadTime, leaning toward `ahead` (the next two spaces), capped at leadMax.
   * Returns a vector the director owns.
   */
  lead(token: THREE.Vector3 | null, id: number, dt: number, ahead?: THREE.Vector3 | null): THREE.Vector3;
  /**
   * The height to frame player `id` at: their ground height (the space under
   * them, not the hop's arc), eased so stairs glide. A new player or a reset snaps.
   */
  ground(y: number, id: number, dt: number): number;
  update(
    dt: number,
    shot: ShotName,
    idealPos: THREE.Vector3,
    idealLook: THREE.Vector3,
    swoop?: (dt: number, pos: THREE.Vector3, look: THREE.Vector3) => void,
  ): DirectorPose;
  /** `fov` (degrees) overrides the shot's FOV while this request is the top one. */
  request(owner: string, shot: "ceremonyHold" | "aim" | "reveal", beatSec: number, fov?: number): void;
  release(owner: string): void;
  active(): { owner: string; shot: ShotName } | null;
  /** Snap every layer to a pose (cuts, the intro flyover). Requests are kept. */
  reset(pos: THREE.Vector3, look: THREE.Vector3, fov?: number): void;
}

interface Request {
  owner: string;
  shot: "ceremonyHold" | "aim" | "reveal";
  beat: number;
  age: number;
  fov: number | undefined;
}

export function createDirector(opts: { onExpire(owner: string): void }): Director {
  const follow = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  const out = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: CAM.fovDefault as number };
  const fovVel = { v: 0 };
  const groundVel = { v: 0 };

  // Crane arc state: `pending` starts an arc on the next update (it needs the ideal pose).
  let cranePending: { kind: "reveal" | "ceremonyHold"; back: boolean } | null = null;
  let craneOn = false;
  let craneD0 = 1;
  let craneU = 0;
  let craneT = 0;
  let craneDur = 1;
  let craneArc = 0;
  let craneCarry = 0;
  let craneLift = 0;
  let craneBreath = 0;
  const startCrane = (shot: Request["shot"], back: boolean): void => {
    if (shot === "aim") return;
    cranePending = { kind: shot, back };
  };
  let groundY = 0;
  let groundPid = -1;
  const followVel = new THREE.Vector3();
  const lookVel = new THREE.Vector3();
  const outVel = new THREE.Vector3();
  const outLookVel = new THREE.Vector3();
  const res: DirectorPose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: CAM.fovDefault, lift: 0, roll: 0 };
  let ready = false;
  const requests: Request[] = [];
  let softT = 0;

  const tokVel = new THREE.Vector3();
  const tokPrev = new THREE.Vector3();
  let hasPrev = false;
  let tokPid = -1;
  const leadOut = new THREE.Vector3();
  const raw = new THREE.Vector3();
  const lean = new THREE.Vector3();

  const shake = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const upv = new THREE.Vector3();
  const WORLD_UP = new THREE.Vector3(0, 1, 0);

  const has = (shot: Request["shot"]): boolean => requests.some((r) => r.shot === shot);

  const reset = (pos: THREE.Vector3, look: THREE.Vector3, fov: number = CAM.fovDefault): void => {
    out.fov = fov;
    fovVel.v = 0;
    groundPid = -1;
    cranePending = null;
    craneOn = false;
    craneLift = 0;
    craneBreath = 0;
    follow.pos.copy(pos);
    follow.look.copy(look);
    out.pos.copy(pos);
    out.look.copy(look);
    followVel.set(0, 0, 0);
    lookVel.set(0, 0, 0);
    outVel.set(0, 0, 0);
    outLookVel.set(0, 0, 0);
    ready = true;
  };

  return {
    follow,
    out,
    reset,

    lead(token, id, dt, ahead) {
      leadOut.set(0, 0, 0);
      if (!token) return leadOut;
      const jumped = !hasPrev || tokPid !== id || tokPrev.distanceToSquared(token) > CAM.leadJump ** 2;
      if (jumped || dt <= 0) {
        tokVel.set(0, 0, 0);
      } else {
        raw.copy(token).sub(tokPrev).divideScalar(dt);
        raw.y = 0;
        tokVel.lerp(raw, 1 - Math.exp(-dt / CAM.leadAvg));
      }
      tokPrev.copy(token);
      hasPrev = true;
      tokPid = id;
      leadOut.copy(tokVel).multiplyScalar(CAM.leadTime);
      if (ahead) {
        lean.copy(ahead).sub(token).multiplyScalar(CAM.leanAhead);
        lean.y = 0;
        leadOut.add(lean);
      }
      if (leadOut.length() > CAM.leadMax) leadOut.setLength(CAM.leadMax);
      return leadOut;
    },

    ground(y, id, dt) {
      if (id !== groundPid || dt <= 0) {
        if (id !== groundPid) {
          groundY = y;
          groundVel.v = 0;
          groundPid = id;
        }
        return groundY;
      }
      const omega = 2 / CAM.groundSettle;
      const x = omega * dt;
      groundY = dampAxis(groundY, y, groundVel, omega, dt, 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x));
      return groundY;
    },

    request(owner, shot, beatSec, fov) {
      const i = requests.findIndex((r) => r.owner === owner);
      if (i >= 0) requests.splice(i, 1);
      requests.push({ owner, shot, beat: beatSec, age: 0, fov });
      startCrane(shot, false);
      if (shot === "aim") softT = 1.4; // glide there, not snap
    },

    release(owner) {
      const i = requests.findIndex((r) => r.owner === owner);
      if (i < 0) return;
      if (requests[i].shot === "aim") softT = 1.4; // and glide back
      startCrane(requests[i].shot, true);
      requests.splice(i, 1);
    },

    active() {
      const r = requests[requests.length - 1];
      return r ? { owner: r.owner, shot: r.shot } : null;
    },

    update(dt, shot, idealPos, idealLook, swoop) {
      if (!ready) reset(idealPos, idealLook);

      // Watchdog: a ceremony that forgot to release its shot.
      for (let i = requests.length - 1; i >= 0; i--) {
        const r = requests[i];
        r.age += dt;
        if (r.age > r.beat + CAM.watchdogGrace) {
          requests.splice(i, 1);
          startCrane(r.shot, true);
          opts.onExpire(r.owner);
        }
      }

      // Layer 2: damping. A hold arrives promptly; aiming and the glide back stay gentle.
      const hold = has("ceremonyHold");
      const aim = has("aim");
      if (hold) softT = 1.2;
      const soft = aim || hold || softT > 0;
      if (!aim && softT > 0) softT = Math.max(0, softT - dt);
      const walking = shot === "followWalker" && !aim && !hold;
      const base = hold ? CAM.settleHold : walking ? CAM.settleMove : soft ? CAM.settleSoft : CAM.settle;
      const settle = walking ? base : settleFor(base, follow.pos.distanceTo(idealPos));
      if (cranePending) {
        // A new arc starts where the last one is (carry), so the lift never jumps.
        const c = CAM.crane[cranePending.kind];
        const d0 = follow.pos.distanceTo(idealPos);
        const arc = d0 < CAM.crane.minMove ? 0 : Math.min(cranePending.back ? c.back : c.max, Math.max(cranePending.back ? 0 : c.min, d0 * c.k));
        craneCarry = craneLift;
        craneD0 = Math.max(d0, CAM.crane.minMove);
        craneU = 0;
        craneT = 0;
        craneDur = Math.min(CAM.crane.durMax, Math.max(CAM.crane.durMin, CAM.crane.durBase + d0 * CAM.crane.durPerUnit));
        craneArc = arc;
        craneOn = arc > 0 || craneCarry !== 0;
        cranePending = null;
      }
      smoothDampV(follow.pos, idealPos, followVel, settle, dt);
      smoothDampV(follow.look, idealLook, lookVel, settle, dt);

      // Layer 2b: the crane lift, added after the springs (it never feeds them).
      craneLift = 0;
      craneBreath = 0;
      if (craneOn) {
        craneT += dt;
        craneU = Math.max(craneU, 1 - follow.pos.distanceTo(idealPos) / craneD0, craneT / craneDur);
        if (craneU >= 0.999) {
          craneOn = false;
        } else if (!kitGates().reducedMotion) {
          const bell = Math.sin(Math.PI * craneU);
          craneLift = bell * craneArc + craneCarry * (1 - craneU);
          craneBreath = bell * (craneArc > CAM.crane.bigArc ? CAM.crane.breath : craneArc > 0 ? CAM.crane.breathSmall : 0);
        }
      }

      // Layer 3: swoops and punches.
      res.pos.copy(follow.pos);
      res.look.copy(follow.look);
      res.pos.y += craneLift;
      res.lift = craneLift;
      swoop?.(dt, res.pos, res.look);

      // Layer 4: output spring.
      smoothDampV(out.pos, res.pos, outVel, CAM.outputSmooth, dt);
      smoothDampV(out.look, res.look, outLookVel, CAM.outputSmooth, dt);
      res.pos.copy(out.pos);
      res.look.copy(out.look);
      res.roll = 0;

      // FOV: breathe toward the shot's (or the top request's) field of view.
      const top = requests[requests.length - 1];
      const fovTarget = top && top.shot === shot && top.fov !== undefined ? top.fov : CAM.fov[shot];
      const fOmega = 2 / CAM.fovSettle;
      const fx = fOmega * dt;
      out.fov = dampAxis(out.fov, fovTarget, fovVel, fOmega, dt, 1 / (1 + fx + 0.48 * fx * fx + 0.235 * fx * fx * fx));
      res.fov = out.fov + craneBreath;

      // Layer 5: trauma shake, in camera space (right / up), plus roll.
      shakeOffset(shake);
      if (shake.x !== 0 || shake.y !== 0 || shake.z !== 0) {
        fwd.copy(res.look).sub(res.pos);
        if (fwd.lengthSq() > 1e-12) {
          fwd.normalize();
          right.crossVectors(fwd, WORLD_UP);
          if (right.lengthSq() < 1e-12) right.set(1, 0, 0);
          right.normalize();
          upv.crossVectors(right, fwd);
          res.pos.addScaledVector(right, shake.x).addScaledVector(upv, shake.y);
          res.look.addScaledVector(right, shake.x).addScaledVector(upv, shake.y);
          res.roll = shake.z;
        }
      }
      return res;
    },
  };
}
