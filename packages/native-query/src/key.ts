import { Date } from "native:date";
import { JSON } from "native:json";
import { Map } from "native:map";
import "native:string";

export type QueryKey = readonly unknown[];
export type MutationKey = readonly unknown[];

declare const dataOfKey: unique symbol;
/** A key that says, in its type only, what the query under it holds. `queryOptions()` makes it. */
export interface DataTag<TData> {
  readonly [dataOfKey]: TData;
}
/** What the query of a key holds: the type of a tagged key, `unknown` for any other. */
export type DataOfKey<K> = K extends DataTag<infer TData> ? TData : unknown;

/** The text of a value in a key, as `JSON.stringify` gives it with the keys of every object in order; `undefined` for what JSON leaves out. */
function textOf(value: unknown): string | undefined {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? `${value}` : "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === null) return "null";
  if (Array.isArray(value)) {
    let out = "[";
    for (let index = 0; index < value.length; index++) out += (index === 0 ? "" : ",") + (textOf(value[index]) ?? "null");
    return out + "]";
  }
  if (typeof value !== "object") return undefined;
  if (value instanceof Date || "toJSON" in value) return JSON.stringify(value);
  const names = Object.keys(value), values: unknown[] = Object.values(value);
  let out = "", last = "";
  // The next name of the order, each time: a key has a few, and this makes no list of pairs to sort.
  for (let done = 0; done < names.length; done++) {
    let at = -1;
    for (let index = 0; index < names.length; index++) {
      const name = names[index]!;
      if ((done === 0 || name > last) && (at < 0 || name < names[at]!)) at = index;
    }
    last = names[at]!;
    const text = textOf(values[at]);
    if (text !== undefined) out += `${out === "" ? "" : ","}${JSON.stringify(last)}:${text}`;
  }
  return `{${out}}`;
}

/** One text per key: the order of the keys of an object does not matter, the order of a list does. */
export function hashKey(key: QueryKey): string {
  return textOfRead(key, readKey(key));
}
/** The text of the key that was read now. With its names already in order, as most have them, it is the JSON as it is. */
function textOfRead(key: QueryKey, isPlain: boolean): string {
  return isPlain && isInOrder ? JSON.stringify(key) : textOf(key) ?? "";
}

/** Whether `part` is a beginning of `key`: the first items of a list, some of the keys of an object. */
export function partialMatchKey(key: unknown, part: unknown): boolean {
  if (key === part) return true;
  if (typeof key !== "object" || typeof part !== "object" || key === null || part === null) return false;
  if (Array.isArray(part)) {
    if (!Array.isArray(key)) return false;
    for (let index = 0; index < part.length; index++) if (!partialMatchKey(index < key.length ? key[index] : undefined, part[index])) return false;
    return true;
  }
  if (Array.isArray(key)) return false;
  const names = Object.keys(key), values: unknown[] = Object.values(key), wantedNames = Object.keys(part), wanted: unknown[] = Object.values(part);
  for (let index = 0; index < wanted.length; index++) {
    const at = names.indexOf(wantedNames[index]!);
    if (!partialMatchKey(at < 0 ? undefined : values[at], wanted[index])) return false;
  }
  return true;
}

/** Stand for the beginning of a list, of an object, and for the end of both, among the parts of a key. */
const LIST = {}, FIELDS = {}, END = {};
/** The key read last. One for everybody, so that finding a query makes nothing: `parts` up to `size`, and a number for the whole. */
const parts: unknown[] = [];
let size = 0, print = 0, isInOrder = true;

/**
 * Reads a key as a flat list of what it is made of, without making its text. Two keys with the same parts have the same text; the opposite is not so (the
 * keys of an object in another order), and then the text decides. `false` for a key with something that writes its own text, as a date.
 */
function readKey(key: QueryKey): boolean {
  size = 0;
  print = 0;
  isInOrder = true;
  return readList(key);
}
function readList(list: readonly unknown[]): boolean {
  const length = list.length;
  push(LIST, length);
  for (let index = 0; index < length; index++) if (!readPart(list[index])) return false;
  push(END, 0);
  return true;
}
function readPart(value: unknown): boolean {
  if (typeof value === "string") push(value, printOf(value));
  else if (typeof value === "number") {
    // Not equal to itself, so its parts would find nothing.
    if (value !== value) return false;
    push(value, value | 0);
  }
  else if (typeof value !== "object" || value === null) push(value, value === true ? 1 : 0);
  else if (Array.isArray(value)) return readList(value);
  else if (value instanceof Date || "toJSON" in value) return false;
  else {
    const names = Object.keys(value), values: unknown[] = Object.values(value), length = names.length;
    push(FIELDS, length);
    for (let index = 0; index < length; index++) {
      const name = names[index]!;
      if (index > 0 && name < names[index - 1]!) isInOrder = false;
      push(name, 0);
      if (!readPart(values[index])) return false;
    }
    push(END, 0);
  }
  return true;
}
function push(part: unknown, number: number): void {
  parts[size] = part;
  size += 1;
  print = (print * 31 + number) | 0;
}
/** The length and the last letters: where the ids of a list differ. */
function printOf(text: string): number {
  const length = text.length;
  let number = length;
  for (let index = length > 3 ? length - 3 : 0; index < length; index++) number = number * 31 + text.charCodeAt(index);
  return number | 0;
}
function isRead(known: readonly unknown[]): boolean {
  const length = known.length;
  if (length !== size) return false;
  for (let index = 0; index < length; index++) if (known[index] !== parts[index]) return false;
  return true;
}

/** Where the part that starts at `at` ends. */
function endOf(known: readonly unknown[], at: number): number {
  let depth = 0;
  for (;;) {
    const part = known[at];
    at += 1;
    if (part === LIST || part === FIELDS) depth += 1;
    else if (part === END) depth -= 1;
    if (depth === 0) return at;
  }
}
/** Where the value of a field is, or -1; `at` is the first name of the object. */
function fieldOf(known: readonly unknown[], at: number, name: unknown): number {
  while (known[at] !== END) {
    if (known[at] === name) return at + 1;
    at = endOf(known, at + 1);
  }
  return -1;
}
/**
 * `partialMatchKey` between two keys already read, which makes nothing. `from` is where a list or an object of the wanted one starts, and `at` what the
 * other has in its place, -1 for nothing; gives where the wanted one ends, or -1 when it is not there.
 */
function matchFrom(known: readonly unknown[], at: number, wanted: readonly unknown[], from: number): number {
  const kind = wanted[from];
  if (at < 0 || known[at] !== kind) return -1;
  const isList = kind === LIST;
  let next = at + 1, want = from + 1;
  for (;;) {
    let part = wanted[want];
    if (part === END) return want + 1;
    let here = next;
    if (!isList) {
      here = fieldOf(known, next, part);
      want += 1;
      part = wanted[want];
    } else if (known[next] === END) here = -1;
    if (part === LIST || part === FIELDS) {
      want = matchFrom(known, here, wanted, want);
      if (want < 0) return -1;
      if (isList) next = endOf(known, next);
    } else {
      // One part on each side, so there is no end to look for.
      if ((here < 0 ? undefined : known[here]) !== part) return -1;
      want += 1;
      if (isList && here >= 0) next += 1;
    }
  }
}
/** The beginning of a key, read once to be looked for in many. */
export class KeyStart {
  readonly #key: QueryKey;
  readonly #parts: readonly unknown[] | undefined;
  readonly #isNamed: boolean;
  readonly #isName: boolean;
  constructor(key: QueryKey) {
    this.#key = key;
    this.#parts = readKey(key) ? parts.slice(0, size) : undefined;
    this.#isNamed = typeof key[0] === "string";
    this.#isName = this.#isNamed && key.length === 1;
  }
  isOf(entry: { readonly key: QueryKey; readonly own: readonly unknown[] | undefined }): boolean {
    const own = entry.own, wanted = this.#parts;
    if (own === undefined || wanted === undefined) return partialMatchKey(entry.key, this.#key);
    // Most keys start with a name, and most searches are for that alone.
    if (this.#isNamed) {
      if (own[1] !== wanted[1]) return false;
      if (this.#isName) return true;
    }
    return matchFrom(own, 0, wanted, 0) >= 0;
  }
}

/** What is kept under the text of a key, found again by the key without making the text. */
export interface KeyEntry<T> {
  readonly value: T;
  readonly hash: string;
  readonly key: QueryKey;
  /** The parts of `key`; nothing for a key with something that writes its own text. */
  readonly own: readonly unknown[] | undefined;
  /** The parts of the last key that found it: the same text may come from another one, as `null` from `undefined`. */
  parts: readonly unknown[] | undefined;
  print: number;
}
export class KeyMap<T> {
  readonly #entries = new Map<string, KeyEntry<T>>();
  /** By number of the key, one for each number: another key with the same one takes its place, and the first goes back to the text. */
  readonly #seen = new Map<number, KeyEntry<T>>();

  get(hash: string): T | undefined {
    return this.#entries.get(hash)?.value;
  }
  /** What is kept under a key. */
  find(key: QueryKey): T | undefined {
    const isPlain = readKey(key), seen = this.#seenNow(isPlain);
    return seen === undefined ? this.#learn(textOfRead(key, isPlain), isPlain)?.value : seen.value;
  }
  /** The text of a key, not made again for one that is here. */
  hashOf(key: QueryKey): string {
    const isPlain = readKey(key), seen = this.#seenNow(isPlain);
    if (seen !== undefined) return seen.hash;
    const hash = textOfRead(key, isPlain);
    this.#learn(hash, isPlain);
    return hash;
  }
  #seenNow(isPlain: boolean): KeyEntry<T> | undefined {
    const seen = isPlain ? this.#seen.get(print) : undefined;
    return seen?.parts !== undefined && isRead(seen.parts) ? seen : undefined;
  }
  #learn(hash: string, isPlain: boolean): KeyEntry<T> | undefined {
    const entry = this.#entries.get(hash);
    if (entry === undefined || !isPlain) return entry;
    this.#unsee(entry);
    entry.parts = entry.own !== undefined && isRead(entry.own) ? entry.own : parts.slice(0, size);
    entry.print = print;
    this.#seen.set(print, entry);
    return entry;
  }
  set(hash: string, key: QueryKey, value: T): void {
    this.#entries.set(hash, { value, hash, key, own: readKey(key) ? parts.slice(0, size) : undefined, parts: undefined, print: 0 });
  }
  delete(hash: string): void {
    const entry = this.#entries.get(hash);
    if (entry === undefined) return;
    this.#unsee(entry);
    this.#entries.delete(hash);
  }
  #unsee(entry: KeyEntry<T>): void {
    if (entry.parts !== undefined && this.#seen.get(entry.print) === entry) this.#seen.delete(entry.print);
  }
  /** In the order they came. */
  forEach(visit: (value: T, entry: KeyEntry<T>) => void): void {
    this.#entries.forEach((entry) => visit(entry.value, entry));
  }
  first(test: (value: T, entry: KeyEntry<T>) => boolean): T | undefined {
    for (const entry of this.#entries.values()) if (test(entry.value, entry)) return entry.value;
    return undefined;
  }
  values(): T[] {
    const all: T[] = [];
    for (const entry of this.#entries.values()) all.push(entry.value);
    return all;
  }
}
