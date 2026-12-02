/** Fixed input sets for the dmath golden vectors. Shared by the test and the vector writer. */
import { mulberry32 } from "../src/rng";
import { dsin, dcos, dtan, datan, datan2, dhypot, dexp, dlog, dpow, dcbrt } from "../src/dmath";
import { hashFloats } from "../src/simHash";

export const VECTOR_SAMPLES = 2000;

type Fn = { name: string; d: (r: () => number) => [number, number]; budget: number; relative?: boolean };

/** Each entry: draw inputs from the rng, return [dmath value, native value]. */
export const FUNCTIONS: Fn[] = [
  { name: "dsin", budget: 1e-6, d: (r) => { const x = (r() - 0.5) * 400; return [dsin(x), Math.sin(x)]; } },
  { name: "dcos", budget: 1e-6, d: (r) => { const x = (r() - 0.5) * 400; return [dcos(x), Math.cos(x)]; } },
  { name: "dtan", budget: 1e-6, relative: true, d: (r) => { const x = (r() - 0.5) * 2.8; return [dtan(x), Math.tan(x)]; } },
  { name: "datan", budget: 1e-6, d: (r) => { const x = (r() - 0.5) * 200; return [datan(x), Math.atan(x)]; } },
  { name: "datan2", budget: 1e-6, d: (r) => { const y = r() - 0.5; const x = r() - 0.5; return [datan2(y, x), Math.atan2(y, x)]; } },
  { name: "dhypot", budget: 1e-12, relative: true, d: (r) => { const y = (r() - 0.5) * 50; const x = (r() - 0.5) * 50; return [dhypot(x, y), Math.hypot(x, y)]; } },
  { name: "dexp", budget: 1e-9, relative: true, d: (r) => { const x = (r() - 0.5) * 40; return [dexp(x), Math.exp(x)]; } },
  { name: "dlog", budget: 1e-9, d: (r) => { const x = r() * 1e4 + 1e-6; return [dlog(x), Math.log(x)]; } },
  { name: "dpow", budget: 1e-9, relative: true, d: (r) => { const b = r() * 10 + 0.01; const p = (r() - 0.5) * 8; return [dpow(b, p), Math.pow(b, p)]; } },
  { name: "dcbrt", budget: 1e-9, relative: true, d: (r) => { const x = (r() - 0.5) * 2000; return [dcbrt(x), Math.cbrt(x)]; } },
];

export function runVectors(seed = 0x5eed1): Record<string, { hash: string; maxErr: number; first: number[] }> {
  const out: Record<string, { hash: string; maxErr: number; first: number[] }> = {};
  for (const f of FUNCTIONS) {
    const r = mulberry32(seed);
    const vals: number[] = [];
    let maxErr = 0;
    for (let i = 0; i < VECTOR_SAMPLES; i++) {
      const [d, n] = f.d(r);
      vals.push(d);
      const err = f.relative ? Math.abs(d - n) / Math.max(1, Math.abs(n)) : Math.abs(d - n);
      maxErr = Math.max(maxErr, err);
    }
    out[f.name] = { hash: hashFloats(vals), maxErr, first: vals.slice(0, 4) };
  }
  return out;
}

/** The exact S0 phone-test sequence (Joey's iPhone, Linux WebKit, Chromium, Node all gave 5197ebdc). */
export function runS0Sequence(seed = 0xc0ffee, samples = 2000): string {
  const r = mulberry32(seed);
  const d: number[] = [];
  for (let i = 0; i < samples; i++) {
    const x = (r() - 0.5) * 400;
    const y = r() - 0.5;
    const z = r() - 0.5;
    d.push(dsin(x), dcos(x), datan2(y, z), dhypot(y, z));
  }
  return hashFloats(d);
}
