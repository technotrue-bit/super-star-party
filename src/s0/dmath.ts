/**
 * Spike copy of the planned `dmath`: sin, cos, atan2, hypot built from + - * / and sqrt only.
 * Those five operations are exactly rounded by IEEE 754, so every engine returns the same bits.
 * Accurate to about 1e-9 for |x| < 1e4 (plan budget 1e-6). Math.floor is exact too.
 */
const PI = 3.141592653589793;
const TWO_PI = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

export function dsin(x: number): number {
  let r = x - Math.floor(x / TWO_PI + 0.5) * TWO_PI; // [-PI, PI]
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  const r2 = r * r;
  const p = 1 + r2 * (-1 / 6 + r2 * (1 / 120 + r2 * (-1 / 5040 + r2 * (1 / 362880 + r2 * (-1 / 39916800 + r2 * (1 / 6227020800))))));
  return r * p;
}

export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

export function dhypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

/** atan for any z: halve the angle twice with sqrt, then a short series. */
function datan(z: number): number {
  const neg = z < 0;
  let a = neg ? -z : z;
  const inv = a > 1;
  if (inv) a = 1 / a;
  a = a / (1 + Math.sqrt(1 + a * a));
  a = a / (1 + Math.sqrt(1 + a * a));
  const a2 = a * a;
  let r = a * (1 + a2 * (-1 / 3 + a2 * (1 / 5 + a2 * (-1 / 7 + a2 * (1 / 9 + a2 * (-1 / 11))))));
  r *= 4;
  if (inv) r = HALF_PI - r;
  return neg ? -r : r;
}

export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  if (x === 0) return y > 0 ? HALF_PI : -HALF_PI;
  const a = datan(y / x);
  if (x > 0) return a;
  return y >= 0 ? a + PI : a - PI;
}
