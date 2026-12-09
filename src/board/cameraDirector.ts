/**
 * SUPER STAR PARTY — Board Camera Director.
 *
 * Replaces double-cascaded springs, stale punch snapshots, and hard FOV snaps
 * with a single cohesive, critically damped Nintendo-grade party camera:
 * - Zero-jitter walking follow: tracks ground height separately (no per-hop
 *   vertical bobbing) and glides ahead along the planned board path tangent
 *   instead of differentiating jerky easeOutCubic hop deltas.
 * - Parabolic crane arcs for Star Reveals & Star Peeks: gracefully lifts
 *   mid-flight across the board so the player reads the route to the next star,
 *   settles into a lush 3/4 hero vantage with slow showcase drift, and returns
 *   smoothly along a cushioned arc in the SAME viewing hemisphere (never 180°
 *   flipping the player's mental map).
 * - Smooth FOV breathing across idle, walking, dice anticipation, event focus,
 *   and star ceremonies — zero abrupt projection pops.
 * - Zero per-frame heap allocations; deterministic and presentation-only.
 */
import * as THREE from "three";

export type CameraHoldKind = "star-ceremony" | "star-reveal" | "star-peek" | "custom";

export interface CameraFrameInput {
  dt: number;
  time: number;
  phase: string;
  /** Active player's live world position (same-frame updated!). */
  playerPos: THREE.Vector3;
  /** True when the active player is actively hopping/gliding along tiles. */
  isWalking: boolean;
  /** Character's true tile/floor ground Y (free of transient hop arc bounce). */
  groundY: number;
  /** Optional unit/scaled look-ahead direction along the upcoming board path (XZ). */
  pathLookAhead: THREE.Vector3 | null;
  /** Overview pose for non-turn / fallback phases. */
  overviewPos: THREE.Vector3;
  overviewLook: THREE.Vector3;
  /** Reduced motion accessibility flag. */
  reducedMotion: boolean;
  /** Current active player id (detects turn handoffs for gentle cross-board glides). */
  playerId: number;
}

export interface CameraOutput {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
}

/** C² quintic smoothstep: zero velocity AND zero acceleration at both endpoints. */
export function smootherstep(x: number): number {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Critically damped spring for a scalar (eases in/out, never overshoots). */
export function smoothDampScalar(
  cur: number,
  target: number,
  velRef: { v: number },
  smoothTime: number,
  dt: number,
): number {
  if (dt <= 0) return cur;
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (velRef.v + omega * change) * dt;
  velRef.v = (velRef.v - omega * temp) * k;
  return target + (change + temp) * k;
}

/** Critically damped spring for a 3D vector (per axis, zero allocations). */
export function smoothDampVec3(
  cur: THREE.Vector3,
  target: THREE.Vector3,
  vel: THREE.Vector3,
  smoothTime: number,
  dt: number,
): void {
  if (dt <= 0) return;
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

  const cx = cur.x - target.x;
  const tx = (vel.x + omega * cx) * dt;
  vel.x = (vel.x - omega * tx) * k;
  cur.x = target.x + (cx + tx) * k;

  const cy = cur.y - target.y;
  const ty = (vel.y + omega * cy) * dt;
  vel.y = (vel.y - omega * ty) * k;
  cur.y = target.y + (cy + ty) * k;

  const cz = cur.z - target.z;
  const tz = (vel.z + omega * cz) * dt;
  vel.z = (vel.z - omega * tz) * k;
  cur.z = target.z + (cz + tz) * k;
}

/**
 * Default north-side cozy 3/4 party framing of a subject standing at `at`.
 * Slightly warmer, deeper angle than raw top-down while keeping surrounding
 * tiles, forks, and landmarks clearly readable.
 */
export function computeFollowPose(
  at: THREE.Vector3,
  outPos: THREE.Vector3,
  outLook: THREE.Vector3,
  walking = false,
): void {
  const height = walking ? 17.2 : 16.0;
  const back = walking ? 14.6 : 13.8;
  const lookY = walking ? 1.55 : 1.7;
  outPos.set(at.x, at.y + height, at.z - back);
  outLook.set(at.x, at.y + lookY, at.z);
}

/**
 * Hero close-up framing in the SAME viewing hemisphere as `computeFollowPose`
 * (north-side `-Z`), so star reveals & ceremonies never 180° disorient the player.
 */
export function computeHeroPose(
  lookTarget: THREE.Vector3,
  kind: CameraHoldKind,
  driftPhase: number,
  outPos: THREE.Vector3,
  outLook: THREE.Vector3,
): number {
  outLook.copy(lookTarget);
  const sway = Math.sin(driftPhase) * 0.13; // gentle ±7.5° showcase arc
  if (kind === "star-reveal" || kind === "star-peek") {
    const dist = 12.6;
    const height = 10.6;
    const az = Math.PI + 0.18 + sway; // north-side 3/4 with lush diagonal depth
    outPos.set(
      lookTarget.x + Math.sin(az) * dist,
      lookTarget.y + height,
      lookTarget.z + Math.cos(az) * dist,
    );
    return 39.5;
  }
  if (kind === "star-ceremony") {
    const dist = 11.4;
    const height = 9.8;
    const az = Math.PI - 0.14 + sway * 0.85;
    outPos.set(
      lookTarget.x + Math.sin(az) * dist,
      lookTarget.y + height,
      lookTarget.z + Math.cos(az) * dist,
    );
    return 40.5;
  }
  const dist = 12.4;
  const height = 11.2;
  outPos.set(lookTarget.x, lookTarget.y + height, lookTarget.z - dist);
  return 42.0;
}

interface HoldState {
  kind: CameraHoldKind;
  look: THREE.Vector3;
  customPos: THREE.Vector3 | null;
  fov: number;
  elapsed: number;
  /** Crane arc start pose captured at the moment the hold began. */
  startPos: THREE.Vector3;
  startLook: THREE.Vector3;
  startFov: number;
  glideDur: number;
  arcLift: number;
  /** Optional auto-release timer (used by interactive Star Peek). */
  autoReleaseAfter: number | null;
}

interface ReturnArcState {
  elapsed: number;
  dur: number;
  arcLift: number;
  startPos: THREE.Vector3;
  startLook: THREE.Vector3;
  startFov: number;
}

interface FocusBeat {
  target: THREE.Vector3;
  /** Fraction to lean closer (0..0.28). */
  zoom: number;
  /** FOV drop in degrees (0..3.5). */
  fovDrop: number;
  elapsed: number;
  inDur: number;
  holdDur: number;
  outDur: number;
  /** If true, smoothly yields the moment the character begins walking. */
  yieldOnWalk: boolean;
  yielding: boolean;
  yieldWeight: number;
}

export class BoardCameraDirector {
  readonly pos = new THREE.Vector3();
  readonly look = new THREE.Vector3();
  fov = 44.5;

  private readonly posVel = new THREE.Vector3();
  private readonly lookVel = new THREE.Vector3();
  private readonly fovVel = { v: 0 };

  // Smooth ground height & path lead tracking (completely decouples hop bounce from camera)
  private smoothGroundY = 0;
  private groundYInit = false;
  private readonly groundYVel = { v: 0 };
  private readonly smoothLead = new THREE.Vector3();
  private readonly leadVel = new THREE.Vector3();

  // Turn handoff & walk-state transition smoothing
  private lastPlayerId = -1;
  private handoffSoftT = 0;
  private aimTarget: THREE.Vector3 | null = null;
  private aimSoftT = 0;

  // Active cinematic overrides
  private hold: HoldState | null = null;
  private returnArc: ReturnArcState | null = null;
  private focus: FocusBeat | null = null;

  // Scratch vectors (zero per-frame allocations)
  private readonly _subject = new THREE.Vector3();
  private readonly _desiredPos = new THREE.Vector3();
  private readonly _desiredLook = new THREE.Vector3();
  private readonly _heroPos = new THREE.Vector3();
  private readonly _heroLook = new THREE.Vector3();
  private readonly _leadTarget = new THREE.Vector3();
  private readonly _out: CameraOutput = { pos: this.pos, look: this.look, fov: this.fov };

  /** Immediately snap internal springs to an external pose (e.g. after intro flyover or map close). */
  snapTo(pos: THREE.Vector3, look: THREE.Vector3, fov = 44.5): void {
    this.pos.copy(pos);
    this.look.copy(look);
    this.fov = fov;
    this.posVel.set(0, 0, 0);
    this.lookVel.set(0, 0, 0);
    this.fovVel.v = 0;
    this.smoothLead.set(0, 0, 0);
    this.leadVel.set(0, 0, 0);
    this.groundYInit = false;
  }

  /** True when a sustained ceremony, star reveal, or star peek owns the framing. */
  isHolding(): boolean {
    return this.hold !== null;
  }

  /** True when an interactive Star Peek is currently running. */
  isPeekingStar(): boolean {
    return this.hold?.kind === "star-peek";
  }

  /** Trigger a crisp, joyous dice-roll anticipation lean that yields cleanly when walking starts. */
  triggerDiceLean(target: THREE.Vector3): void {
    this.focus = {
      target: target.clone(),
      zoom: 0.13,
      fovDrop: 2.1,
      elapsed: 0,
      inDur: 0.34,
      holdDur: 0.55,
      outDur: 0.55,
      yieldOnWalk: true,
      yielding: false,
      yieldWeight: 1,
    };
  }

  /** Trigger a gentle, readable event focus beat (red space, hidden block, grumpus, star grab). */
  triggerEventFocus(target: THREE.Vector3, intensity: number): void {
    const k = Math.min(1, Math.max(0, intensity));
    this.focus = {
      target: target.clone(),
      zoom: 0.08 + k * 0.2,
      fovDrop: 1.0 + k * 2.4,
      elapsed: 0,
      inDur: 0.42,
      holdDur: 0.85,
      outDur: 0.65,
      yieldOnWalk: false,
      yielding: false,
      yieldWeight: 1,
    };
  }

  /** Smoothly aim the follow camera toward a world point (orb aim/throw); null glides back. */
  setAimTarget(target: THREE.Vector3 | null): void {
    this.aimTarget = target ? target.clone() : null;
    this.aimSoftT = 1.25;
  }

  /**
   * Hold the camera on a cinematic subject (Star Reveal, Star Ceremony, or Star Peek).
   * Flies a smooth parabolic crane arc from the current camera pose to the hero framing,
   * never snapping FOV or flipping board hemispheres.
   */
  beginHold(opts: {
    kind: CameraHoldKind;
    look: THREE.Vector3;
    pos?: THREE.Vector3;
    fov?: number;
    autoReleaseAfter?: number;
  }): void {
    // Cancel any outgoing return arc and stale focus beat so motions never collide
    this.returnArc = null;
    this.focus = null;

    const targetFov =
      opts.fov ??
      (opts.kind === "star-reveal" || opts.kind === "star-peek"
        ? 39.5
        : opts.kind === "star-ceremony"
          ? 40.5
          : 42.0);

    // Estimate travel distance for natural crane glide duration & parabolic arc lift
    computeHeroPose(opts.look, opts.kind, 0, this._heroPos, this._heroLook);
    const destPos = opts.kind === "custom" && opts.pos ? opts.pos : this._heroPos;
    const dist = this.pos.distanceTo(destPos);

    const isStarFlight = opts.kind === "star-reveal" || opts.kind === "star-peek";
    const glideDur = isStarFlight
      ? Math.min(1.38, Math.max(0.82, 0.62 + dist * 0.015))
      : Math.min(1.05, Math.max(0.55, 0.42 + dist * 0.012));
    const arcLift = isStarFlight
      ? Math.min(9.5, Math.max(2.2, dist * 0.21))
      : Math.min(4.2, Math.max(0.8, dist * 0.09));

    this.hold = {
      kind: opts.kind,
      look: opts.look.clone(),
      customPos: opts.kind === "custom" && opts.pos ? opts.pos.clone() : null,
      fov: targetFov,
      elapsed: 0,
      startPos: this.pos.clone(),
      startLook: this.look.clone(),
      startFov: this.fov,
      glideDur,
      arcLift,
      autoReleaseAfter: opts.autoReleaseAfter ?? null,
    };
  }

  /**
   * Smoothly release any active hold back to the follow camera along a cushioned
   * return crane arc (no snap, no FOV pop).
   */
  releaseHold(immediate = false): void {
    if (!this.hold) return;
    const wasStar = this.hold.kind === "star-reveal" || this.hold.kind === "star-peek";
    this.hold = null;
    if (immediate) {
      this.returnArc = null;
      return;
    }
    this.returnArc = {
      elapsed: 0,
      dur: wasStar ? 1.02 : 0.72,
      arcLift: wasStar ? 4.8 : 1.6,
      startPos: this.pos.clone(),
      startLook: this.look.clone(),
      startFov: this.fov,
    };
    this.handoffSoftT = 0.85;
  }

  /** Advance the camera director one frame and return the smoothed pose + FOV. */
  update(input: CameraFrameInput): CameraOutput {
    const dt = Math.min(0.05, Math.max(0, input.dt));
    const reduced = input.reducedMotion;

    // 1. Compute the base follow / overview desired pose
    const isTurnPhase =
      input.phase === "idle" ||
      input.phase === "dice" ||
      input.phase === "moving" ||
      input.phase === "space-effect";

    let desiredFov = 44.5;

    if (isTurnPhase) {
      // Detect turn handoff across players for a serene glide instead of a whip
      if (this.lastPlayerId !== -1 && this.lastPlayerId !== input.playerId) {
        this.handoffSoftT = 1.1;
        this.smoothLead.multiplyScalar(0.25);
        this.leadVel.set(0, 0, 0);
      }
      this.lastPlayerId = input.playerId;

      // Track ground height smoothly so hop arcs / stairs never bob the camera vertically
      if (!this.groundYInit) {
        this.smoothGroundY = input.groundY;
        this.groundYInit = true;
      } else {
        this.smoothGroundY = smoothDampScalar(
          this.smoothGroundY,
          input.groundY,
          this.groundYVel,
          0.36,
          dt,
        );
      }

      // Compute silky path look-ahead while walking (zero per-hop velocity surge!)
      if (input.isWalking && !this.aimTarget && !reduced && input.pathLookAhead) {
        this._leadTarget.copy(input.pathLookAhead).setY(0);
        const len = this._leadTarget.length();
        if (len > 3.6) this._leadTarget.multiplyScalar(3.6 / len);
      } else {
        this._leadTarget.set(0, 0, 0);
      }
      smoothDampVec3(
        this.smoothLead,
        this._leadTarget,
        this.leadVel,
        input.isWalking ? 0.42 : 0.52,
        dt,
      );

      if (this.aimTarget) {
        this._subject.copy(this.aimTarget);
      } else {
        this._subject.set(
          input.playerPos.x + this.smoothLead.x,
          this.smoothGroundY,
          input.playerPos.z + this.smoothLead.z,
        );
      }

      computeFollowPose(this._subject, this._desiredPos, this._desiredLook, input.isWalking);
      desiredFov = this.aimTarget ? 43.0 : input.isWalking ? 46.0 : 44.5;

      // Subtle, plush idle breathing so the scene feels alive while waiting to roll
      if (!input.isWalking && !reduced && !this.aimTarget) {
        const breathX = Math.sin(input.time * 0.42) * 0.16;
        const breathY = Math.sin(input.time * 0.61 + 0.7) * 0.11;
        this._desiredPos.x += breathX;
        this._desiredPos.y += breathY;
      }
    } else if (input.phase === "minigame") {
      const radius = 38;
      const angle = input.time * 0.22;
      this._desiredPos.set(
        Math.cos(angle) * radius,
        22 + Math.sin(input.time * 0.35) * 1.6,
        Math.sin(angle) * radius * 0.72,
      );
      this._desiredLook.set(0, 6.5, 0);
      desiredFov = 45.0;
    } else {
      this._desiredPos.copy(input.overviewPos);
      this._desiredLook.copy(input.overviewLook);
      if (!reduced) {
        this._desiredPos.y += Math.sin(input.time * 0.25) * 0.12;
        this._desiredPos.x += Math.cos(input.time * 0.19) * 0.14;
      }
      desiredFov = 45.0;
    }

    // 2. Apply active event focus / dice lean relative to live follow framing
    if (this.focus && !this.hold) {
      const f = this.focus;
      if (f.yieldOnWalk && input.isWalking) f.yielding = true;
      f.elapsed += dt;
      if (f.yielding) {
        f.yieldWeight = Math.max(0, f.yieldWeight - dt / 0.28);
      }
      const total = f.inDur + f.holdDur + f.outDur;
      if (f.elapsed >= total || f.yieldWeight <= 0) {
        this.focus = null;
      } else {
        let env: number;
        if (f.elapsed < f.inDur) env = smootherstep(f.elapsed / f.inDur);
        else if (f.elapsed < f.inDur + f.holdDur) env = 1;
        else env = 1 - smootherstep((f.elapsed - f.inDur - f.holdDur) / f.outDur);
        const w = env * smootherstep(f.yieldWeight) * (reduced ? 0.35 : 1);
        this._desiredPos.lerp(f.target, f.zoom * w);
        this._desiredLook.lerp(f.target, Math.min(0.45, f.zoom * 1.65) * w);
        desiredFov -= f.fovDrop * w;
      }
    }

    // 3. Handle sustained Hold (Star Reveal / Star Ceremony / Star Peek) with parabolic crane arc
    if (this.hold) {
      const h = this.hold;
      h.elapsed += dt;

      if (h.autoReleaseAfter !== null && h.elapsed >= h.autoReleaseAfter) {
        this.releaseHold(false);
      }
    }

    if (this.hold) {
      const h = this.hold;
      const driftTime = Math.max(0, h.elapsed - h.glideDur * 0.45);
      const driftPhase = reduced ? 0 : driftTime * 0.55;
      const heroFov = computeHeroPose(h.look, h.kind, driftPhase, this._heroPos, this._heroLook);
      const destPos = h.customPos ?? this._heroPos;
      const destLook = this._heroLook;
      const destFov = h.fov || heroFov;

      if (h.elapsed < h.glideDur) {
        const u = smootherstep(h.elapsed / h.glideDur);
        const lift = reduced ? 0 : Math.sin(Math.PI * u) * h.arcLift;
        this.pos.lerpVectors(h.startPos, destPos, u);
        this.pos.y += lift;
        this.look.lerpVectors(h.startLook, destLook, u);
        // Gentle mid-flight FOV breath makes sweeping across the board feel spacious and panoramic
        const midBreath = reduced ? 0 : Math.sin(Math.PI * u) * (h.arcLift > 3 ? 2.6 : 0.8);
        this.fov = THREE.MathUtils.lerp(h.startFov, destFov, u) + midBreath;
        this.posVel.set(0, 0, 0);
        this.lookVel.set(0, 0, 0);
        this.fovVel.v = 0;
      } else {
        // Settled on the hero target: gently track slow showcase orbit with silky damping
        smoothDampVec3(this.pos, destPos, this.posVel, 0.34, dt);
        smoothDampVec3(this.look, destLook, this.lookVel, 0.28, dt);
        this.fov = smoothDampScalar(this.fov, destFov, this.fovVel, 0.36, dt);
      }

      this._out.fov = this.fov;
      return this._out;
    }

    // 4. Handle cushioned Return Crane Arc from a Star Reveal / Hold back to active player
    if (this.returnArc) {
      const r = this.returnArc;
      r.elapsed += dt;
      if (r.elapsed >= r.dur) {
        this.returnArc = null;
      } else {
        const u = smootherstep(r.elapsed / r.dur);
        const lift = reduced ? 0 : Math.sin(Math.PI * u) * r.arcLift;
        this.pos.lerpVectors(r.startPos, this._desiredPos, u);
        this.pos.y += lift;
        this.look.lerpVectors(r.startLook, this._desiredLook, u);
        this.fov = THREE.MathUtils.lerp(r.startFov, desiredFov, u);
        this.posVel.set(0, 0, 0);
        this.lookVel.set(0, 0, 0);
        this.fovVel.v = 0;
        this._out.fov = this.fov;
        return this._out;
      }
    }

    // 5. Normal critically-damped spring tracking (single stage: responsive yet buttery smooth)
    if (!this.aimTarget && this.aimSoftT > 0) this.aimSoftT = Math.max(0, this.aimSoftT - dt);
    if (this.handoffSoftT > 0) this.handoffSoftT = Math.max(0, this.handoffSoftT - dt);

    const dist = this.pos.distanceTo(this._desiredPos);
    const isSoft = this.aimTarget !== null || this.aimSoftT > 0 || this.handoffSoftT > 0;
    const baseSettle = input.isWalking ? 0.25 : isSoft ? 0.52 : 0.34;
    const posSettle = input.isWalking
      ? baseSettle
      : Math.max(baseSettle, Math.min(0.95, 0.24 + dist * 0.015));
    // Look target leads slightly snappier than position so the player always stays cleanly centered
    const lookSettle = posSettle * 0.86;

    smoothDampVec3(this.pos, this._desiredPos, this.posVel, posSettle, dt);
    smoothDampVec3(this.look, this._desiredLook, this.lookVel, lookSettle, dt);
    this.fov = smoothDampScalar(this.fov, desiredFov, this.fovVel, 0.42, dt);

    this._out.fov = this.fov;
    return this._out;
  }
}
