/**
 * `Math.sin/cos/tan/asin/acos/atan/atan2/cbrt/hypot/imul/clz32`: fdlibm's algorithms, in double arithmetic only (no
 * libm), so every system gives the same digits. Woven only when a source calls one of them.
 *
 * What may differ from V8 in the last digit: tan past 45 degrees, asin/acos over 0.5 and cbrt. The argument of
 * sin/cos/tan is reduced with 151 bits of pi/2 up to 2^20 quarter turns; beyond that a plain remainder comes first and
 * digits are lost.
 */
import { __ntsc_math_exp, __ntsc_math_log, __ntsc_math_sqrt, __ntsc_to_number } from "./index.ts";

const __NTSC_MATH_PIO2_HI = 1.5707963267948966;
const __NTSC_MATH_PIO2_LO = 6.123233995736766e-17;
const __NTSC_MATH_PIO4 = 0.7853981633974483;
const __NTSC_MATH_PI = 3.141592653589793;
const __NTSC_MATH_PI_LO = 1.2246467991473532e-16;

// The rest of __ntsc_math_quarter: its low part, and the quarter turns taken.
let __ntsc_math_rest_low = 0;
let __ntsc_math_turns = 0;

function __ntsc_math_size(x: number): number {
  return x < 0 ? -x : x;
}
function __ntsc_math_negative(x: number): boolean {
  return x < 0 || (x === 0 && 1 / x < 0);
}

/** x less the nearest multiple of pi/2. */
function __ntsc_math_quarter(x: number): number {
  let size = __ntsc_math_size(x);
  if (size <= __NTSC_MATH_PIO4) {
    __ntsc_math_turns = 0;
    __ntsc_math_rest_low = 0;
    return x;
  }
  if (size > 1647099) size = size % 6.283185307179586;
  const n = Math.floor(size * 0.6366197723675814 + 0.5);
  let r = size - n * 1.5707963267341256;
  let w = n * 6.077100506506192e-11;
  let y = r - w;
  if (__ntsc_math_size(y) < size * 0.0000152587890625) {
    let t = r;
    w = n * 6.077100506303966e-11;
    r = t - w;
    w = n * 2.0222662487959506e-21 - (t - r - w);
    y = r - w;
    if (__ntsc_math_size(y) < size * 1.7763568394002505e-15) {
      t = r;
      w = n * 2.0222662487111665e-21;
      r = t - w;
      w = n * 8.4784276603689e-32 - (t - r - w);
      y = r - w;
    }
  }
  const low = r - y - w;
  if (x < 0) {
    __ntsc_math_turns = (4 - (n % 4)) % 4;
    __ntsc_math_rest_low = -low;
    return -y;
  }
  __ntsc_math_turns = n % 4;
  __ntsc_math_rest_low = low;
  return y;
}

function __ntsc_math_sin_near(x: number, y: number): number {
  const z = x * x;
  const v = z * x;
  const r = 0.00833333333332249 + z * (-0.0001984126982985795 + z * (0.0000027557313707070068 + z * (-2.5050760253406863e-8 + z * 1.58969099521155e-10)));
  if (y === 0) return x + v * (-0.16666666666666632 + z * r);
  return x - (z * (0.5 * y - v * r) - y - v * -0.16666666666666632);
}
function __ntsc_math_cos_near(x: number, y: number): number {
  const z = x * x;
  const w = z * z;
  const r = z * (0.0416666666666666 + z * (-0.001388888888887411 + z * 0.00002480158728947673)) +
    w * w * (-2.7557314351390663e-7 + z * (2.087572321298175e-9 + z * -1.1359647557788195e-11));
  const half = 0.5 * z;
  const rest = 1 - half;
  return rest + (1 - rest - half + (z * r - x * y));
}

export function __ntsc_math_sin(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x === 0) return x;
  if (x !== x || x === Infinity || x === -Infinity) return NaN;
  const y = __ntsc_math_quarter(x);
  const low = __ntsc_math_rest_low;
  const turns = __ntsc_math_turns;
  const part = turns === 0 || turns === 2 ? __ntsc_math_sin_near(y, low) : __ntsc_math_cos_near(y, low);
  return turns < 2 ? part : -part;
}

export function __ntsc_math_cos(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x === Infinity || x === -Infinity) return NaN;
  const y = __ntsc_math_quarter(x);
  const low = __ntsc_math_rest_low;
  const turns = __ntsc_math_turns;
  const part = turns === 0 || turns === 2 ? __ntsc_math_cos_near(y, low) : __ntsc_math_sin_near(y, low);
  return turns === 1 || turns === 2 ? -part : part;
}

export function __ntsc_math_tan(value: unknown): number {
  const start = __ntsc_to_number(value);
  if (start === 0) return start;
  if (start !== start || start === Infinity || start === -Infinity) return NaN;
  let x = __ntsc_math_quarter(start);
  let y = __ntsc_math_rest_low;
  const odd = __ntsc_math_turns % 2 === 1;
  const big = __ntsc_math_size(x) >= 0.67434;
  const below = x < 0;
  if (big) {
    if (below) {
      x = -x;
      y = -y;
    }
    x = __NTSC_MATH_PIO4 - x + (3.061616997868383e-17 - y);
    y = 0;
  }
  const z = x * x;
  const w = z * z;
  const r = 0.13333333333320124 + w * (0.021869488294859542 + w * (0.0035920791075913124 + w * (0.0005880412408202641 + w * (0.00007817944429395571 + w * -0.000018558637485527546))));
  const v = z * (0.05396825397622605 + w * (0.0088632398235993 + w * (0.0014562094543252903 + w * (0.0002464631348184699 + w * (0.00007140724913826082 + w * 0.00002590751918632582)))));
  const s = z * x;
  const rest = y + z * (s * (r + v) + y) + 0.3333333333333341 * s;
  const near = x + rest;
  if (big) {
    const one = odd ? -1 : 1;
    const out = one - 2 * (x - ((near * near) / (near + one) - rest));
    return below ? -out : out;
  }
  return odd ? -1 / near : near;
}

export function __ntsc_math_atan(value: unknown): number {
  const start = __ntsc_to_number(value);
  if (start !== start || start === 0) return start;
  const size = __ntsc_math_size(start);
  if (size >= 73786976294838210000) return start < 0 ? -__NTSC_MATH_PIO2_HI : __NTSC_MATH_PIO2_HI;
  if (size < 7.450580596923828e-9) return start;
  let x = start;
  let high = 0;
  let low = 0;
  if (size >= 0.4375) {
    if (size < 0.6875) {
      x = (2 * size - 1) / (2 + size);
      high = 0.4636476090008061;
      low = 2.2698777452961687e-17;
    } else if (size < 1.1875) {
      x = (size - 1) / (size + 1);
      high = __NTSC_MATH_PIO4;
      low = 3.061616997868383e-17;
    } else if (size < 2.4375) {
      x = (size - 1.5) / (1 + 1.5 * size);
      high = 0.982793723247329;
      low = 1.3903311031230998e-17;
    } else {
      x = -1 / size;
      high = __NTSC_MATH_PIO2_HI;
      low = __NTSC_MATH_PIO2_LO;
    }
  }
  const z = x * x;
  const w = z * z;
  const even = z * (0.3333333333333293 + w * (0.14285714272503466 + w * (0.09090887133436507 + w * (0.06661073137387531 + w * (0.049768779946159324 + w * 0.016285820115365782)))));
  const odd = w * (-0.19999999999876483 + w * (-0.11111110405462356 + w * (-0.0769187620504483 + w * (-0.058335701337905735 + w * -0.036531572744216916))));
  if (high === 0) return x - x * (even + odd);
  const out = high - (x * (even + odd) - low - x);
  return start < 0 ? -out : out;
}

export function __ntsc_math_atan2(top: unknown, side: unknown): number {
  const y = __ntsc_to_number(top);
  const x = __ntsc_to_number(side);
  if (x !== x || y !== y) return NaN;
  const back = __ntsc_math_negative(x);
  const down = __ntsc_math_negative(y);
  let out = 0;
  if (y === 0) out = back ? __NTSC_MATH_PI : 0;
  else if (x === 0) out = __NTSC_MATH_PIO2_HI;
  else if (x === Infinity || x === -Infinity) {
    if (y === Infinity || y === -Infinity) out = back ? 3 * __NTSC_MATH_PIO4 : __NTSC_MATH_PIO4;
    else out = back ? __NTSC_MATH_PI : 0;
  } else if (y === Infinity || y === -Infinity) out = __NTSC_MATH_PIO2_HI;
  else {
    const near = __ntsc_math_atan(__ntsc_math_size(y / x));
    out = back ? __NTSC_MATH_PI - (near - __NTSC_MATH_PI_LO) : near;
  }
  return down ? -out : out;
}

/** The common quotient of asin and acos, for t in [0, 0.25]. */
function __ntsc_math_arc(t: number): number {
  const p = t * (0.16666666666666666 + t * (-0.3255658186224009 + t * (0.20121253213486293 + t * (-0.04005553450067941 + t * (0.0007915349942898145 + t * 0.00003479331075960212)))));
  return p / (1 + t * (-2.403394911734414 + t * (2.0209457602335057 + t * (-0.6882839716054533 + t * 0.07703815055590194))));
}
/** The high half of the digits of s. */
function __ntsc_math_high(s: number): number {
  const wide = s * 134217729;
  return wide - (wide - s);
}

export function __ntsc_math_asin(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_size(x);
  if (x !== x || size > 1) return NaN;
  if (size < 7.450580596923828e-9) return x;
  if (size < 0.5) return x + x * __ntsc_math_arc(x * x);
  const t = (1 - size) * 0.5;
  const ratio = __ntsc_math_arc(t);
  const s = __ntsc_math_sqrt(t);
  let out = 0;
  if (size >= 0.975) out = __NTSC_MATH_PIO2_HI - (2 * (s + s * ratio) - __NTSC_MATH_PIO2_LO);
  else {
    const high = __ntsc_math_high(s);
    const rest = (t - high * high) / (s + high);
    out = __NTSC_MATH_PIO4 - (2 * s * ratio - (__NTSC_MATH_PIO2_LO - 2 * rest) - (__NTSC_MATH_PIO4 - 2 * high));
  }
  return x < 0 ? -out : out;
}

export function __ntsc_math_acos(value: unknown): number {
  const x = __ntsc_to_number(value);
  const size = __ntsc_math_size(x);
  if (x !== x || size > 1) return NaN;
  if (x === 1) return 0;
  if (x === -1) return __NTSC_MATH_PI;
  if (size < 0.5) return __NTSC_MATH_PIO2_HI - (x - (__NTSC_MATH_PIO2_LO - x * __ntsc_math_arc(x * x)));
  const t = (1 - size) * 0.5;
  const s = __ntsc_math_sqrt(t);
  const more = __ntsc_math_arc(t) * s;
  if (x < 0) return __NTSC_MATH_PI - 2 * (s + (more - __NTSC_MATH_PIO2_LO));
  const high = __ntsc_math_high(s);
  return 2 * (high + (more + (t - high * high) / (s + high)));
}

export function __ntsc_math_cbrt(value: unknown): number {
  const x = __ntsc_to_number(value);
  if (x !== x || x === 0 || x === Infinity || x === -Infinity) return x;
  const size = __ntsc_math_size(x);
  let t = __ntsc_math_exp(__ntsc_math_log(size) / 3);
  // Newton with the quotient first: no power of t leaves the range of a double.
  t = t - (t - size / t / t) / 3;
  t = t - (t - size / t / t) / 3;
  const whole = Math.floor(t + 0.5);
  if (whole * whole * whole === size) t = whole;
  return x < 0 ? -t : t;
}

export function __ntsc_math_hypot(...values: unknown[]): number {
  let most = 0;
  let bad = false;
  const sizes: number[] = [];
  for (const value of values) {
    const size = __ntsc_math_size(__ntsc_to_number(value));
    if (size !== size) bad = true;
    else if (size > most) most = size;
    sizes.push(size);
  }
  if (most === Infinity) return Infinity;
  if (bad) return NaN;
  if (most === 0) return 0;
  let sum = 0;
  let lost = 0;
  for (const size of sizes) {
    const part = size / most;
    const next = part * part - lost;
    const total = sum + next;
    lost = total - sum - next;
    sum = total;
  }
  return __ntsc_math_sqrt(sum) * most;
}

export function __ntsc_math_imul(left: unknown, right: unknown): number {
  const a = __ntsc_to_number(left) | 0;
  const b = __ntsc_to_number(right) | 0;
  const low = b & 65535;
  const high = (b >>> 16) & 65535;
  // Each half in 32 bits: no product passes 2^53.
  return ((((a * high) | 0) << 16) + ((a * low) | 0)) | 0;
}

export function __ntsc_math_clz32(value: unknown): number {
  let rest = __ntsc_to_number(value) >>> 0;
  if (rest === 0) return 32;
  let out = 0;
  while (rest < 2147483648) {
    rest = rest * 2;
    out += 1;
  }
  return out;
}
