// `{ ...x }` in an object literal copies x's own enumerable properties, in
// source order with the later ones winning; null/undefined spread nothing, an
// array spreads its indices. Values are evaluated left to right.
// Compared with Node. (Key lists are printed sorted: a typed layout keeps its
// type's key order, KNOWN_ISSUES §89.)
import { console } from "native:console";

interface Options { host?: string; port?: number; secure?: boolean }

function withDefaults(options: Options): Options {
  return { host: "localhost", port: 80, ...options };
}

function sortedKeys(value: object): string {
  return Object.keys(value).sort().join(",");
}

function sortedEntries(value: object): string {
  return Object.entries(value).map((entry: [string, unknown]): string => entry[0] + "=" + String(entry[1])).sort().join("&");
}

const a = withDefaults({ port: 8080 });
console.log(String(a.host) + " " + String(a.port) + " " + String(a.secure) + " " + sortedKeys(a));
const b = withDefaults({ host: "example", secure: true });
console.log(String(b.host) + " " + String(b.port) + " " + String(b.secure) + " " + sortedKeys(b));

const order: string[] = [];
function mark(label: string, value: number): number {
  order.push(label);
  return value;
}
const source: Record<string, number> = { y: 20, z: 30 };
const merged: Record<string, number> = { x: mark("x", 1), ...source, y: mark("y", 2) };
console.log(order.join(",") + " " + sortedKeys(merged) + " " + sortedEntries(merged));

function maybe(present: boolean): Record<string, number> | null | undefined {
  return present ? { m: 1 } : present === false ? null : undefined;
}
const empty: Record<string, number> = { ...maybe(false), ...maybe(true), k: 1 };
console.log(sortedKeys(empty));

const list: number[] = [7, 8];
const fromArray = { ...list };
console.log(sortedEntries(fromArray));

const nested = { outer: { inner: 1 } };
const copy = { ...nested };
console.log(String(copy.outer === nested.outer) + " " + String(copy.outer.inner));
