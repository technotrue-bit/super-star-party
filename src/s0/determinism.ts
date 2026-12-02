/** S0 determinism checks: fixed-seed dmath sequence and fixed-seed Rapier steps, as short hashes. */
import { mulberry32 } from "../core/rng";
import { dsin, dcos, datan2, dhypot } from "./dmath";
import { hashFloats, round1 } from "./stats";

export interface DmathResult {
  samples: number;
  /** Must match on every device (exact IEEE operations only). */
  dmathHash: string;
  /** Hash of the engine's own Math.sin/cos/atan2/hypot on the same inputs. May differ by device. */
  nativeHash: string;
  maxErrVsNative: number;
}

export function runDmath(seed = 0xc0ffee, samples = 2000): DmathResult {
  const r = mulberry32(seed);
  const d: number[] = [];
  const n: number[] = [];
  let maxErr = 0;
  for (let i = 0; i < samples; i++) {
    const x = (r() - 0.5) * 400;
    const y = r() - 0.5;
    const z = r() - 0.5;
    const ds = [dsin(x), dcos(x), datan2(y, z), dhypot(y, z)];
    const ns = [Math.sin(x), Math.cos(x), Math.atan2(y, z), Math.hypot(y, z)];
    for (let k = 0; k < 4; k++) {
      d.push(ds[k]);
      n.push(ns[k]);
      maxErr = Math.max(maxErr, Math.abs(ds[k] - ns[k]));
    }
  }
  return { samples, dmathHash: hashFloats(d), nativeHash: hashFloats(n), maxErrVsNative: Number(maxErr.toExponential(2)) };
}

export interface RapierResult {
  ok: boolean;
  steps: number;
  bodies: number;
  /** Must match on every device if Rapier is deterministic across them. */
  hash: string;
  initMs: number;
  stepMs: number;
  error?: string;
}

export async function runRapier(seed = 0x5eed, steps = 300, bodies = 24): Promise<RapierResult> {
  const t0 = performance.now();
  try {
    const RAPIER = (await import("@dimforge/rapier3d-compat")).default;
    await RAPIER.init();
    const t1 = performance.now();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 60;
    world.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.5, 30).setTranslation(0, -0.5, 0));
    const r = mulberry32(seed);
    const handles: InstanceType<typeof RAPIER.RigidBody>[] = [];
    for (let i = 0; i < bodies; i++) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation((r() - 0.5) * 10, 1 + r() * 8, (r() - 0.5) * 10)
          .setLinvel((r() - 0.5) * 6, 0, (r() - 0.5) * 6),
      );
      const shape = i % 2 === 0 ? RAPIER.ColliderDesc.ball(0.4 + r() * 0.3) : RAPIER.ColliderDesc.cuboid(0.4, 0.4, 0.4);
      world.createCollider(shape.setRestitution(0.6), body);
      handles.push(body);
    }
    const trace: number[] = [];
    for (let s = 1; s <= steps; s++) {
      world.step();
      if (s % 50 === 0) {
        for (const b of handles) {
          const p = b.translation();
          const q = b.rotation();
          trace.push(p.x, p.y, p.z, q.x, q.y, q.z, q.w);
        }
      }
    }
    const t2 = performance.now();
    world.free();
    return { ok: true, steps, bodies, hash: hashFloats(trace), initMs: round1(t1 - t0), stepMs: round1(t2 - t1) };
  } catch (err) {
    return { ok: false, steps, bodies, hash: "none", initMs: round1(performance.now() - t0), stepMs: 0, error: String(err) };
  }
}
