/**
 * SUPER STAR PARTY — the title screen's scenic board orbit. The menu floats
 * over a graceful, cinematic low-angle turn around the first island board,
 * showing off the 3D tents, carousel, trees, cliffs, sparkling sea, and
 * sunlit sky horizon instead of a flat top-down map.
 *
 * Presentation only: a pure pose from elapsed seconds and the viewport
 * aspect. It never touches match state or the rng.
 */
import * as THREE from "three";
import type { BoardDef } from "./boardData";

/** Seconds for one full graceful turn around the island (~3.1 deg/sec). */
export const TITLE_ORBIT_PERIOD = 115;
/**
 * Base camera elevation above the ground plane (radians, ~28.6 deg): a warm,
 * cinematic 3/4 island vista where landmarks, trees, cliffs, sea, and sky
 * horizon all read with lush 3D depth instead of feeling top-down.
 */
export const TITLE_ORBIT_ELEV = 0.5;
/** Gentle aerial breathing amplitude (radians, ~±1.8 deg) that loops smoothly twice per orbit. */
const ELEV_BREATHE = 0.032;
/** Opening yaw offset (radians) so the first frame shows a flattering 3/4 postcard angle. */
const START_YAW = 0.42;
/** Landmarks reach ~5u past the space loop; keep them comfortably framed. */
const SCENERY_PAD = 5.2;
/** Slightly elevated gaze so the sunlit sky horizon crowns the top behind the logo. */
const LOOK_Y = 2.0;

export interface OrbitPose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

/**
 * Camera pose `t` seconds into the orbit around `def`, for a camera with
 * vertical field of view `fovDeg` and the given aspect (w / h). The distance
 * fits the board's radius to the narrower half-angle, so a portrait phone
 * pulls back until the island still spans the screen width gracefully.
 */
export function titleOrbitPose(
  def: BoardDef,
  t: number,
  aspect: number,
  fovDeg: number,
  out: OrbitPose = { pos: new THREE.Vector3(), look: new THREE.Vector3() }
): OrbitPose {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of def.spaces) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.y);
    maxZ = Math.max(maxZ, s.y);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  // The orbit circles every side, so fit the radius around the island landmarks.
  const R = Math.hypot(maxX - minX, maxZ - minZ) / 2 + SCENERY_PAD;

  const halfV = THREE.MathUtils.degToRad(fovDeg) / 2;
  const halfH = Math.atan(Math.tan(halfV) * Math.max(0.1, aspect));
  const half = Math.min(halfV, halfH);
  // Bring the island closer than a map overview so tents, carousel & shoreline shine.
  const dist = (R / Math.sin(half)) * (aspect < 1 ? 0.85 : 0.78);

  const yaw = START_YAW + (t / TITLE_ORBIT_PERIOD) * Math.PI * 2;
  const elev = TITLE_ORBIT_ELEV + Math.sin((t / TITLE_ORBIT_PERIOD) * Math.PI * 4) * ELEV_BREATHE;
  const flat = dist * Math.cos(elev);
  out.pos.set(cx + Math.sin(yaw) * flat, LOOK_Y + dist * Math.sin(elev), cz + Math.cos(yaw) * flat);
  out.look.set(cx, LOOK_Y, cz);
  return out;
}

/**
 * Near plane for the orbit camera: keeps 24-bit depth precision crisp between
 * sandy lanes and space disks while staying well clear of near-rim landmarks
 * at the lower scenic elevation.
 */
export function titleOrbitNear(pose: OrbitPose): number {
  return Math.max(0.1, pose.pos.distanceTo(pose.look) * 0.18);
}
