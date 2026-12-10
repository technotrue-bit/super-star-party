import * as THREE from 'three';
import { palette } from '../palette';
import { HOP_DURATION } from '../tuning';
import { mulberry32 } from '@ssp/contract/rng';
import type { CharacterKind } from './roster';
import type { Expression } from './faces';
import { hopArc } from '../kit/acting/arc';
import { heftOf } from '../kit/acting/heft';

// Presentation-only RNG: character idle animations (blink/fidget/look timing)
// draw from their OWN fixed-seed stream so they never consume the shared
// gameplay rng. Animation draws must not affect gameplay determinism.
const animRng = mulberry32(0xa11ce5eed);

export type AnimName =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'cheer'
  | 'sad'
  | 'squash'
  | 'anticipate'
  | 'land'
  | 'shock'
  | 'laugh'
  | 'sulkBig';

export interface AnimController {
  /**
   * Play an animation. `size` scales a reaction beat's pose (cheer, sad,
   * shock, laugh, sulkBig); `hold` > 0 returns to idle after that many
   * seconds (a looping cheer or sad played as a reaction). A gameplay call
   * (walk, jump) always replaces a cosmetic beat at once.
   */
  set(name: AnimName, size?: number, hold?: number): void;
  current(): AnimName;
  update(dt: number): void;
  setFacing(angle: number): void;
  /** Turn the head toward a world point (±0.9 rad of facing, damped); null lets go. `hold` > 0 lets go after that long. */
  lookAt(target: THREE.Vector3 | null, hold?: number): void;
}

const TAU = Math.PI * 2;
const PART_KEYS = ['ears', 'antenna', 'trunk', 'tail', 'star', 'bar', 'head', 'jaw', 'armL', 'armR', 'legL', 'legR'] as const;
type PartKey = (typeof PART_KEYS)[number];
/** Floppy bits that trail the body on a spring (secondary motion). */
const SPRING_KEYS = ['ears', 'antenna', 'trunk', 'tail'] as const;

const smoothstep = (p: number): number => p * p * (3 - 2 * p);
const clamp01 = (p: number): number => (p < 0 ? 0 : p > 1 ? 1 : p);
const easeOutElastic = (p: number): number => {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c4 = TAU / 3;
  return Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * c4) + 1;
};
/** Shortest signed angle from a to b. */
const angleDelta = (a: number, b: number): number => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

// ---- timing ----
const BLEND_TIME = 0.16; // cross-fade between two animations' poses
const JUMP_CROUCH = 0.14;
const JUMP_AIR = 0.5;
const JUMP_LAND = 0.22;
const JUMP_TOTAL = JUMP_CROUCH + JUMP_AIR + JUMP_LAND;
const SQUASH_TIME = 0.45;
// Acting beats (kit/acting): one-shots that return to idle.
const ANTICIPATE_TIME = 0.12;
const LAND_TIME = 0.3;
const LAND_SQUASH = 0.22;
const LAND_OVERSHOOT = 0.12; // elastic overshoot, × heft.land
const SHOCK_TIME = 0.6;
const LAUGH_TIME = 1.2;
const SULK_TIME = 1.4;
const LOOK_CLAMP = 0.9; // head yaw limit off facing (rad)
const LOOK_RATE = 8; // head turn damping (1/s)
/** Beats that restart on a repeat call instead of keeping phase. */
const ONE_SHOTS: ReadonlySet<AnimName> = new Set<AnimName>(['anticipate', 'land', 'shock', 'laugh', 'sulkBig']);
/** Beats whose pose `size` scales. */
const SIZED: ReadonlySet<AnimName> = new Set<AnimName>(['cheer', 'sad', 'shock', 'laugh', 'sulkBig']);
const FIDGET_TIME = 0.9;
const BLINK_TIME = 0.11;
const LOOK_TIME = 1.3;

// ---- pose tuning ----
const ARMS_UP = -2.8; // jump: arms thrown overhead
const CHEER_PUMP_CYCLE = 0.36;
const CHEER_HOP_CYCLE = 0.45;
const WALK_SWING = 0.55;
const WALK_TUCK = 0.7; // legs tuck up mid-hop
const SAD_DROOP = 0.32;
const SAD_LIMP = 0.35;

// ---- floaters ----
// Wisp (ghost) and Jack (floating pumpkin) always hover. Neither has legs:
// they glide, not hop.
const FLOATERS: Record<string, { always: boolean; height: number }> = {
  wisp: { always: true, height: 0.22 },
  jack: { always: true, height: 0.3 },
};
const LIFT_RATE = 7; // how fast a floater rises / settles (1/s)

/** True for characters that float instead of hopping (Wisp, Jack). */
export function isFloater(key: string): boolean {
  return key in FLOATERS;
}

/** How high a floater hovers above the ground (0 for everyone else). */
export function floatHeight(key: string): number {
  return FLOATERS[key]?.height ?? 0;
}

/**
 * True for characters whose walk is one continuous motion (floaters glide,
 * Pip cartwheels), so the turn loop moves them at a steady speed instead of
 * the hoppers' surge-and-settle per space.
 */
export function travelsSmoothly(key: string): boolean {
  return isFloater(key) || key === 'pip';
}

// Pip's cartwheel sparkle trail.
const SPARK_COUNT = 28;
const SPARK_LIFE = 0.75; // seconds a sparkle lives
const SPARK_EVERY = 0.04; // one new sparkle this often while rolling

interface StarRoll {
  coreY: number;
  restDepth: number;
  tips: { deg: number; reach: number }[];
}
const TRAIL_RATE = 5; // how fast Jack's pumpkin trail fades in / out (1/s)

/**
 * Pose for one frame, relative to the rig's rest pose. Built fresh each frame
 * by the active animation, then cross-faded from the previous animation's last
 * pose for BLEND_TIME, so switching never pops.
 */
interface Pose {
  y: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number; // lean (forward +)
  rz: number; // roll
  yaw: number; // offset on top of the facing yaw
  parts: Record<PartKey, [number, number, number]>;
}

const blankPose = (): Pose => ({
  y: 0,
  sx: 1,
  sy: 1,
  sz: 1,
  rx: 0,
  rz: 0,
  yaw: 0,
  parts: Object.fromEntries(PART_KEYS.map((k) => [k, [0, 0, 0]])) as Record<PartKey, [number, number, number]>,
});

const copyPose = (from: Pose, to: Pose): void => {
  to.y = from.y;
  to.sx = from.sx;
  to.sy = from.sy;
  to.sz = from.sz;
  to.rx = from.rx;
  to.rz = from.rz;
  to.yaw = from.yaw;
  for (const k of PART_KEYS) {
    to.parts[k][0] = from.parts[k][0];
    to.parts[k][1] = from.parts[k][1];
    to.parts[k][2] = from.parts[k][2];
  }
};

const resetPose = (p: Pose): void => {
  p.y = 0;
  p.sx = p.sy = p.sz = 1;
  p.rx = p.rz = p.yaw = 0;
  for (const k of PART_KEYS) p.parts[k][0] = p.parts[k][1] = p.parts[k][2] = 0;
};

/**
 * Drives one character's rig. `rig` is the animation group inside the
 * character's placement root: everything here is relative to its rest pose,
 * so whoever places the character (board hops, the hill, minigames, scaled
 * screens) is never overwritten.
 */
export function createAnimController(
  rig: THREE.Group,
  parts: Record<string, THREE.Object3D>,
  kind: CharacterKind,
  setExpression: (e: Expression) => void = () => undefined,
): AnimController {
  const basePosY = rig.position.y;
  const baseScale = rig.scale.clone();
  const baseRotX = rig.rotation.x;
  const baseRotZ = rig.rotation.z;
  let yaw = rig.rotation.y;
  let targetYaw = yaw;
  let yawRate = 0;

  const partBase: Partial<Record<PartKey, THREE.Euler>> = {};
  for (const key of PART_KEYS) {
    const p = parts[key];
    if (p) partBase[key] = p.rotation.clone();
  }

  let currentName: AnimName = 'idle';
  let t = 0;
  const heft = heftOf(kind.key);
  let size = 1; // reaction size of the current beat
  let holdLeft = 0; // > 0: back to idle when it runs out
  // lookAt: a damped head turn toward a world point.
  const lookTarget = new THREE.Vector3();
  let looking = false;
  let lookHold = 0;
  let headYaw = 0;
  const rigWorld = new THREE.Vector3();
  const pose = blankPose();
  const from = blankPose();
  const shown = blankPose();
  let blendT = BLEND_TIME;

  // Idle life: blinks, fidgets, look-arounds (own timers, own rng).
  let nextBlink = 2.5 + animRng() * 2.5;
  let blinkT = -1;
  let nextFidget = 5 + animRng() * 4;
  let fidgetT = -1;
  let nextLook = 3 + animRng() * 3;
  let lookT = -1;
  let lookDir = 1;

  // Secondary motion: one damped spring per floppy part, pushed by the rig's
  // vertical velocity and turn rate.
  const spring = SPRING_KEYS.map(() => ({ x: 0, vx: 0, z: 0, vz: 0 }));
  let lastY = 0;

  // An idle fidget may hold a face (Mallow's yawn) over the blink logic.
  let fidgetExpr: Expression | null = null;

  const floater = FLOATERS[kind.key];
  const starArms = kind.key === 'pip';
  const roll = parts.star?.userData.roll as StarRoll | undefined;
  // Rattle's skull lifts off his neck on a jump: a position offset on the
  // head part, set by jump() each frame and applied after the pose.
  const headBaseY = parts.head?.position.y ?? 0;
  let headPop = 0;
  // Face held while cartwheeling (blinks still win for their few frames).
  let walkExpr: Expression | null = null;
  let lift = floater?.always ? 1 : 0; // 0 = resting on the ground, 1 = fully afloat
  const trail = parts.trail;
  let trailOn = 0; // 0 = hidden, 1 = the mini pumpkins are fully out
  // Pops' blown kiss: a heart that floats off his lips. kissP is how far
  // along its flight it is this frame (0..1), or < 0 for no kiss.
  const kiss = parts.kiss;
  const kissBase = kiss?.userData.base as THREE.Vector3 | undefined;
  let kissP = -1;

  // Pip's sparkle trail. The sparkles hang off the placement root (the
  // rig's parent) but keep a world position, so they stay where they were
  // dropped as he rolls on: a real trail. Own rng stream, presentation only.
  const sparkRng = mulberry32(0x5ba2c1e);
  type Spark = { mesh: THREE.Mesh; world: THREE.Vector3; vel: THREE.Vector3; age: number; spin: number; size: number };
  const sparks: Spark[] = [];
  let sparkRoot: THREE.Group | null = null;
  let sparkAcc = 0;
  const sparkTmp = new THREE.Vector3();

  const tickSparkles = (dt: number, emit: boolean, r: StarRoll): void => {
    const root = rig.parent;
    if (!root) return;
    if (!sparkRoot) {
      if (!emit) return;
      sparkRoot = new THREE.Group();
      sparkRoot.name = 'sparkTrail';
      root.add(sparkRoot);
      const geo = new THREE.OctahedronGeometry(0.065, 0);
      const mats = [
        new THREE.MeshBasicMaterial({ color: palette.sun }),
        new THREE.MeshBasicMaterial({ color: palette.white }),
      ];
      for (let i = 0; i < SPARK_COUNT; i++) {
        const mesh = new THREE.Mesh(geo, mats[i % 2]);
        mesh.visible = false;
        sparkRoot.add(mesh);
        sparks.push({ mesh, world: new THREE.Vector3(), vel: new THREE.Vector3(), age: SPARK_LIFE, spin: 0, size: 1 });
      }
    }
    root.updateWorldMatrix(true, false);
    if (emit) {
      sparkAcc += dt;
      while (sparkAcc >= SPARK_EVERY) {
        sparkAcc -= SPARK_EVERY;
        const s = sparks.find((p) => p.age >= SPARK_LIFE);
        if (!s) break;
        // Just behind him along his travel (facing yaw), around his middle.
        const back = 0.3 + sparkRng() * 0.2;
        sparkTmp.set(
          -Math.sin(yaw) * back + (sparkRng() - 0.5) * 0.35,
          r.coreY + (sparkRng() - 0.5) * 0.6,
          -Math.cos(yaw) * back + (sparkRng() - 0.5) * 0.35,
        );
        root.localToWorld(s.world.copy(sparkTmp));
        s.vel.set((sparkRng() - 0.5) * 0.5, 0.45 + sparkRng() * 0.45, (sparkRng() - 0.5) * 0.5);
        s.age = 0;
        s.spin = (sparkRng() - 0.5) * 12;
        s.size = 0.7 + sparkRng() * 0.7;
        s.mesh.visible = true;
      }
    } else {
      sparkAcc = 0;
    }
    for (const s of sparks) {
      if (s.age >= SPARK_LIFE) continue;
      s.age += dt;
      if (s.age >= SPARK_LIFE) {
        s.mesh.visible = false;
        continue;
      }
      s.world.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(Math.exp(-dt * 2)); // the drift eases off
      const k = s.age / SPARK_LIFE;
      // Pop in fast, then shrink away.
      const grow = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
      s.mesh.scale.setScalar(Math.max(0.001, s.size * grow));
      s.mesh.position.copy(root.worldToLocal(sparkTmp.copy(s.world)));
      s.mesh.rotation.y += s.spin * dt;
      s.mesh.rotation.x += s.spin * 0.5 * dt;
    }
  };

  const set = (name: AnimName, beatSize = 1, hold = 0): void => {
    size = Math.max(0.3, Math.min(1.6, beatSize));
    holdLeft = hold > 0 ? hold : 0;
    if (currentName === name) {
      if (ONE_SHOTS.has(name)) t = 0; // a fresh landing restarts its beat
      return; // otherwise keep phase continuity for repeats
    }
    copyPose(shown, from);
    blendT = 0;
    currentName = name;
    t = 0;
    fidgetT = -1;
    lookT = -1;
  };

  // ---- per-animation poses (write into `pose`) -------------------------------------
  const arm = (side: 'armL' | 'armR', rx: number, rz = 0): void => {
    pose.parts[side][0] = rx;
    pose.parts[side][2] = rz;
  };
  const leg = (side: 'legL' | 'legR', rx: number): void => {
    pose.parts[side][0] = rx;
  };

  const fidget = (e: number): void => {
    switch (kind.key) {
      case 'pip': {
        // A twinkle: the crown wiggles and the whole star gives a little spin-wobble.
        const w = Math.sin(Math.PI * e);
        pose.parts.antenna[2] = Math.sin(e * TAU * 2) * 0.35 * w;
        pose.parts.star[2] = Math.sin(e * TAU) * 0.35 * w;
        pose.y += w * 0.06;
        break;
      }
      case 'bounce': {
        const arc = Math.sin(Math.PI * e);
        pose.y += arc * 0.18;
        pose.sy *= 1 - arc * 0.1;
        pose.sx *= 1 + arc * 0.05;
        pose.sz *= 1 + arc * 0.05;
        break;
      }
      case 'glimmer':
        pose.parts.antenna[2] = Math.sin(e * TAU * 1.5) * 0.45;
        arm('armR', -1.2 * Math.sin(Math.PI * e), -0.3); // a cheeky little wave
        break;
      case 'tusk':
        pose.parts.ears[2] = Math.sin(e * TAU * 2) * 0.3;
        pose.parts.trunk[0] = -Math.sin(Math.PI * e) * 0.6; // trunk lifts
        break;
      case 'mallow': {
        // A big sleepy yawn: head tips back, mouth pops open.
        const w = Math.sin(Math.PI * e);
        pose.parts.head[0] = -0.35 * w;
        pose.sy *= 1 + w * 0.05;
        if (w > 0.4) fidgetExpr = 'surprised';
        arm('armL', -0.6 * w, 0.3 * w);
        arm('armR', -0.6 * w, -0.3 * w);
        break;
      }
      case 'rumble':
        pose.parts.tail[1] = Math.sin(e * TAU * 3) * 0.6; // happy tail wag
        pose.rz += Math.sin(e * TAU * 3) * 0.05;
        break;
      case 'jack':
        pose.parts.head[1] = Math.sin(e * TAU) * 0.5; // a little side-to-side wobble
        pose.parts.antenna[2] = Math.sin(e * TAU * 2) * 0.5;
        break;
      case 'wisp':
        pose.yaw = e * TAU; // twirls round on the spot
        pose.y += Math.sin(Math.PI * e) * 0.12;
        break;
      case 'rattle':
        // Spins his skull all the way round on his neck, jaw clacking.
        pose.parts.head[1] = smoothstep(e) * TAU;
        pose.parts.jaw[0] = Math.abs(Math.sin(e * TAU * 3)) * 0.3;
        break;
      case 'pops': {
        // A little shimmy, then he blows you a kiss.
        const w = Math.sin(Math.PI * e);
        pose.parts.bar[2] = Math.sin(e * TAU * 2) * 0.12 * w;
        pose.y += w * 0.04;
        kissP = e;
        break;
      }
      default:
        break;
    }
  };

  const idle = (dt: number): void => {
    // Breathing, a slow weight shift and relaxed arms.
    pose.y = Math.sin(t * 2) * 0.02;
    const breath = Math.sin(t * 1.6) * 0.022;
    pose.sy = 1 + breath;
    pose.sx = pose.sz = 1 - breath * 0.5;
    pose.rz = Math.sin(t * 0.85) * 0.035;
    const sway = Math.sin(t * 1.5) * 0.06;
    arm('armL', sway, 0.05);
    arm('armR', -sway, -0.05);
    if (kind.key === 'wisp') {
      // Drift: a slow floaty bob and lazily flapping nubs.
      pose.y = Math.sin(t * 2.2) * 0.06;
      pose.rz = Math.sin(t * 1.1) * 0.08;
      arm('armL', Math.sin(t * 2.2) * 0.25, 0.35);
      arm('armR', Math.sin(t * 2.2 + 0.6) * 0.25, -0.35);
    }

    // Look around now and then: the head (and a bit of the body) turns aside.
    if (lookT < 0 && t >= nextLook) {
      lookT = 0;
      lookDir = animRng() < 0.5 ? -1 : 1;
    }
    if (lookT >= 0) {
      lookT += dt;
      const u = clamp01(lookT / LOOK_TIME);
      const w = Math.sin(Math.PI * u);
      pose.parts.head[1] = lookDir * 0.55 * smoothstep(Math.min(1, w * 1.6));
      pose.yaw = lookDir * 0.12 * w;
      if (u >= 1) {
        lookT = -1;
        nextLook = t + 4 + animRng() * 4;
      }
    }

    if (fidgetT < 0 && t >= nextFidget) fidgetT = 0;
    if (fidgetT >= 0) {
      fidgetT += dt;
      fidget(smoothstep(clamp01(fidgetT / FIDGET_TIME)));
      if (fidgetT >= FIDGET_TIME) {
        fidgetT = -1;
        nextFidget = t + 6 + animRng() * 5;
      }
    }
  };

  const glide = (): void => {
    // Floaters sail from space to space in one smooth drift: a slow swell
    // that ignores the per-space step, a gentle lean into the travel, a lazy
    // sway. No hop, no squash and stretch. Arms (Wisp's nubs) trail softly.
    pose.y = Math.sin(t * 1.7) * 0.035;
    pose.rx = 0.12;
    pose.rz = Math.sin(t * 1.3) * 0.04;
    const drift = Math.sin(t * 2.2) * 0.12;
    arm('armL', 0.35 + drift, 0.4);
    arm('armR', 0.35 - drift, -0.4);
  };

  // How far the star must rise so its lowest tip stays on the ground at roll
  // angle `ang` (counter-clockwise from the front).
  const rollLift = (r: StarRoll, ang: number): number => {
    let depth = 0;
    for (const tip of r.tips) {
      depth = Math.max(depth, -tip.reach * Math.cos((tip.deg * Math.PI) / 180 - ang));
    }
    return Math.max(0, depth - r.restDepth);
  };

  const cartwheel = (r: StarRoll): void => {
    // Pip turns side-on so the path runs through his body, then rolls one
    // full turn per board space, tip over tip, with a light floaty arc.
    // The angle is wrapped, so stopping on a space blends back without
    // unwinding the turns he made.
    const turns = t / HOP_DURATION;
    const ang = angleDelta(0, turns * TAU);
    pose.yaw = Math.PI / 2;
    pose.parts.star[2] = ang;
    pose.y = rollLift(r, ang) + Math.sin(Math.PI * (turns % 1)) * 0.12;
    walkExpr = 'happy';
  };

  const walk = (): void => {
    if (roll) {
      cartwheel(roll);
      return;
    }
    if (floater) {
      glide();
      return;
    }
    // One hop per board space (hopDuration): crouch, spring up stretched,
    // tuck the legs at the top, land squashed. Lean into the hop.
    const cycle = HOP_DURATION;
    const p = (t % cycle) / cycle;
    const air = hopArc(p); // rises, hangs at the top, drops
    pose.y = air * 0.3;
    let stretch = 0;
    if (p < 0.18) stretch = -0.16 * Math.sin((p / 0.18) * Math.PI); // takeoff crouch
    else if (p < 0.55) stretch = 0.12 * Math.sin(((p - 0.18) / 0.37) * Math.PI); // stretch up
    else if (p > 0.86) stretch = -0.2 * Math.sin(((p - 0.86) / 0.14) * Math.PI); // landing squash
    pose.sy = 1 + stretch;
    pose.sx = pose.sz = 1 - stretch * 0.6;
    pose.rx = 0.16 + air * 0.06;
    pose.rz = Math.sin(p * TAU) * 0.05;
    const swing = Math.sin(p * TAU) * WALK_SWING;
    arm('armL', swing, 0.1);
    arm('armR', -swing, -0.1);
    leg('legL', -WALK_TUCK * air + 0.15);
    leg('legR', -WALK_TUCK * air - 0.15);
    // Rattle's jaw clacks open at the top of every hop.
    if (kind.key === 'rattle') pose.parts.jaw[0] = air * 0.32;
    // Pops pogos on his stick, the ice wobbling side to side.
    if (kind.key === 'pops') pose.parts.bar[2] = Math.sin(p * TAU) * 0.1;
  };

  const jump = (): void => {
    if (t < JUMP_CROUCH) {
      const e = smoothstep(t / JUMP_CROUCH);
      pose.sy = 1 - 0.22 * e;
      pose.sx = pose.sz = 1 + 0.12 * e;
      pose.y = -0.03 * e;
      arm('armL', 0.5 * e);
      arm('armR', 0.5 * e);
      setExpression('normal');
    } else if (t < JUMP_CROUCH + JUMP_AIR) {
      const p = (t - JUMP_CROUCH) / JUMP_AIR;
      pose.y = hopArc(p) * 0.95;
      // Stretched on the way up, round at the top, a little stretched falling.
      const s = p < 0.5 ? 0.18 * (1 - p * 2) : 0.06 * (p * 2 - 1);
      pose.sy = 1 + s;
      pose.sx = pose.sz = 1 - s * 0.6;
      if (kind.key === 'bounce') pose.rx = p * TAU; // front flip
      if (kind.key === 'pip') pose.parts.star[2] = -smoothstep(p) * TAU; // a full cartwheel
      if (kind.key === 'glimmer') pose.yaw = p * TAU; // pirouette
      if (kind.key === 'jack') pose.parts.head[1] = p * TAU; // pumpkin spin
      if (kind.key === 'wisp') pose.rz = Math.sin(p * TAU) * 0.5; // loop-de-sway
      if (kind.key === 'rumble') pose.parts.tail[0] = -0.6; // tail up
      if (kind.key === 'pops') pose.parts.bar[2] = -smoothstep(p) * TAU; // flips round his middle
      if (kind.key === 'rattle') {
        // His skull pops clean off, spins once, and lands back on his neck.
        headPop = Math.sin(Math.PI * p) * 0.6;
        pose.parts.head[1] = smoothstep(p) * TAU;
        pose.parts.jaw[0] = 0.4;
      }
      const up = ARMS_UP * smoothstep(Math.min(1, p * 3));
      arm('armL', up, 0.25);
      arm('armR', up, -0.25);
      leg('legL', -0.8);
      leg('legR', -0.8);
      setExpression('happy');
    } else {
      const p = clamp01((t - JUMP_CROUCH - JUMP_AIR) / JUMP_LAND);
      const el = easeOutElastic(p);
      pose.sy = 0.72 + 0.28 * el;
      pose.sx = pose.sz = 1.16 - 0.16 * el;
      arm('armL', ARMS_UP * (1 - el));
      arm('armR', ARMS_UP * (1 - el));
    }
    if (t >= JUMP_TOTAL) set('idle');
  };

  const cheer = (): void => {
    setExpression('happy');
    const pumpPhase = ((t % CHEER_PUMP_CYCLE) / CHEER_PUMP_CYCLE) * TAU;
    arm('armL', -2.5 * Math.max(0, Math.sin(pumpPhase)), 0.3);
    arm('armR', -2.5 * Math.max(0, Math.sin(pumpPhase + Math.PI)), -0.3);
    const hopP = (t % CHEER_HOP_CYCLE) / CHEER_HOP_CYCLE;
    const hop = Math.sin(Math.PI * hopP);
    pose.y = hop * 0.2;
    const s = hopP < 0.12 || hopP > 0.9 ? -0.12 : hop * 0.12;
    pose.sy = 1 + s;
    pose.sx = pose.sz = 1 - s * 0.55;
    pose.rz = Math.sin(t * 7) * 0.07;
    pose.yaw = Math.sin(t * 7) * 0.3;
    leg('legL', -0.5 * hop);
    leg('legR', -0.5 * hop);
    // Each hero celebrates their own way.
    switch (kind.key) {
      case 'pip':
        // Rocks side to side on his tips, crown bobbing along.
        pose.parts.star[2] = Math.sin(t * 7) * 0.22;
        pose.parts.antenna[2] = Math.sin(t * 14) * 0.2;
        break;
      case 'bounce':
        pose.y += hop * 0.12; // extra-springy
        pose.parts.ears[2] = Math.sin(t * 14) * 0.25;
        break;
      case 'glimmer':
        pose.parts.antenna[2] = Math.sin(t * 16) * 0.5;
        {
          // A quick pirouette every 1.8 s, facing front in between, so the
          // winner on a podium still shows its face.
          const c = (t % 1.8) / 0.55;
          if (c < 1) pose.yaw = smoothstep(c) * TAU;
        }
        break;
      case 'tusk':
        pose.parts.trunk[0] = -0.9 + Math.sin(t * 9) * 0.25; // trunk raised, trumpeting
        pose.parts.ears[2] = Math.sin(t * 10) * 0.35;
        break;
      case 'mallow':
        pose.parts.ears[2] = Math.sin(t * 16) * 0.3; // ears flick
        pose.sx *= 1.04; // extra round with joy
        break;
      case 'rumble':
        pose.parts.head[0] = -0.3; // chin up: ROAR
        pose.parts.tail[1] = Math.sin(t * 14) * 0.7;
        break;
      case 'jack':
        pose.y += 0.12 + hop * 0.1; // floats up in celebration
        pose.parts.antenna[1] = t * 8; // stem twirls like a propeller
        break;
      case 'wisp':
        pose.y += 0.1;
        pose.rz += Math.sin(t * 6) * 0.15;
        break;
      case 'rattle':
        // Cackles: the jaw chatters fast and the skull bobbles.
        pose.parts.jaw[0] = 0.08 + (0.5 + 0.5 * Math.sin(t * 30)) * 0.32;
        pose.parts.head[2] = Math.sin(t * 9) * 0.16;
        break;
      case 'pops':
        // Sways and blows kiss after kiss.
        pose.parts.bar[2] = Math.sin(t * 7) * 0.12;
        kissP = (t % 0.9) / 0.9;
        break;
      default:
        break;
    }
  };

  const sad = (): void => {
    setExpression('sad');
    pose.parts.head[0] = SAD_DROOP;
    const heave = Math.sin(Math.PI * ((t % 0.75) / 0.75)) * 0.08;
    arm('armL', SAD_LIMP + heave, 0.14);
    arm('armR', SAD_LIMP + heave * 0.7, -0.14);
    pose.rx = 0.16;
    pose.y = -0.06;
    pose.sy = 0.9 + Math.sin(t * 1.2) * 0.015;
    pose.sx = pose.sz = 1.04;
    pose.rz = Math.sin(t * 1.1) * 0.05; // slow, mopey sway
    if (kind.key === 'tusk') pose.parts.trunk[0] = 0.35; // trunk droops
    if (kind.key === 'glimmer') pose.parts.antenna[0] = 0.6;
    if (kind.key === 'jack') pose.parts.antenna[2] = 0.7; // stem wilts
    if (kind.key === 'rumble') pose.parts.tail[0] = 0.5; // tail drags
    if (kind.key === 'wisp') pose.y = -0.12; // sinks low
    if (kind.key === 'rattle') pose.parts.jaw[0] = 0.38; // jaw hangs open
    if (kind.key === 'pops') pose.rz += 0.16; // slumps over on his stick, melting
  };

  const squash = (): void => {
    setExpression(t < SQUASH_TIME * 0.6 ? 'surprised' : 'normal');
    const e = easeOutElastic(clamp01(t / SQUASH_TIME));
    pose.sy = 1 - 0.34 * heft.squash * (1 - e);
    pose.sx = pose.sz = 1 + 0.2 * heft.squash * (1 - e);
    const flail = 0.6 * (1 - e);
    arm('armL', -flail, 0.6 * (1 - e));
    arm('armR', flail, -0.6 * (1 - e));
    if (t >= SQUASH_TIME) set('idle');
  };

  // ---- acting beats (one-shots; each returns to idle) ---------------------------------
  const anticipate = (): void => {
    // The crouch before the leap: down and wide, arms back.
    const e = smoothstep(clamp01(t / ANTICIPATE_TIME));
    pose.sy = 1 - 0.16 * heft.squash * e;
    pose.sx = pose.sz = 1 + 0.09 * heft.squash * e;
    pose.y = -0.03 * e;
    pose.rx = 0.12 * e;
    arm('armL', 0.55 * e, 0.15);
    arm('armR', 0.55 * e, -0.15);
    if (t >= ANTICIPATE_TIME) set('idle');
  };

  const land = (): void => {
    // Squash in, spring up past rest by LAND_OVERSHOOT × heft, settle.
    const h = heft.land;
    const u = clamp01(t / LAND_TIME);
    let s: number;
    if (u < 0.25) {
      s = -LAND_SQUASH * h * smoothstep(u / 0.25);
    } else {
      const v = (u - 0.25) / 0.75;
      s =
        v < 0.45
          ? -LAND_SQUASH * h + (LAND_SQUASH + LAND_OVERSHOOT) * h * smoothstep(v / 0.45)
          : LAND_OVERSHOOT * h * (1 - smoothstep((v - 0.45) / 0.55));
    }
    pose.sy = 1 + s;
    pose.sx = pose.sz = 1 - s * 0.6;
    pose.y = Math.min(0, s) * 0.15;
    const out = Math.max(0, -s) * 3;
    arm('armL', -out * 0.4, 0.5 * out);
    arm('armR', -out * 0.4, -0.5 * out);
    if (t >= LAND_TIME) set('idle');
  };

  const shock = (): void => {
    // A jolt: hop back stretched, arms flung up, then sag back to rest.
    setExpression('surprised');
    const u = clamp01(t / SHOCK_TIME);
    const w = Math.sin(Math.PI * u);
    const jolt = t < 0.3 ? Math.sin((Math.PI * t) / 0.3) : 0;
    pose.y = jolt * 0.22;
    pose.sy = 1 + 0.14 * (1 - smoothstep(u));
    pose.sx = pose.sz = 1 - 0.07 * (1 - smoothstep(u));
    pose.rx = -0.25 * w;
    arm('armL', -2.2 * w, 0.6 * w);
    arm('armR', -2.2 * w, -0.6 * w);
    if (kind.key === 'rattle') pose.parts.jaw[0] = 0.4 * w; // jaw drops
    if (kind.key === 'tusk') pose.parts.ears[2] = 0.5 * w; // ears flare
    if (t >= SHOCK_TIME) set('idle');
  };

  const laugh = (): void => {
    // Holding the belly, head tipped back, shaking with it.
    setExpression('happy');
    const w = Math.sin(Math.PI * clamp01(t / LAUGH_TIME));
    pose.y = Math.abs(Math.sin(t * 16)) * 0.05 * w;
    pose.sy = 1 + Math.sin(t * 32) * 0.03 * w;
    pose.sx = pose.sz = 1 - Math.sin(t * 32) * 0.015 * w;
    pose.rz = Math.sin(t * 8) * 0.06 * w;
    pose.rx = -0.12 * w;
    pose.parts.head[0] = -0.25 * w;
    arm('armL', 0.7 * w, 0.5 * w);
    arm('armR', 0.7 * w, -0.5 * w);
    if (kind.key === 'rattle') pose.parts.jaw[0] = (0.5 + 0.5 * Math.sin(t * 30)) * 0.35 * w;
    if (t >= LAUGH_TIME) set('idle');
  };

  const sulkBig = (): void => {
    // A stomp, then a long heavy slump.
    setExpression('sad');
    const w = Math.sin(Math.PI * clamp01(t / SULK_TIME));
    const stomp = t < 0.3 ? Math.sin((Math.PI * t) / 0.3) : 0;
    pose.y = -0.08 * w + stomp * 0.1;
    pose.sy = 1 - 0.12 * w + stomp * 0.06;
    pose.sx = pose.sz = 1 + 0.06 * w;
    pose.rx = 0.22 * w;
    pose.rz = Math.sin(t * 1.4) * 0.06 * w;
    pose.parts.head[0] = 0.45 * w;
    arm('armL', 0.5 * w, 0.18 * w);
    arm('armR', 0.5 * w, -0.18 * w);
    leg('legL', -0.6 * stomp);
    if (kind.key === 'tusk') pose.parts.trunk[0] = 0.45 * w;
    if (kind.key === 'jack') pose.parts.antenna[2] = 0.8 * w;
    if (t >= SULK_TIME) set('idle');
  };

  /** A reaction's size: scale the beat's offsets from rest. */
  const scalePose = (p: Pose, k: number): void => {
    p.y *= k;
    p.sx = 1 + (p.sx - 1) * k;
    p.sy = 1 + (p.sy - 1) * k;
    p.sz = 1 + (p.sz - 1) * k;
    p.rx *= k;
    p.rz *= k;
    p.yaw *= k;
    for (const key of PART_KEYS) {
      p.parts[key][0] *= k;
      p.parts[key][1] *= k;
      p.parts[key][2] *= k;
    }
  };

  // ---- apply ---------------------------------------------------------------------------
  const applyPose = (p: Pose): void => {
    rig.position.y = basePosY + p.y;
    rig.scale.set(baseScale.x * p.sx, baseScale.y * p.sy, baseScale.z * p.sz);
    rig.rotation.x = baseRotX + p.rx;
    rig.rotation.z = baseRotZ + p.rz;
    rig.rotation.y = yaw + p.yaw;
    for (const k of PART_KEYS) {
      const obj = parts[k];
      const b = partBase[k];
      if (!obj || !b) continue;
      if (starArms && (k === 'armL' || k === 'armR')) {
        // Pip's arms are sideways star points: swinging them about x would
        // only twist them. A raise (rx < 0) sweeps the point up instead,
        // clamped so it never folds into the crown; a little rx stays for depth.
        const side = k === 'armR' ? 1 : -1;
        const [rx, ry, rz] = p.parts[k];
        const lift = Math.min(0.7, Math.max(-0.5, -rx * 0.4));
        obj.rotation.set(b.x + rx * 0.15, b.y + ry, b.z + side * lift + rz * 0.3);
        continue;
      }
      obj.rotation.set(b.x + p.parts[k][0], b.y + p.parts[k][1], b.z + p.parts[k][2]);
    }
  };

  const update = (dt: number): void => {
    t += dt;

    // Facing: critically-damped turn the SHORT way round (never a 340° spin).
    const prevYaw = yaw;
    yaw += angleDelta(yaw, targetYaw) * (1 - Math.exp(-dt * 12));
    yawRate = dt > 0 ? angleDelta(prevYaw, yaw) / dt : 0;

    resetPose(pose);
    walkExpr = null;
    headPop = 0;
    kissP = -1;
    fidgetExpr = null;
    // Read before the switch: a beat that ends this frame still shows its sized pose.
    const sized = size !== 1 && SIZED.has(currentName);
    switch (currentName) {
      case 'idle':
        idle(dt);
        break;
      case 'walk':
        walk();
        break;
      case 'jump':
        jump();
        break;
      case 'cheer':
        cheer();
        break;
      case 'sad':
        sad();
        break;
      case 'squash':
        squash();
        break;
      case 'anticipate':
        anticipate();
        break;
      case 'land':
        land();
        break;
      case 'shock':
        shock();
        break;
      case 'laugh':
        laugh();
        break;
      case 'sulkBig':
        sulkBig();
        break;
    }
    if (sized) scalePose(pose, size);
    if (holdLeft > 0) {
      holdLeft -= dt;
      if (holdLeft <= 0) set('idle');
    }

    // lookAt: the head turns toward the target, relative to facing, damped.
    if (looking && lookHold > 0) {
      lookHold -= dt;
      if (lookHold <= 0) looking = false;
    }
    if (looking || headYaw !== 0) {
      let want = 0;
      if (looking) {
        rig.getWorldPosition(rigWorld);
        const dx = lookTarget.x - rigWorld.x;
        const dz = lookTarget.z - rigWorld.z;
        if (dx * dx + dz * dz > 1e-6) {
          want = Math.max(-LOOK_CLAMP, Math.min(LOOK_CLAMP, angleDelta(yaw, Math.atan2(dx, dz))));
        }
      }
      headYaw += (want - headYaw) * (1 - Math.exp(-dt * LOOK_RATE));
      if (!looking && Math.abs(headYaw) < 1e-4) headYaw = 0;
      if (parts.head) pose.parts.head[1] += headYaw;
      else pose.yaw += headYaw * 0.5; // no neck: the body turns a little instead
    }

    // Floaters: rise to hover height and settle back down gently.
    if (floater) {
      const target = floater.always || currentName === 'walk' || currentName === 'cheer' ? 1 : 0;
      lift += (target - lift) * (1 - Math.exp(-dt * LIFT_RATE));
      pose.y += lift * floater.height;
      if (!floater.always) {
        // Lift-off squash: a little stretch while rising, settle on landing.
        const rising = (target - lift) * 0.12;
        pose.sy *= 1 + rising;
        pose.sx *= 1 - rising * 0.5;
        pose.sz *= 1 - rising * 0.5;
      }
    }
    // Jack's pumpkin trail: out while he travels, tucked away at rest. Each
    // mini pumpkin bobs and sways a beat behind the one in front of it.
    if (trail) {
      const want = currentName === 'walk' ? 1 : 0;
      trailOn += (want - trailOn) * (1 - Math.exp(-dt * TRAIL_RATE));
      trail.visible = trailOn > 0.03;
      if (trail.visible) {
        trail.scale.setScalar(Math.max(0.001, trailOn));
        trail.children.forEach((mini, k) => {
          const ph = t * 4.2 - (k + 1) * 0.9;
          mini.position.y = (mini.userData.baseY as number) + Math.sin(ph) * 0.07;
          mini.position.x = Math.sin(ph * 0.5) * 0.08 * (k + 1);
          mini.rotation.y = Math.sin(ph * 0.7) * 0.4;
          mini.rotation.z = Math.sin(ph) * 0.15;
        });
      }
    }

    if (roll) tickSparkles(dt, currentName === 'walk', roll);

    // Expressions owned by the idle/walk states: blink now and then.
    if (currentName === 'idle' || currentName === 'walk') {
      if (blinkT < 0 && t >= nextBlink) blinkT = 0;
      if (blinkT >= 0) {
        blinkT += dt;
        setExpression(blinkT < BLINK_TIME ? 'blink' : 'normal');
        if (blinkT >= BLINK_TIME) {
          blinkT = -1;
          nextBlink = t + 2.5 + animRng() * 3;
          // Sometimes a quick double blink.
          if (animRng() < 0.25) nextBlink = t + 0.18;
        }
      } else {
        setExpression(fidgetExpr ?? (currentName === 'walk' ? walkExpr : null) ?? 'normal');
      }
    }

    // Secondary motion: springs pushed by vertical velocity and turning.
    const vy = dt > 0 ? (pose.y - lastY) / dt : 0;
    lastY = pose.y;
    for (let i = 0; i < SPRING_KEYS.length; i++) {
      const s = spring[i];
      const kx = -vy * 0.09; // rising: floppy bits trail down
      const kz = -yawRate * 0.05; // turning: they swing out
      const K = 120;
      const D = 9;
      s.vx += (K * (kx - s.x) - D * s.vx) * dt;
      s.x += s.vx * dt;
      s.vz += (K * (kz - s.z) - D * s.vz) * dt;
      s.z += s.vz * dt;
      const key = SPRING_KEYS[i];
      pose.parts[key][0] += Math.max(-0.6, Math.min(0.6, s.x));
      pose.parts[key][2] += Math.max(-0.5, Math.min(0.5, s.z));
    }

    // Cross-fade from the previous animation's last pose.
    if (blendT < BLEND_TIME) {
      blendT += dt;
      const e = smoothstep(clamp01(blendT / BLEND_TIME));
      const mix = (a: number, b: number): number => a + (b - a) * e;
      shown.y = mix(from.y, pose.y);
      shown.sx = mix(from.sx, pose.sx);
      shown.sy = mix(from.sy, pose.sy);
      shown.sz = mix(from.sz, pose.sz);
      shown.rx = mix(from.rx, pose.rx);
      shown.rz = mix(from.rz, pose.rz);
      shown.yaw = from.yaw + angleDelta(from.yaw, pose.yaw) * e;
      for (const k of PART_KEYS) {
        for (let a = 0; a < 3; a++) shown.parts[k][a] = mix(from.parts[k][a], pose.parts[k][a]);
      }
    } else {
      copyPose(pose, shown);
    }
    // Keep the shown yaw offset bounded so a spin-on-the-spot blends cleanly.
    shown.yaw = angleDelta(0, shown.yaw);
    // Pip rolls on his tips: whatever the blend or animation, never let the
    // star's lowest tip sink into the ground at its current spin.
    if (roll) shown.y = Math.max(shown.y, rollLift(roll, shown.parts.star[2]));
    applyPose(shown);
    if (kind.key === 'rattle' && parts.head) parts.head.position.y = headBaseY + headPop;
    if (kiss && kissBase) {
      // The kiss pops out of his lips, drifts up and away, and shrinks off.
      kiss.visible = kissP >= 0 && kissP < 1;
      if (kiss.visible) {
        const grow = kissP < 0.2 ? kissP / 0.2 : 1 - ((kissP - 0.2) / 0.8) * 0.7;
        kiss.position.set(
          kissBase.x + kissP * 0.22 + Math.sin(kissP * TAU * 1.5) * 0.03,
          kissBase.y + kissP * 0.75,
          kissBase.z + kissP * 0.25,
        );
        kiss.scale.setScalar(Math.max(0.001, grow * 1.3));
        kiss.rotation.z = Math.sin(kissP * TAU * 2) * 0.3;
      }
    }
  };

  const setFacing = (angle: number): void => {
    targetYaw = angle;
  };

  const lookAt = (target: THREE.Vector3 | null, hold = 0): void => {
    if (target) {
      lookTarget.copy(target);
      looking = true;
      lookHold = hold > 0 ? hold : 0;
    } else {
      looking = false;
    }
  };

  return {
    set,
    current: (): AnimName => currentName,
    update,
    setFacing,
    lookAt,
  };
}
