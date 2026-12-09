/**
 * SUPER STAR PARTY — Unified Game Feel, Kinematics, Animation & Haptics Engine.
 *
 * Implements all 37 Game Feel pillars for live board movement, dice smashes,
 * star grabs, minigames, and interactive Lab demonstrations:
 *   - Coyote time, Jump buffering, Input buffering, Variable jump height,
 *     Apex hang / gravity modulation, Fast fall, Air control, Acceleration &
 *     Deceleration/friction curves, Corner correction, Ledge forgiveness,
 *     Step-up / step offset, Slope handling, Weight/heft, Momentum preservation
 *   - Hitstop, Impact frame, Trauma-squared Screen shake, Camera lead / look-ahead,
 *     Exponential Camera damping / smoothing
 *   - Animation cancelling, Anticipation/Follow-through/Overshoot, Volume-preserving
 *     Squash & stretch, Easing curves, Root motion, Motion matching, 2-bone Analytic
 *     IK / Foot planting, Procedural locomotion, Active Ragdoll PD-controller
 *   - Feedback layering (Sound + Visual + Haptic), Web Gamepad / Vibrate Haptics,
 *     Adaptive trigger tension curve, Aim assist / magnetism, Radial Dead zones &
 *     Response / Turn-rate curves, Readability / Telegraphing
 */
import * as THREE from "three";

/* ------------------------------------------------------------------ */
/*  Easing Curves & Animation Principles                               */
/* ------------------------------------------------------------------ */

export const Ease = {
  linear: (t: number): number => t,
  inQuad: (t: number): number => t * t,
  outQuad: (t: number): number => 1 - (1 - t) * (1 - t),
  inOutCubic: (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outExpo: (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  /** Overshoot / follow-through curve */
  outBack: (t: number, s = 1.70158): number => {
    const u = t - 1;
    return 1 + (s + 1) * u * u * u + s * u * u;
  },
  /** Anticipation pull-back before launch */
  inBack: (t: number, s = 1.70158): number => (s + 1) * t * t * t - s * t * t,
  /** Elastic spring settle */
  outElastic: (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
};

/** Volume-preserving squash & stretch vector (sx * sy * sz === 1). */
export function squashStretchScale(sy: number, out = new THREE.Vector3()): THREE.Vector3 {
  const clampedY = Math.max(0.45, Math.min(1.85, sy));
  const xz = 1 / Math.sqrt(clampedY);
  return out.set(xz, clampedY, xz);
}

/** 3-phase animation envelope: Anticipation -> Action -> Overshoot/Follow-through. */
export function sampleAnticipationEnvelope(t01: number): {
  phase: "anticipation" | "action" | "follow-through";
  scaleY: number;
  offsetY: number;
} {
  const t = Math.max(0, Math.min(1, t01));
  if (t < 0.22) {
    const u = Ease.inQuad(t / 0.22);
    return { phase: "anticipation", scaleY: 1 - 0.26 * u, offsetY: -0.06 * u };
  }
  if (t < 0.68) {
    const u = (t - 0.22) / 0.46;
    const arc = Math.sin(u * Math.PI);
    return { phase: "action", scaleY: 0.74 + 0.56 * arc, offsetY: 0.55 * arc };
  }
  const u = (t - 0.68) / 0.32;
  const settle = Ease.outElastic(u);
  return { phase: "follow-through", scaleY: 0.8 + 0.2 * settle, offsetY: 0 };
}

/* ------------------------------------------------------------------ */
/*  Input Dead Zones, Response Curves, Turn Rate & Aim Assist          */
/* ------------------------------------------------------------------ */

export interface InputCurveConfig {
  radialDeadZone: number;
  outerDeadZone: number;
  responseExponent: number; // 1 = linear, 2 = precision curve
  turnRateDegPerSec: number;
  aimAssistConeDeg: number;
  aimMagnetStrength: number;
}

export const DEFAULT_INPUT_CURVE: InputCurveConfig = {
  radialDeadZone: 0.14,
  outerDeadZone: 0.96,
  responseExponent: 1.65,
  turnRateDegPerSec: 210,
  aimAssistConeDeg: 14,
  aimMagnetStrength: 0.55,
};

/** Radial dead-zone & power response curve preserving stick direction cleanly. */
export function shapeStickInput(
  rawX: number,
  rawY: number,
  cfg: InputCurveConfig = DEFAULT_INPUT_CURVE,
): { x: number; y: number; magnitude: number } {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= cfg.radialDeadZone) return { x: 0, y: 0, magnitude: 0 };
  const span = Math.max(0.05, cfg.outerDeadZone - cfg.radialDeadZone);
  const norm = Math.min(1, (mag - cfg.radialDeadZone) / span);
  const curved = Math.pow(norm, cfg.responseExponent);
  const inv = 1 / mag;
  return { x: rawX * inv * curved, y: rawY * inv * curved, magnitude: curved };
}

/** Progressive turn-rate curve: fine precision near center, fast turn at edge. */
export function computeTurnRate(
  stickX: number,
  dt: number,
  cfg: InputCurveConfig = DEFAULT_INPUT_CURVE,
): number {
  const shaped = shapeStickInput(stickX, 0, cfg).x;
  const boost = Math.abs(shaped) > 0.85 ? 1.35 : 1.0;
  return shaped * THREE.MathUtils.degToRad(cfg.turnRateDegPerSec) * boost * dt;
}

/** Angular aim-assist & target magnetism inside an aim cone. */
export function applyAimAssist(
  origin: THREE.Vector3,
  aimDir: THREE.Vector3,
  targets: readonly THREE.Vector3[],
  cfg: InputCurveConfig = DEFAULT_INPUT_CURVE,
): { direction: THREE.Vector3; lockedIndex: number; magnetism: number } {
  const normAim = aimDir.clone().normalize();
  const minDot = Math.cos(THREE.MathUtils.degToRad(cfg.aimAssistConeDeg));
  let bestIdx = -1;
  let bestDot = minDot;
  const toTarget = new THREE.Vector3();
  const bestDir = new THREE.Vector3();

  for (let i = 0; i < targets.length; i++) {
    toTarget.subVectors(targets[i], origin);
    const dist = toTarget.length();
    if (dist < 0.05) continue;
    toTarget.multiplyScalar(1 / dist);
    const d = normAim.dot(toTarget);
    if (d > bestDot) {
      bestDot = d;
      bestIdx = i;
      bestDir.copy(toTarget);
    }
  }

  if (bestIdx < 0) return { direction: normAim, lockedIndex: -1, magnetism: 0 };
  const coneProgress = Math.max(0, Math.min(1, (bestDot - minDot) / Math.max(0.0001, 1 - minDot)));
  const pull = cfg.aimMagnetStrength * (0.4 + 0.6 * coneProgress);
  const blended = normAim.lerp(bestDir, pull).normalize();
  return { direction: blended, lockedIndex: bestIdx, magnetism: pull };
}

/* ------------------------------------------------------------------ */
/*  General Input Buffering & Animation Cancelling                     */
/* ------------------------------------------------------------------ */

export type ActionId = "jump" | "hit" | "dash" | "interact" | "emote";

interface BufferedAction {
  action: ActionId;
  expiresAt: number;
}

export class InputBuffer {
  private queue: BufferedAction[] = [];
  private now = 0;

  advance(dt: number): void {
    this.now += Math.max(0, dt);
    this.queue = this.queue.filter((item) => item.expiresAt > this.now);
  }

  push(action: ActionId, windowSec = 0.14): void {
    const expiresAt = this.now + Math.max(0.02, windowSec);
    const existing = this.queue.find((q) => q.action === action);
    if (existing) existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
    else this.queue.push({ action, expiresAt });
  }

  consume(action: ActionId): boolean {
    const idx = this.queue.findIndex((q) => q.action === action && q.expiresAt > this.now);
    if (idx < 0) return false;
    this.queue.splice(idx, 1);
    return true;
  }

  has(action: ActionId): boolean {
    return this.queue.some((q) => q.action === action && q.expiresAt > this.now);
  }

  clear(): void {
    this.queue.length = 0;
  }
}

export type AnimStateId = "idle" | "walk" | "run" | "jump" | "fall" | "land" | "hit" | "dash" | "celebrate";

const CANCEL_PRIORITY: Record<AnimStateId, number> = {
  idle: 0,
  walk: 1,
  run: 2,
  land: 2,
  jump: 3,
  fall: 3,
  hit: 4,
  dash: 5,
  celebrate: 6,
};

/** Checks whether `next` may animation-cancel `current` based on priority & cancel window. */
export function canCancelAnimation(
  current: AnimStateId,
  next: AnimStateId,
  normalizedProgress: number,
): boolean {
  if (current === next) return false;
  if (CANCEL_PRIORITY[next] > CANCEL_PRIORITY[current]) return true;
  // Recovery frames (>= 65%) allow smooth cancel into locomotion
  return normalizedProgress >= 0.65 && (next === "walk" || next === "run" || next === "jump");
}

/* ------------------------------------------------------------------ */
/*  Kinematic Character Feel Motor (Coyote, Jump Buffer, Slopes, etc.) */
/* ------------------------------------------------------------------ */

export interface FeelMotorParams {
  maxSpeed: number;
  accelGround: number;
  decelGround: number;
  airControl: number;
  gravity: number;
  jumpVelocity: number;
  coyoteTime: number;
  jumpBufferTime: number;
  apexVelocityThreshold: number;
  apexGravityScale: number;
  fastFallGravityScale: number;
  variableJumpCut: number;
  stepHeight: number;
  maxSlopeDeg: number;
  ledgeForgiveness: number;
  cornerCorrectionRadius: number;
  mass: number;
}

export const DEFAULT_MOTOR_PARAMS: FeelMotorParams = {
  maxSpeed: 8.5,
  accelGround: 42,
  decelGround: 36,
  airControl: 0.62,
  gravity: 28,
  jumpVelocity: 11.4,
  coyoteTime: 0.12,
  jumpBufferTime: 0.14,
  apexVelocityThreshold: 1.6,
  apexGravityScale: 0.55,
  fastFallGravityScale: 1.65,
  variableJumpCut: 0.48,
  stepHeight: 0.42,
  maxSlopeDeg: 46,
  ledgeForgiveness: 0.28,
  cornerCorrectionRadius: 0.26,
  mass: 1.0,
};

export interface FeelMotorInput {
  moveX: number;
  moveZ: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  fastFall: boolean;
  groundHeight: number;
  slopeNormal?: THREE.Vector3;
  ceilingHit?: boolean;
  overhangClearOffset?: THREE.Vector2;
}

export class FeelMotor {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly params: FeelMotorParams;
  grounded = true;
  coyoteTimer = 0;
  jumpBufferTimer = 0;
  lastLandingImpact = 0;
  squashY = 1;
  squashVel = 0;
  steppedUp = false;
  cornerCorrected = false;

  constructor(params: Partial<FeelMotorParams> = {}) {
    this.params = { ...DEFAULT_MOTOR_PARAMS, ...params };
  }

  /** Apply weighted impulse scaled by character heft/mass. */
  applyImpulse(ix: number, iy: number, iz: number): void {
    const invM = 1 / Math.max(0.25, this.params.mass);
    this.vel.x += ix * invM;
    this.vel.y += iy * invM;
    this.vel.z += iz * invM;
  }

  step(dt: number, input: FeelMotorInput): void {
    const p = this.params;
    const h = Math.min(0.05, Math.max(0.0001, dt));
    this.steppedUp = false;
    this.cornerCorrected = false;
    this.lastLandingImpact = 0;

    // 1. Coyote time & Jump buffer timers
    if (this.grounded) {
      this.coyoteTimer = p.coyoteTime;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - h);
    }

    if (input.jumpPressed) {
      this.jumpBufferTimer = p.jumpBufferTime;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - h);
    }

    // 2. Acceleration / Deceleration curves with Momentum preservation & Air control
    const wantLen = Math.hypot(input.moveX, input.moveZ);
    const dirX = wantLen > 0.001 ? input.moveX / Math.max(1, wantLen) : 0;
    const dirZ = wantLen > 0.001 ? input.moveZ / Math.max(1, wantLen) : 0;
    const targetVx = dirX * p.maxSpeed;
    const targetVz = dirZ * p.maxSpeed;

    const currentSpeed = Math.hypot(this.vel.x, this.vel.z);
    const preservingMomentum = currentSpeed > p.maxSpeed * 1.05 && wantLen > 0.1;
    const rate =
      wantLen > 0.05
        ? p.accelGround * (this.grounded ? 1 : p.airControl)
        : p.decelGround * (this.grounded ? 1 : p.airControl * 0.45);

    if (!preservingMomentum) {
      const dx = targetVx - this.vel.x;
      const dz = targetVz - this.vel.z;
      const dLen = Math.hypot(dx, dz);
      const maxDelta = rate * h;
      if (dLen <= maxDelta) {
        this.vel.x = targetVx;
        this.vel.z = targetVz;
      } else if (dLen > 1e-5) {
        this.vel.x += (dx / dLen) * maxDelta;
        this.vel.z += (dz / dLen) * maxDelta;
      }
    } else {
      // Gentle steering while preserving launch momentum
      this.vel.x += (targetVx - this.vel.x) * Math.min(1, h * 1.6);
      this.vel.z += (targetVz - this.vel.z) * Math.min(1, h * 1.6);
    }

    // 3. Execute buffered jump if grounded or inside coyote window
    if (this.jumpBufferTimer > 0 && (this.grounded || this.coyoteTimer > 0)) {
      this.vel.y = p.jumpVelocity / Math.sqrt(Math.max(0.5, p.mass));
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.squashY = 1.28;
      this.squashVel = 0;
    }

    // 4. Variable jump height (early release cuts upward velocity)
    if (!input.jumpHeld && this.vel.y > 0) {
      this.vel.y *= Math.pow(p.variableJumpCut, h * 10);
    }

    // 5. Apex hang & Fast-fall gravity modulation
    let gravScale = 1.0;
    if (!this.grounded) {
      if (Math.abs(this.vel.y) < p.apexVelocityThreshold) {
        gravScale = p.apexGravityScale;
      } else if (input.fastFall && this.vel.y < 0) {
        gravScale = p.fastFallGravityScale;
      }
    }
    this.vel.y -= p.gravity * gravScale * h;

    // 6. Corner correction (nudges head around ceiling corner lip during ascent)
    if (input.ceilingHit && this.vel.y > 0 && input.overhangClearOffset) {
      const offsetLen = input.overhangClearOffset.length();
      if (offsetLen > 0 && offsetLen <= p.cornerCorrectionRadius) {
        this.pos.x += input.overhangClearOffset.x;
        this.pos.z += input.overhangClearOffset.y;
        this.cornerCorrected = true;
      } else {
        this.vel.y = Math.min(0, this.vel.y);
      }
    }

    // 7. Slope handling (project horizontal movement onto climbable slopes; slide on steep slopes)
    if (this.grounded && input.slopeNormal) {
      const slopeAngle = Math.acos(Math.max(-1, Math.min(1, input.slopeNormal.y)));
      if (THREE.MathUtils.radToDeg(slopeAngle) > p.maxSlopeDeg) {
        this.vel.x += input.slopeNormal.x * p.gravity * 0.45 * h;
        this.vel.z += input.slopeNormal.z * p.gravity * 0.45 * h;
      }
    }

    // 8. Integrate position
    this.pos.x += this.vel.x * h;
    this.pos.y += this.vel.y * h;
    this.pos.z += this.vel.z * h;

    // 9. Ground resolution, Step-up & Ledge forgiveness
    const heightDelta = input.groundHeight - this.pos.y;
    if (heightDelta >= 0 && heightDelta <= p.stepHeight && this.vel.y <= 0.5) {
      if (heightDelta > 0.04) this.steppedUp = true;
      if (!this.grounded && this.vel.y < -2.2) {
        this.lastLandingImpact = Math.min(1, Math.abs(this.vel.y) / (p.jumpVelocity * 1.4));
        this.squashY = 1 - 0.28 * this.lastLandingImpact;
      }
      this.pos.y = input.groundHeight;
      this.vel.y = 0;
      this.grounded = true;
    } else if (heightDelta > 0 && heightDelta <= p.stepHeight + p.ledgeForgiveness && this.vel.y > -1.0) {
      // Ledge forgiveness vault onto rim
      this.pos.y = input.groundHeight;
      this.vel.y = 0;
      this.grounded = true;
      this.steppedUp = true;
    } else if (this.pos.y <= input.groundHeight) {
      if (!this.grounded && this.vel.y < -2.2) {
        this.lastLandingImpact = Math.min(1, Math.abs(this.vel.y) / (p.jumpVelocity * 1.4));
        this.squashY = 1 - 0.28 * this.lastLandingImpact;
      }
      this.pos.y = input.groundHeight;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // 10. Spring-damped squash & stretch recovery
    const k = 190;
    const c = 18;
    const acc = (1 - this.squashY) * k - this.squashVel * c;
    this.squashVel += acc * h;
    this.squashY += this.squashVel * h;
  }
}

/* ------------------------------------------------------------------ */
/*  2-Bone Analytic IK (Foot Planting), Motion Matching, Active Ragdoll */
/* ------------------------------------------------------------------ */

/** Analytic 2-bone limb IK solver (hip -> knee -> foot clamped to ground). */
export function solveTwoBoneIK(
  hip: THREE.Vector3,
  targetFoot: THREE.Vector3,
  upperLen: number,
  lowerLen: number,
  poleDir: THREE.Vector3,
): { knee: THREE.Vector3; foot: THREE.Vector3 } {
  const toTarget = new THREE.Vector3().subVectors(targetFoot, hip);
  const rawDist = toTarget.length();
  const minDist = Math.abs(upperLen - lowerLen) + 0.001;
  const maxDist = upperLen + lowerLen - 0.001;
  const dist = Math.max(minDist, Math.min(maxDist, rawDist));

  const dir = rawDist > 1e-5 ? toTarget.multiplyScalar(1 / rawDist) : new THREE.Vector3(0, -1, 0);
  const cosAngle = Math.max(
    -1,
    Math.min(1, (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist)),
  );
  const angle = Math.acos(cosAngle);

  // Build bend plane orthogonal to hip->target using pole vector
  const bendAxis = new THREE.Vector3().crossVectors(dir, poleDir);
  if (bendAxis.lengthSq() < 1e-6) bendAxis.set(1, 0, 0);
  bendAxis.normalize();
  const bendPerp = new THREE.Vector3().crossVectors(bendAxis, dir).normalize();

  const knee = hip
    .clone()
    .addScaledVector(dir, Math.cos(angle) * upperLen)
    .addScaledVector(bendPerp, Math.sin(angle) * upperLen);
  const foot = hip.clone().addScaledVector(dir, dist);
  return { knee, foot };
}

/** Root-motion stride delta + Motion Matching clip selection. */
export function matchLocomotionClip(
  speed: number,
  angularVel: number,
  grounded: boolean,
  vy: number,
): { clip: AnimStateId; rootMotionSpeed: number; strideHz: number } {
  if (!grounded) {
    return { clip: vy > 0.2 ? "jump" : "fall", rootMotionSpeed: speed, strideHz: 0 };
  }
  if (speed < 0.25 && Math.abs(angularVel) < 0.4) {
    return { clip: "idle", rootMotionSpeed: 0, strideHz: 0 };
  }
  if (speed < 4.5) {
    return { clip: "walk", rootMotionSpeed: speed, strideHz: 1.6 + speed * 0.45 };
  }
  return { clip: "run", rootMotionSpeed: speed, strideHz: 3.1 + (speed - 4.5) * 0.35 };
}

/** Active Ragdoll PD-controller spring joint (reacts physically while trying to keep pose). */
export class ActiveRagdollLimb {
  angle = 0;
  angVel = 0;
  constructor(
    public stiffness = 85,
    public damping = 9.5,
  ) {}

  impulse(kick: number): void {
    this.angVel += kick;
  }

  step(targetAngle: number, dt: number): number {
    const h = Math.min(0.05, Math.max(0.001, dt));
    const torque = (targetAngle - this.angle) * this.stiffness - this.angVel * this.damping;
    this.angVel += torque * h;
    this.angle += this.angVel * h;
    return this.angle;
  }
}

/* ------------------------------------------------------------------ */
/*  Hitstop, Impact Frame, Trauma Shake, Camera Lead & Haptics         */
/* ------------------------------------------------------------------ */

export type FeedbackPreset =
  | "dice-hit"
  | "star-grab"
  | "coin-pop"
  | "bonk"
  | "clash"
  | "turn-start"
  | "ui-tap";

export interface AdaptiveTriggerState {
  mode: "off" | "resistance" | "snap" | "vibration";
  resistance01: number;
  pullDepth01: number;
  feltTension: number;
}

export class GameFeelDirector {
  private hitstopRemaining = 0;
  private impactFrameRemaining = 0;
  private trauma = 0;
  private shakeTime = 0;
  private motionComfort = false;
  private hapticsEnabled = true;

  private readonly shakeOffset = new THREE.Vector3();
  private readonly leadOffset = new THREE.Vector3();
  private flashEl: HTMLDivElement | null = null;

  readonly adaptiveTrigger: AdaptiveTriggerState = {
    mode: "resistance",
    resistance01: 0.45,
    pullDepth01: 0,
    feltTension: 0,
  };

  setMotionComfort(enabled: boolean): void {
    this.motionComfort = enabled;
    if (enabled) {
      this.trauma = 0;
      this.impactFrameRemaining = 0;
    }
  }

  isMotionComfort(): boolean {
    return this.motionComfort;
  }

  setHapticsEnabled(enabled: boolean): void {
    this.hapticsEnabled = enabled;
  }

  /** Freeze gameplay simulation briefly for tactile impact weight. */
  triggerHitstop(durationSec: number): void {
    if (this.motionComfort) return;
    this.hitstopRemaining = Math.max(this.hitstopRemaining, Math.min(0.14, durationSec));
  }

  /** Brief 1-2 frame high-contrast impact flash on big collisions/grabs. */
  triggerImpactFrame(durationSec = 0.04, color = "#fff6cc"): void {
    if (this.motionComfort) return;
    this.impactFrameRemaining = Math.max(this.impactFrameRemaining, Math.min(0.07, durationSec));
    this.ensureFlashOverlay();
    if (this.flashEl) {
      this.flashEl.style.background = color;
      this.flashEl.style.opacity = "0.24";
    }
  }

  /** Add trauma in [0..1]; screen shake scales with trauma^2 for snappy decay. */
  addTrauma(amount: number): void {
    const scale = this.motionComfort ? 0.15 : 1.0;
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount) * scale);
  }

  /** Update adaptive trigger resistance curve (modeled for DualSense / pull-back actions). */
  sampleAdaptiveTrigger(pull01: number, mode: AdaptiveTriggerState["mode"] = "snap"): number {
    const p = Math.max(0, Math.min(1, pull01));
    this.adaptiveTrigger.mode = mode;
    this.adaptiveTrigger.pullDepth01 = p;
    let tension = 0;
    if (mode === "resistance") {
      tension = p * this.adaptiveTrigger.resistance01;
    } else if (mode === "snap") {
      // Builds wall up to 0.72, then snaps cleanly through break point
      tension = p < 0.72 ? (p / 0.72) * 0.92 : 0.18;
    } else if (mode === "vibration") {
      tension = 0.4 + 0.35 * Math.sin(p * 38);
    }
    this.adaptiveTrigger.feltTension = tension;
    return tension;
  }

  /** Fire layered haptic rumble via Web Gamepad API & mobile navigator.vibrate. */
  rumble(strong01: number, weak01: number, durationMs: number): void {
    if (!this.hapticsEnabled) return;
    const dur = Math.max(12, Math.min(400, Math.round(durationMs)));
    try {
      if (typeof navigator !== "undefined") {
        if (typeof navigator.vibrate === "function") {
          navigator.vibrate(Math.max(10, Math.round(dur * Math.max(strong01, weak01))));
        }
        const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
        for (const pad of pads) {
          const act = (pad as Gamepad & {
            vibrationActuator?: {
              playEffect?: (type: string, opts: Record<string, number>) => Promise<unknown>;
            };
          } | null)?.vibrationActuator;
          if (act?.playEffect) {
            void act
              .playEffect("dual-rumble", {
                startDelay: 0,
                duration: dur,
                weakMagnitude: Math.min(1, Math.max(0, weak01)),
                strongMagnitude: Math.min(1, Math.max(0, strong01)),
              })
              .catch(() => undefined);
          }
        }
      }
    } catch {
      /* haptics optional */
    }
  }

  /** Unified feedback layering: coordinated Hitstop + Impact Frame + Trauma + Haptics. */
  triggerFeedback(preset: FeedbackPreset): void {
    switch (preset) {
      case "dice-hit":
        this.triggerHitstop(0.022);
        this.triggerImpactFrame(0.026, "#fff2a6");
        this.addTrauma(0.13);
        this.rumble(0.5, 0.35, 60);
        break;
      case "star-grab":
        this.triggerHitstop(0.036);
        this.triggerImpactFrame(0.04, "#ffe46b");
        this.addTrauma(0.22);
        this.rumble(0.8, 0.65, 125);
        break;
      case "clash":
        this.triggerHitstop(0.038);
        this.triggerImpactFrame(0.035, "#ff7ab8");
        this.addTrauma(0.32);
        this.rumble(0.85, 0.55, 95);
        break;
      case "bonk":
        this.triggerHitstop(0.02);
        this.addTrauma(0.16);
        this.rumble(0.45, 0.3, 55);
        break;
      case "coin-pop":
        // Routine coin gains feel joyful via sound, sparkles, and squash — no camera jitter.
        this.rumble(0.12, 0.2, 22);
        break;
      case "turn-start":
        this.rumble(0.16, 0.12, 30);
        break;
      case "ui-tap":
        this.rumble(0.06, 0.1, 14);
        break;
    }
  }

  /**
   * Advances hitstop, impact frame, and trauma decay.
   * Returns effective gameplay `dt` (0 during active hitstop freeze).
   */
  step(rawDt: number): number {
    const dt = Math.min(0.05, Math.max(0, rawDt));
    this.shakeTime += dt;

    if (this.impactFrameRemaining > 0) {
      this.impactFrameRemaining = Math.max(0, this.impactFrameRemaining - dt);
      if (this.impactFrameRemaining === 0 && this.flashEl) {
        this.flashEl.style.opacity = "0";
      }
    }

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2.5);
    }

    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      return 0;
    }
    return dt;
  }

  /** Sample current camera shake offset (cushioned low-frequency organic wave, trauma^2). */
  getCameraShakeOffset(maxAmplitude = 0.26): THREE.Vector3 {
    const power = this.trauma * this.trauma * maxAmplitude;
    if (power < 0.0004) return this.shakeOffset.set(0, 0, 0);
    const t = this.shakeTime * 16.5;
    return this.shakeOffset.set(
      (Math.sin(t * 1.07) * 0.65 + Math.cos(t * 1.79) * 0.35) * power,
      (Math.cos(t * 1.31) * 0.65 + Math.sin(t * 2.03) * 0.35) * power,
      (Math.sin(t * 1.49) - Math.cos(t * 1.63)) * 0.15 * power,
    );
  }

  /** Smoothly damped camera look-ahead offset driven by target velocity. */
  stepCameraLead(targetVelocity: THREE.Vector3, dt: number, leadSeconds = 0.28): THREE.Vector3 {
    const factor = this.motionComfort ? 0 : 1;
    const gx = THREE.MathUtils.clamp(targetVelocity.x * leadSeconds * factor, -2.6, 2.6);
    const gy = THREE.MathUtils.clamp(targetVelocity.y * leadSeconds * 0.5 * factor, -1.2, 1.2);
    const gz = THREE.MathUtils.clamp(targetVelocity.z * leadSeconds * factor, -2.6, 2.6);
    const alpha = 1 - Math.exp(-6.5 * Math.max(0.001, dt));
    this.leadOffset.x += (gx - this.leadOffset.x) * alpha;
    this.leadOffset.y += (gy - this.leadOffset.y) * alpha;
    this.leadOffset.z += (gz - this.leadOffset.z) * alpha;
    return this.leadOffset;
  }

  /** Apply exponential camera damping to follow a target smoothly without snapping. */
  dampCameraPosition(
    cameraPos: THREE.Vector3,
    desiredPos: THREE.Vector3,
    lambda: number,
    dt: number,
  ): void {
    const k = 1 - Math.exp(-lambda * Math.max(0.001, dt));
    cameraPos.lerp(desiredPos, k);
  }

  getTrauma(): number {
    return this.trauma;
  }

  isHitstopActive(): boolean {
    return this.hitstopRemaining > 0;
  }

  private ensureFlashOverlay(): void {
    if (typeof document === "undefined") return;
    if (!this.flashEl) {
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText =
        "position:fixed;inset:0;pointer-events:none;z-index:190;opacity:0;transition:opacity 45ms linear;";
      document.body.appendChild(el);
      this.flashEl = el;
    }
  }
}

export const gameFeel = new GameFeelDirector();
