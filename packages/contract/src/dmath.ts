/**
 * Deterministic math for sim code. Built from + - * / and Math.sqrt / Math.floor
 * only; IEEE 754 rounds those exactly, so every engine (V8, JavaScriptCore,
 * SpiderMonkey) returns the same bits. Native Math.sin/cos/atan2/exp/log/pow are
 * NOT bit-identical across engines (S0: three different hashes on three engines).
 *
 * dsin, dcos, datan2, dhypot are bit-for-bit the S0 spike versions that matched on
 * Joey's iPhone (hash 5197ebdc). Error budget vs native Math: 1e-6 (measured ~7e-10
 * for |x| < 200). The polynomial can overshoot +-1 by under 7e-10 (dcos(0) = 1 + 6.6e-10),
 * so clamp before any acos-style use.
 */
export const PI = 3.141592653589793;
export const TWO_PI = 6.283185307179586;
export const HALF_PI = 1.5707963267948966;
export const LN2 = 0.6931471805599453;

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

export function dtan(x: number): number {
  return dsin(x) / dcos(x);
}

export function dhypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

/** atan for any z: halve the angle twice with sqrt, then a short series. */
export function datan(z: number): number {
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

/** 2^k for an integer k, by exact doubling/halving (no Math.pow). |k| is clamped to 1100. */
function pow2(k: number): number {
  let n = Math.max(-1100, Math.min(1100, k));
  let r = 1;
  if (n > 0) {
    while (n >= 32) {
      r *= 4294967296;
      n -= 32;
    }
    while (n-- > 0) r *= 2;
  } else if (n < 0) {
    while (n <= -32) {
      r /= 4294967296;
      n += 32;
    }
    while (n++ < 0) r /= 2;
  }
  return r;
}

/** e^x. Range-reduced to |r| <= ln2/2, then a degree-13 series. Overflows to Infinity past ~709. */
export function dexp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709.78) return Infinity;
  if (x < -745.2) return 0;
  const k = Math.floor(x / LN2 + 0.5);
  const r = x - k * LN2;
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= 13; i++) {
    term = (term * r) / i;
    sum += term;
  }
  // Split the scale so subnormal results do not lose the whole mantissa at once.
  if (k < -1000) return sum * pow2(k + 1000) * pow2(-1000);
  return sum * pow2(k);
}

/** Natural log. x = m * 2^e with m in [sqrt(1/2), sqrt(2)), then 2*atanh((m-1)/(m+1)). */
export function dlog(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let m = x;
  let e = 0;
  while (m >= 4294967296) {
    m /= 4294967296;
    e += 32;
  }
  while (m < 1 / 4294967296) {
    m *= 4294967296;
    e -= 32;
  }
  while (m >= 1.4142135623730951) {
    m /= 2;
    e++;
  }
  while (m < 0.7071067811865476) {
    m *= 2;
    e--;
  }
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let term = s;
  let sum = 0;
  for (let i = 1; i <= 25; i += 2) {
    sum += term / i;
    term *= s2;
  }
  return 2 * sum + e * LN2;
}

/** b^p. Integer powers use exact repeated multiplication; others use dexp(p * dlog(b)). */
export function dpow(b: number, p: number): number {
  if (p === 0) return 1;
  if (b !== b || p !== p) return NaN;
  if (Number.isInteger(p) && Math.abs(p) <= 64) {
    let n = Math.abs(p);
    let base = b;
    let r = 1;
    while (n > 0) {
      if (n & 1) r *= base;
      base *= base;
      n >>= 1;
    }
    return p < 0 ? 1 / r : r;
  }
  if (b === 0) return p > 0 ? 0 : Infinity;
  if (b < 0) {
    if (!Number.isInteger(p)) return NaN;
    const mag = dexp(p * dlog(-b));
    return Math.abs(p) % 2 === 1 ? -mag : mag;
  }
  return dexp(p * dlog(b));
}

/** Cube root via dpow, sign-preserving. */
export function dcbrt(x: number): number {
  if (x === 0) return x;
  return x < 0 ? -dpow(-x, 1 / 3) : dpow(x, 1 / 3);
}

/** Linear interpolation helper that games use with dmath (exact ops only). */
export function dlerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
