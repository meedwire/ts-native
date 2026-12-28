/**
 * `Math.sinh/cosh/tanh/asinh/acosh/atanh/expm1/log1p/fround`: fdlibm's algorithms, in double arithmetic only (no libm), so every
 * system gives the same digits; the last one may differ from V8. Woven only when a source calls one of them, apart from math.ts.
 */
import { __ntsc_math_exp, __ntsc_math_frexp, __ntsc_math_frexp_exponent, __ntsc_math_log, __ntsc_math_pow2, __ntsc_math_sqrt, __ntsc_to_number } from "./index.ts";

function __ntsc_math_reach(x: number): number {
  return x < 0 ? -x : x;
}

const __NTSC_MATH_LN2 = 0.6931471805599453;
const __NTSC_MATH_LN2_TOP = 6.93147180369123816490e-01;
const __NTSC_MATH_LN2_REST = 1.90821492927058770002e-10;
const __NTSC_MATH_TINY = 3.725290298461914e-9;

/** exp(x) - 1, with the digits that subtracting 1 would lose near 0. */
export function __ntsc_math_expm1(value: unknown): number {
  const start = __ntsc_to_number(value);
  if (start !== start || start === 0 || start === Infinity) return start;
  if (start > 709.782712893384) return Infinity;
  if (start < -38.816242111356935) return -1;
  const size = __ntsc_math_reach(start);
  if (size < 5.551115123125783e-17) return start;
  let x = start;
  let k = 0;
  let c = 0;
  if (size > 0.34657359027997264) {
    if (size < 1.0397207708399179) k = start < 0 ? -1 : 1;
    else k = __ntsc_math_whole(1.44269504088896338700 * start + (start < 0 ? -0.5 : 0.5));
    const high = start - k * __NTSC_MATH_LN2_TOP;
    const low = k * __NTSC_MATH_LN2_REST;
    x = high - low;
    c = high - x - low;
  }
  const half = 0.5 * x;
  const square = x * half;
  const r = 1 + square * (-3.33333333333331316428e-02 + square * (1.58730158725481460165e-03 + square * (-7.93650757867487942473e-05 +
    square * (4.00821782732936239552e-06 + square * -2.01099218183624371326e-07))));
  const t = 3 - r * half;
  let e = square * ((r - t) / (6 - x * t));
  if (k === 0) return x - (x * e - square);
  e = x * (e - c) - c - square;
  if (k === -1) return 0.5 * (x - e) - 0.5;
  if (k === 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e);
  if (k <= -2 || k > 56) {
    const y = 1 - (e - x);
    return (k === 1024 ? y * 2 * __ntsc_math_pow2(1023) : y * __ntsc_math_pow2(k)) - 1;
  }
  const less = __ntsc_math_pow2(-k);
  const y = k < 20 ? 1 - less - (e - x) : x - (e + less) + 1;
  return y * __ntsc_math_pow2(k);
}
/** Towards zero. */
function __ntsc_math_whole(x: number): number {
  return x < 0 ? -Math.floor(-x) : Math.floor(x);
}

/** log(1 + x), with the digits that adding 1 would lose near 0. */
export function __ntsc_math_log1p(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x < -1) return NaN;
  if (x === -1) return -Infinity;
  if (x === 0 || x === Infinity) return x;
  const size = __ntsc_math_reach(x);
  if (size < 1.862645149230957e-9) return size < 5.551115123125783e-17 ? x : x - x * x * 0.5;
  let f = x;
  let k = 0;
  let c = 0;
  if (x <= -0.2928932188134525 || x >= 0.41421356237309503) {
    let u = x;
    if (x < 9007199254740992) u = 1 + x;
    let m = __ntsc_math_frexp(u);
    k = __ntsc_math_frexp_exponent;
    if (x < 9007199254740992) c = (k > 0 ? 1 - (u - x) : x - (u - 1)) / u;
    if (m >= 1.4142135623730951) {
      m = m * 0.5;
      k += 1;
    }
    f = m - 1;
  }
  const square = 0.5 * f * f;
  const s = f / (2 + f);
  const z = s * s;
  const r = z * (6.666666666666735130e-01 + z * (3.999999999940941908e-01 + z * (2.857142874366239149e-01 + z * (2.222219843214978396e-01 +
    z * (1.818357216161805012e-01 + z * (1.531383769920937332e-01 + z * 1.479819860511658591e-01))))));
  if (k === 0) return f - (square - s * (square + r)) + c;
  return k * __NTSC_MATH_LN2_TOP - (square - (s * (square + r) + (k * __NTSC_MATH_LN2_REST + c)) - f);
}

export function __ntsc_math_sinh(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_reach(x);
  if (x !== x || size === Infinity || size < __NTSC_MATH_TINY) return x;
  const half = x < 0 ? -0.5 : 0.5;
  if (size < 22) {
    const t = __ntsc_math_expm1(size);
    return size < 1 ? half * (2 * t - (t * t) / (t + 1)) : half * (t + t / (t + 1));
  }
  if (size < 709.7822265625) return half * __ntsc_math_exp(size);
  const root = __ntsc_math_exp(0.5 * size);
  return half * root * root;
}

export function __ntsc_math_cosh(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_reach(x);
  if (x !== x || size === Infinity) return size;
  if (size < 0.34657359027997264) {
    const t = __ntsc_math_expm1(size);
    return 1 + (t * t) / (2 + 2 * t);
  }
  if (size < 22) {
    const t = __ntsc_math_exp(size);
    return 0.5 * t + 0.5 / t;
  }
  if (size < 709.7822265625) return 0.5 * __ntsc_math_exp(size);
  const root = __ntsc_math_exp(0.5 * size);
  return 0.5 * root * root;
}

export function __ntsc_math_tanh(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_reach(x);
  if (x !== x || size < __NTSC_MATH_TINY) return x;
  let out = 1;
  if (size < 1) {
    const t = __ntsc_math_expm1(-2 * size);
    out = -t / (t + 2);
  } else if (size < 22) out = 1 - 2 / (__ntsc_math_expm1(2 * size) + 2);
  return x < 0 ? -out : out;
}

export function __ntsc_math_asinh(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_reach(x);
  if (x !== x || size === Infinity || size < __NTSC_MATH_TINY) return x;
  let out = 0;
  if (size > 268435456) out = __ntsc_math_log(size) + __NTSC_MATH_LN2;
  else if (size > 2) out = __ntsc_math_log(2 * size + 1 / (__ntsc_math_sqrt(size * size + 1) + size));
  else out = __ntsc_math_log1p(size + (size * size) / (1 + __ntsc_math_sqrt(1 + size * size)));
  return x < 0 ? -out : out;
}

export function __ntsc_math_acosh(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x < 1) return NaN;
  if (x === Infinity) return x;
  if (x >= 268435456) return __ntsc_math_log(x) + __NTSC_MATH_LN2;
  if (x > 2) return __ntsc_math_log(2 * x - 1 / (x + __ntsc_math_sqrt(x * x - 1)));
  const t = x - 1;
  return __ntsc_math_log1p(t + __ntsc_math_sqrt(2 * t + t * t));
}

export function __ntsc_math_atanh(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_reach(x);
  if (x !== x || size > 1) return NaN;
  if (size < __NTSC_MATH_TINY) return x;
  const twice = size + size;
  const out = 0.5 * __ntsc_math_log1p(size < 0.5 ? twice + (twice * size) / (1 - size) : twice / (1 - size));
  return x < 0 ? -out : out;
}

/** The nearest number of 32 bits; halfway, the even one. */
export function __ntsc_math_fround(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x === 0) return x;
  const size = __ntsc_math_reach(x);
  // Adding this leaves no room for the digits that 32 bits do not have, and the hardware rounds them.
  let room = 6.310887241768095e-30;
  let out = Infinity;
  if (size < 3.4028235677973366e38) {
    if (size >= 1.1754943508222875e-38) {
      __ntsc_math_frexp(size);
      room = __ntsc_math_pow2(__ntsc_math_frexp_exponent + 29);
    }
    out = size + room - room;
  }
  return x < 0 ? -out : out;
}
