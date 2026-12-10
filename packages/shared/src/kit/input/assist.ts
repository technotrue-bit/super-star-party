/**
 * SUPER STAR PARTY — aim assist on the ground plane. Pulls an aim toward the
 * nearest-in-angle target inside a cone, by a strength. Uses only the
 * deterministic math from @ssp/contract (never Math trig), so a seeded sim
 * that adopts it replays the same on every machine.
 */
import { datan2, dcos, dhypot, dsin } from "@ssp/contract/dmath";

const DEG = 3.141592653589793 / 180;

/**
 * `aim` is a ground direction (its length is kept). A target counts when it
 * is within `coneDeg` of the aim line as seen from `from`; the aim turns
 * toward the closest such target by `strength` (0 none, 1 dead on).
 */
export function assist(
  aim: { x: number; z: number },
  from: { x: number; z: number },
  targets: readonly { x: number; z: number }[],
  o: { coneDeg: number; strength: number },
): { x: number; z: number } {
  const len = dhypot(aim.x, aim.z);
  if (len < 1e-9 || o.strength <= 0) return aim;
  const aimYaw = datan2(aim.x, aim.z);
  let best = Infinity;
  let bestOff = 0;
  for (const t of targets) {
    const dx = t.x - from.x;
    const dz = t.z - from.z;
    if (dhypot(dx, dz) < 1e-9) continue;
    let off = datan2(dx, dz) - aimYaw;
    if (off > 180 * DEG) off -= 360 * DEG;
    if (off < -180 * DEG) off += 360 * DEG;
    const abs = off < 0 ? -off : off;
    if (abs <= o.coneDeg * DEG && abs < best) {
      best = abs;
      bestOff = off;
    }
  }
  if (best === Infinity) return aim;
  const yaw = aimYaw + bestOff * (o.strength > 1 ? 1 : o.strength);
  return { x: dsin(yaw) * len, z: dcos(yaw) * len };
}
