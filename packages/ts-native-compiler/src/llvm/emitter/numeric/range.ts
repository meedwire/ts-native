/**
 * What is known about a number: an interval of doubles plus "always integral", "may be NaN" and "may be -0".
 * The bounds are doubles computed with the same rounding the program uses, and IEEE operations are monotonic,
 * so an interval operation on the bounds contains every result the program can produce.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Pure: knows neither the tree nor code generation.
 */
import type { ArithmeticOp, BitOp, CompareOp, MathOp } from "./tree.ts";

export interface Range {
  readonly lo: number;
  readonly hi: number;
  readonly integral: boolean;
  readonly nan: boolean;
  readonly negativeZero: boolean;
}

export const EXACT = 2 ** 53;
/** What a parameter or module integer may be when the boundary checks it: wide enough for an address, with room for offsets. */
export const WORD_BITS = 47;
export const INT32: Range = integers(-(2 ** 31), 2 ** 31 - 1);
export const UINT32: Range = integers(0, 2 ** 32 - 1);
export const WORD: Range = integers(-(2 ** WORD_BITS), 2 ** WORD_BITS);
export const LENGTH: Range = integers(0, 2 ** 47);
export const TOP: Range = { lo: -Infinity, hi: Infinity, integral: false, nan: true, negativeZero: true };
/** Highest address a completed access can have used. */
const ADDRESS_END = 2 ** 52;

export function integers(lo: number, hi: number): Range { return { lo, hi, integral: true, nan: false, negativeZero: false }; }
export function exactly(value: number): Range {
  if (Number.isNaN(value)) return { lo: 0, hi: 0, integral: false, nan: true, negativeZero: false };
  const zero = Object.is(value, -0) ? 0 : value;
  return { lo: zero, hi: zero, integral: Number.isInteger(value), nan: false, negativeZero: Object.is(value, -0) };
}
export function join(a: Range | null, b: Range): Range {
  if (a === null || a === b) return b;
  if (a.lo <= b.lo && a.hi >= b.hi && (!a.integral || b.integral) && (a.nan || !b.nan) && (a.negativeZero || !b.negativeZero)) return a;
  return {
    lo: Math.min(a.lo, b.lo), hi: Math.max(a.hi, b.hi), integral: a.integral && b.integral,
    nan: a.nan || b.nan, negativeZero: a.negativeZero || b.negativeZero,
  };
}
export function equal(a: Range, b: Range): boolean {
  return a.lo === b.lo && a.hi === b.hi && a.integral === b.integral && a.nan === b.nan && a.negativeZero === b.negativeZero;
}
export function isZero(r: Range): boolean { return r.lo <= 0 && r.hi >= 0; }
/**
 * Representable as a 64-bit integer with the arithmetic of doubles; `signedZero`: a -0 would be noticed. 2^53 itself is
 * out: a bound of 2^53 + 1 was rounded to it.
 */
export function isExactInteger(r: Range, signedZero: boolean): boolean {
  return r.integral && !r.nan && r.lo > -EXACT && r.hi < EXACT && !(signedZero && r.negativeZero);
}
export function isInt32(r: Range): boolean { return r.integral && !r.nan && r.lo >= INT32.lo && r.hi <= INT32.hi; }

/** Narrows by an interval; null when nothing is left. */
export function within(r: Range, lo: number, hi: number): Range | null {
  const low = Math.max(r.lo, r.integral ? Math.ceil(lo) : lo), high = Math.min(r.hi, r.integral ? Math.floor(hi) : hi);
  if (!(low <= high)) return r.nan ? { ...exactly(NaN) } : null;
  return low === r.lo && high === r.hi ? r : { ...r, lo: low === 0 ? 0 : low, hi: high === 0 ? 0 : high, negativeZero: r.negativeZero && low <= 0 && high >= 0 };
}
/**
 * An address after an access through it at `offset` completed: a mapped user address is below 2^52. Said only of exact
 * integers, because the processor ignores the top byte of an address and a larger number could still be a mapped one.
 */
export function accessed(r: Range, offset: number): Range {
  return isExactInteger(r, false) ? within(r, -offset, ADDRESS_END - offset) ?? r : r;
}

const LOW_STEPS = [0, -1, -128, -32768, -(2 ** 31), -(2 ** WORD_BITS), -(2 ** 52), -EXACT, -(2 ** 63), -(2 ** 80), -(2 ** 128), -Infinity];
const HIGH_STEPS = [0, 1, 255, 65535, 2 ** 31 - 1, 2 ** 32 - 1, 2 ** WORD_BITS, 2 ** 52, EXACT, 2 ** 63, 2 ** 80, 2 ** 128, Infinity];
/** `next` contains `before`; bounds that still move jump to the next landmark, so an ascending chain ends. */
export function widen(before: Range, next: Range): Range {
  return {
    ...next,
    lo: next.lo < before.lo ? LOW_STEPS.find((step) => step <= next.lo)! : next.lo,
    hi: next.hi > before.hi ? HIGH_STEPS.find((step) => step >= next.hi)! : next.hi,
  };
}

function infinite(r: Range): boolean { return r.lo === -Infinity || r.hi === Infinity; }
function hull(values: readonly number[], integral: boolean, nan: boolean, negativeZero: boolean): Range {
  let lo = Infinity, hi = -Infinity;
  for (const value of values) {
    const v = Number.isNaN(value) || Object.is(value, -0) ? 0 : value;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return { lo, hi, integral, nan, negativeZero };
}

export function arithmetic(op: ArithmeticOp, a: Range, b: Range): Range {
  const nan = a.nan || b.nan;
  switch (op) {
    case "add": {
      const lo = a.lo + b.lo, hi = a.hi + b.hi;
      return {
        lo: Number.isNaN(lo) ? -Infinity : lo, hi: Number.isNaN(hi) ? Infinity : hi, integral: a.integral && b.integral,
        nan: nan || (a.hi === Infinity && b.lo === -Infinity) || (a.lo === -Infinity && b.hi === Infinity),
        negativeZero: a.negativeZero && b.negativeZero,
      };
    }
    case "sub": {
      const lo = a.lo - b.hi, hi = a.hi - b.lo;
      return {
        lo: Number.isNaN(lo) ? -Infinity : lo, hi: Number.isNaN(hi) ? Infinity : hi, integral: a.integral && b.integral,
        nan: nan || (a.hi === Infinity && b.hi === Infinity) || (a.lo === -Infinity && b.lo === -Infinity),
        negativeZero: a.negativeZero && isZero(b),
      };
    }
    case "mul": {
      const integral = a.integral && b.integral;
      return hull([a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi], integral,
        nan || (isZero(a) && infinite(b)) || (isZero(b) && infinite(a)),
        a.negativeZero || b.negativeZero || (isZero(a) && b.lo < 0) || (isZero(b) && a.lo < 0) || (!integral && (a.lo < 0 || b.lo < 0)));
    }
    case "div": {
      const zero = a.negativeZero || b.negativeZero || a.lo < 0 || b.lo < 0;
      if (isZero(b)) return { lo: a.lo >= 0 && b.lo >= 0 && !b.negativeZero ? 0 : -Infinity, hi: Infinity, integral: false, nan: nan || isZero(a) || (infinite(a) && infinite(b)), negativeZero: zero };
      return hull([a.lo / b.lo, a.lo / b.hi, a.hi / b.lo, a.hi / b.hi], false, nan || (infinite(a) && infinite(b)), zero);
    }
    case "mod": {
      const integral = a.integral && b.integral, limit = Math.max(Math.abs(b.lo), Math.abs(b.hi)) - (integral ? 1 : 0);
      return {
        lo: a.lo < 0 ? Math.max(a.lo, Math.min(-limit, 0)) : 0, hi: a.hi > 0 ? Math.min(a.hi, Math.max(limit, 0)) : 0, integral,
        nan: nan || isZero(b) || infinite(a), negativeZero: a.negativeZero || a.lo < 0,
      };
    }
  }
}

function toInt32(r: Range): Range { return isInt32(r) ? { ...r, negativeZero: false } : INT32; }
/** Smallest 2^k - 1 that covers it. */
function mask(value: number): number { return value < 1 ? 0 : 2 ** (32 - Math.clz32(value)) - 1; }

export function bits(op: BitOp, left: Range, right: Range): Range {
  const a = toInt32(left), b = toInt32(right), amount = b.lo === b.hi ? b.lo & 31 : -1;
  switch (op) {
    case "and":
      if (a.lo >= 0 && b.lo >= 0) return integers(0, Math.min(a.hi, b.hi));
      if (a.lo >= 0) return integers(0, a.hi);
      return b.lo >= 0 ? integers(0, b.hi) : INT32;
    case "or": case "xor":
      if (a.lo === 0 && a.hi === 0) return b;
      if (b.lo === 0 && b.hi === 0) return a;
      return a.lo >= 0 && b.lo >= 0 ? integers(0, Math.max(mask(a.hi), mask(b.hi))) : INT32;
    case "shl": {
      if (amount < 0) return INT32;
      const lo = a.lo * 2 ** amount, hi = a.hi * 2 ** amount;
      return lo >= INT32.lo && hi <= INT32.hi ? integers(lo, hi) : INT32;
    }
    case "shr": return amount >= 0 ? integers(a.lo >> amount, a.hi >> amount) : a.lo >= 0 ? integers(0, a.hi) : INT32;
    case "ushr":
      if (a.lo >= 0) return amount >= 0 ? integers(a.lo >>> amount, a.hi >>> amount) : integers(0, a.hi);
      return amount > 0 ? integers(0, 2 ** (32 - amount) - 1) : UINT32;
  }
}

export function negate(r: Range): Range {
  return { lo: r.hi === 0 ? 0 : -r.hi, hi: r.lo === 0 ? 0 : -r.lo, integral: r.integral, nan: r.nan, negativeZero: isZero(r) };
}

export function mathOf(op: MathOp, args: readonly Range[]): Range {
  const a = args[0]!, b = args[1] ?? a, nan = a.nan || b.nan;
  switch (op) {
    case "floor": case "ceil": case "trunc":
      return { lo: Math[op](a.lo) + 0, hi: Math[op](a.hi) + 0, integral: true, nan, negativeZero: a.negativeZero || (!a.integral && a.lo < 0) };
    case "abs": return { lo: isZero(a) ? 0 : Math.min(Math.abs(a.lo), Math.abs(a.hi)), hi: Math.max(Math.abs(a.lo), Math.abs(a.hi)), integral: a.integral, nan, negativeZero: false };
    case "sqrt": return { lo: Math.sqrt(Math.max(a.lo, 0)), hi: Math.sqrt(Math.max(a.hi, 0)), integral: false, nan: nan || a.lo < 0, negativeZero: a.negativeZero };
    case "min": return { lo: Math.min(a.lo, b.lo), hi: Math.min(a.hi, b.hi), integral: a.integral && b.integral, nan, negativeZero: a.negativeZero || b.negativeZero };
    case "max": return { lo: Math.max(a.lo, b.lo), hi: Math.max(a.hi, b.hi), integral: a.integral && b.integral, nan, negativeZero: a.negativeZero || b.negativeZero };
  }
}

const OPPOSITE = { lt: "ge", le: "gt", gt: "le", ge: "lt", eq: "ne", ne: "eq" } as const satisfies Record<CompareOp, CompareOp>;
/** Both sides after `a op b` turned out to be `holds`; null when that cannot happen. */
export function compared(op: CompareOp, holds: boolean, a: Range, b: Range): readonly [Range, Range] | null {
  if (!holds) {
    // With a NaN every ordered comparison is false, so its opposite says nothing about the operands.
    if ((a.nan || b.nan) && op !== "ne" && op !== "eq") return [a, b];
    return compared(OPPOSITE[op], true, a, b);
  }
  if (op === "ne") {
    if (a.nan || b.nan) return [a, b];
    if (a.lo === a.hi && b.lo === b.hi && a.lo === b.lo) return null;
    return [without(a, b), without(b, a)];
  }
  const x: Range = { ...a, nan: false }, y: Range = { ...b, nan: false }, step = a.integral && b.integral ? 1 : 0;
  // Beyond 2^53 the previous double is more than one away: only trim by one inside the exact integers.
  const below = (v: number): number => (Math.abs(v) <= EXACT ? v - step : v), above = (v: number): number => (Math.abs(v) <= EXACT ? v + step : v);
  let left: Range | null, right: Range | null;
  switch (op) {
    case "lt": left = within(x, -Infinity, below(b.hi)); right = within(y, above(a.lo), Infinity); break;
    case "le": left = within(x, -Infinity, b.hi); right = within(y, a.lo, Infinity); break;
    case "gt": left = within(x, above(b.lo), Infinity); right = within(y, -Infinity, below(a.hi)); break;
    case "ge": left = within(x, b.lo, Infinity); right = within(y, -Infinity, a.hi); break;
    case "eq": left = within(x, b.lo, b.hi); right = within(y, a.lo, a.hi); break;
  }
  return left && right ? [left, right] : null;
}
function without(a: Range, b: Range): Range {
  if (!a.integral || b.lo !== b.hi || a.lo === a.hi) return a;
  if (a.lo === b.lo && Math.abs(a.lo) < EXACT) return within(a, a.lo + 1, a.hi) ?? a;
  return a.hi === b.lo && Math.abs(a.hi) < EXACT ? within(a, a.lo, a.hi - 1) ?? a : a;
}
