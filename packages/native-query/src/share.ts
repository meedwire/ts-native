import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";
import { ResultView } from "./result.ts";

const MAX_DEPTH = 500;

/** A plain object or list: what may be compared part by part. The rest (dates, maps, instances of a class) is equal only to itself. */
function isOpaque(value: object): boolean {
  // `__class` is how a compiled program marks an instance of a class.
  return value instanceof Date || value instanceof Map || value instanceof Set || value instanceof Error || "__class" in value;
}

/**
 * Whether `next` says the same as `previous`. If not, each part of `next` that is equal to the same part of `previous` is replaced by it, so that what did
 * not change keeps its identity. It is `next` that is written: a copy would lose its compiled layout, and be read about five times slower.
 */
function adopt(previous: unknown, next: unknown, depth: number): boolean {
  if (previous === next) return true;
  if (typeof previous !== "object" || typeof next !== "object" || previous === null || next === null || depth > MAX_DEPTH) return false;
  if (previous instanceof ResultView && next instanceof ResultView) return ResultView.same(previous, next);
  let same = 0;
  /** The parts to replace; nothing is written while `next` may still be thrown away whole. */
  let equal: number[] | undefined = undefined;
  if (Array.isArray(previous)) {
    if (!Array.isArray(next)) return false;
    const shared = Math.min(previous.length, next.length);
    for (let index = 0; index < shared; index++) {
      const before: unknown = previous[index], after: unknown = next[index];
      if (!adopt(before, after, depth + 1)) continue;
      same += 1;
      if (before !== after) (equal ??= []).push(index);
    }
    if (same === next.length && previous.length === next.length) return true;
    if (equal !== undefined) for (const index of equal) next[index] = previous[index];
    return false;
  }
  if (Array.isArray(next) || isOpaque(previous) || isOpaque(next)) return false;
  const names = Object.keys(next), values: unknown[] = Object.values(next);
  const namesBefore = Object.keys(previous), valuesBefore: unknown[] = Object.values(previous);
  for (let index = 0; index < names.length; index++) {
    const name = names[index]!, at = namesBefore[index] === name ? index : namesBefore.indexOf(name);
    if (at < 0) continue;
    const before = valuesBefore[at], after = values[index];
    if (!adopt(before, after, depth + 1)) continue;
    same += 1;
    if (before !== after) (equal ??= []).push(at, index);
  }
  if (same === names.length && names.length === namesBefore.length) return true;
  if (equal !== undefined) {
    for (let index = 0; index < equal.length; index += 2) Object.assign(next, Object.fromEntries([[names[equal[index + 1]!]!, valuesBefore[equal[index]!]]]));
  }
  return false;
}

/** `previous` when `next` says the same, or `next` with the parts that did not change taken from `previous`. */
export function replaceEqualDeep<T>(previous: T, next: T): T {
  return adopt(previous, next, 0) ? previous : next;
}
