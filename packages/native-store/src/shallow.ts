import { Map } from "native:map";
import { Set } from "native:set";
import { same } from "./same.ts";

function isList(value: unknown): value is readonly unknown[] { return Array.isArray(value); }

function sameLists(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
  return true;
}
function sameMaps<K, V>(a: Map<K, V>, b: Map<K, V>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (!b.has(key) || !same(value, b.get(key))) return false;
  return true;
}
function sameSets<V>(a: Set<V>, b: Set<V>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}
function sameFields(a: object, b: object): boolean {
  const keys = Object.keys(a), others = Object.keys(b), values: unknown[] = Object.values(a), theirs: unknown[] = Object.values(b);
  if (keys.length !== others.length) return false;
  let places: Map<string, number> | undefined;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === undefined) return false;
    let place: number | undefined = i;
    // Two objects written by the same code have the keys in the same order; only the others are looked for.
    if (others[i] !== key) {
      places ??= new Map<string, number>(others.map((name, at): [string, number] => [name, at]));
      place = places.get(key);
    }
    if (place === undefined || !same(values[i], theirs[place])) return false;
  }
  return true;
}

/** Whether both have the same things inside, each one compared with `Object.is`. */
export function shallow<T>(valueA: T, valueB: T): boolean {
  if (same(valueA, valueB)) return true;
  if (typeof valueA !== "object" || valueA === null || typeof valueB !== "object" || valueB === null) return false;
  if (isList(valueA)) return isList(valueB) && sameLists(valueA, valueB);
  if (valueA instanceof Map) return valueB instanceof Map && sameMaps(valueA, valueB);
  if (valueA instanceof Set) return valueB instanceof Set && sameSets(valueA, valueB);
  if (isList(valueB) || valueB instanceof Map || valueB instanceof Set) return false;
  return sameFields(valueA, valueB);
}
