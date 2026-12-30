// Values by key, in memory and in a file that grows by what changed. The bytes reach the disk by `disk.ts`; a record is `record.ts`.
import "native:string";
import { JSON, jsonReader } from "native:json";
import type { JsonReader } from "native:json";
import { Map } from "native:map";
import type { Disk } from "./disk.ts";
import {
  BYTES, CLEAR, FLAG, HEAD_SIZE, HEADER_SIZE, LONGEST_KEY, NUMBER, OBJECT, REMOVED, TEXT, hasHeader, keySizeAt, kindAt, recordEnd, writeHeader, writeRecord,
} from "./record.ts";

/** A storage of texts, as `persist` takes one. */
export interface KvState {
  getItem(name: string): string | null;
  setItem(name: string, value: string): void;
  removeItem(name: string): void;
}

/** What `addOnValueChangedListener` returns. */
export interface KvListener {
  /** Stops the listener. */
  remove(): void;
}

/**
 * The values of one file, with the names that react-native-mmkv has. A change is in the file when the call returns; when the disk refuses it,
 * the call throws and nothing changed.
 */
export interface Kv {
  /** The name it was opened with; the path of its file, without one. */
  readonly id: string;
  /** How many keys it has. */
  readonly length: number;
  /** The bytes of its file. */
  readonly byteSize: number;
  set(key: string, value: boolean | string | number | ArrayBuffer | Uint8Array): void;
  /** `undefined` when there is none; another kind under the key is a `TypeError`, here and in the four below. */
  getString(key: string): string | undefined;
  getNumber(key: string): number | undefined;
  getBoolean(key: string): boolean | undefined;
  /** A copy. */
  getBuffer(key: string): ArrayBuffer | undefined;
  /** What `setObject` kept, checked against `T`. `reader` is put by the compiler. */
  getObject<T>(key: string, reader?: JsonReader<T>): T | undefined;
  /** Keeps `value` as JSON. */
  setObject<T>(key: string, value: T): void;
  contains(key: string): boolean;
  /** Says if there was one. */
  remove(key: string): boolean;
  getAllKeys(prefix?: string): string[];
  clearAll(): void;
  /** Takes out of the file now what no longer counts. It is done alone when that is most of the file. */
  trim(): void;
  /** Brings each key and value of `other`, over what is here under the same key. Returns how many. */
  importAllFrom(other: Kv): number;
  /** Hears the key of each change. */
  addOnValueChangedListener(onValueChanged: (key: string) => void): KvListener;
  /**
   * Asks the system to put the changes in the drive (`fsync`, `FlushFileBuffers` in Windows), for a loss of power. In macOS and iOS that does not
   * make the drive empty its own cache, so there it is no promise. A program that is killed loses nothing without it.
   */
  flush(): void;
  close(): void;
  state(): KvState;
  /** The bytes at the end of the file that could not be understood when it was opened, and went to `<path>.bad`. */
  readonly lost: number;
}

/** One value as it is in memory. Opening makes nothing for what nobody asks for: a text is decoded, and bytes are copied, when first read. */
interface Entry {
  kind: number;
  /** The bytes of its record. */
  size: number;
  /** A number, or 1 and 0 of a boolean. */
  number: number;
  /** The bytes of the value as a piece of its own; `undefined` while they are in `file`, and once a text is made of them. */
  raw: Uint8Array | undefined;
  /** The file as it was read, where the value is `from`..`to`. */
  file: Uint8Array | undefined;
  from: number;
  to: number;
  text: string | undefined;
}

/** Values stay uncopied in the bytes of the file only when it is this small: any one of them keeps all of it in memory. */
const SHARED = 1 << 20;

/** After a compaction that failed, the file grows this much before another is tried. */
const SLACK = 65536;

/** Says each key of an open `Kv` with its kind and bytes, for another to import. */
type Source = (take: (key: string, kind: number, value: Uint8Array) => void) => void;
const sources = new Map<Kv, Source>();

const encoder = new TextEncoder(), decoder = new TextDecoder("utf-8", { ignoreBOM: true });
const NAMES: readonly string[] = ["nothing", "a text", "a number", "a boolean", "bytes", "an object"];

function shown(key: string): string { return key.length > 40 ? key.slice(0, 40) + "..." : key; }

function keyBytes(key: string): Uint8Array {
  const bytes = encoder.encode(key);
  if (bytes.length === 0 || bytes.length > LONGEST_KEY) throw new RangeError("native-kv: a key takes 1 to 65535 bytes: \"" + shown(key) + "\"");
  return bytes;
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// A text is kept as UTF-8, which has no half of a character: what is given with one is kept, and found, as the replacement character.
function stored(text: string): string { return decoder.decode(encoder.encode(text)); }

/** The bytes of the value as a piece of their own, taken from the file the first time; `undefined` once a text is made of them. */
function bytesOf(entry: Entry): Uint8Array | undefined {
  const file = entry.file;
  if (file !== undefined) {
    entry.raw = file.slice(entry.from, entry.to);
    entry.file = undefined;
  }
  return entry.raw;
}

function textOf(entry: Entry): string {
  let text = entry.text;
  if (text === undefined) {
    // A view is enough: the bytes are not kept once the text is there.
    const file = entry.file;
    text = decoder.decode(file !== undefined ? file.subarray(entry.from, entry.to) : entry.raw ?? new Uint8Array(0));
    entry.text = text;
    entry.raw = undefined;
    entry.file = undefined;
  }
  return text;
}

function payloadOf(entry: Entry): Uint8Array { return bytesOf(entry) ?? encoder.encode(textOf(entry)); }

/** If the value of `entry` is these bytes. */
function holds(entry: Entry, value: Uint8Array): boolean {
  const file = entry.file;
  if (file === undefined) return same(payloadOf(entry), value);
  if (entry.to - entry.from !== value.length) return false;
  for (let i = 0; i < value.length; i++) if (file[entry.from + i] !== value[i]) return false;
  return true;
}

/** `value` is kept: it is not a part of the file nor of the caller. */
function entryOf(kind: number, size: number, value: Uint8Array): Entry {
  const number = kind === NUMBER ? new DataView(value.buffer, value.byteOffset, 8).getFloat64(0, true) : kind === FLAG ? value[0] ?? 0 : 0;
  return { kind, size, number, raw: value, file: undefined, from: 0, to: 0, text: undefined };
}

function recordOf(kind: number, key: Uint8Array, value: Uint8Array): Uint8Array {
  const record = new Uint8Array(HEAD_SIZE + key.length + value.length);
  writeRecord(record, 0, kind, key, value);
  return record;
}

/** A whole file with these records. */
function imageOf(kinds: readonly number[], keys: readonly Uint8Array[], values: readonly Uint8Array[]): Uint8Array {
  let size = HEADER_SIZE;
  for (let i = 0; i < keys.length; i++) size += HEAD_SIZE + keys[i]!.length + values[i]!.length;
  const image = new Uint8Array(size);
  writeHeader(image);
  let at = HEADER_SIZE;
  for (let i = 0; i < keys.length; i++) at = writeRecord(image, at, kinds[i]!, keys[i]!, values[i]!);
  return image;
}

/** A whole file of texts, to be put by `replace` where there is none. A key that a store does not take is left out. */
export function textImage(texts: Map<string, string>): Uint8Array {
  const kinds: number[] = [], keys: Uint8Array[] = [], values: Uint8Array[] = [];
  texts.forEach((text: string, name: string): void => {
    const key = encoder.encode(name);
    if (key.length === 0 || key.length > LONGEST_KEY) return;
    const value = encoder.encode(text);
    kinds.push(TEXT);
    keys.push(key);
    values.push(value);
  });
  return imageOf(kinds, keys, values);
}

/** The values of the file of `disk`, read whole now. Opening does not throw because of what the file has. */
export function kvOver(disk: Disk, id = ""): Kv {
  const entries = new Map<string, Entry>(), listeners: ((key: string) => void)[] = [];
  // The bytes of the file (0 while it has no header), and the ones that a compacted file would have.
  let filled = 0, live = HEADER_SIZE, lost = 0, unsynced = false, closed = false, retryAt = 0;

  // Some name has a replacement character: only then may a key that is not found be one with half a character.
  let replaced = false;
  // Only a key that is not ASCII can have the replacement character.
  const noteHalf = (key: string): void => { if (!replaced && key.includes("\ufffd")) replaced = true; };
  const put = (key: string, entry: Entry): void => {
    live += entry.size - (entries.get(key)?.size ?? 0);
    entries.set(key, entry);
  };
  const drop = (key: string): void => {
    live -= entries.get(key)?.size ?? 0;
    entries.delete(key);
  };

  const load = (): void => {
    const file = disk.read();
    if (file === undefined) return;
    if (file.length < HEADER_SIZE) {
      if (file.length > 0) disk.cut(0);
      return;
    }
    if (!hasHeader(file)) {
      lost = file.length;
      disk.keepBad(file);
      disk.cut(0);
      return;
    }
    // First the records that are whole: where each one starts, negative when its key is not ASCII. The bytes of the ASCII keys are put together, so
    // that one call decodes them all, where a byte is a unit of the string: a call for each one would be most of the opening.
    const starts: number[] = [];
    let at = HEADER_SIZE, used = 0, joined = new Uint8Array(1024);
    while (at < file.length) {
      const end = recordEnd(file, at);
      if (end < 0) break;
      const size = keySizeAt(file, at);
      if (used + size > joined.length) {
        const more = new Uint8Array(2 * joined.length + size);
        more.set(joined);
        joined = more;
      }
      let bits = 0;
      for (let i = 0; i < size; i++) {
        const byte = file[at + HEAD_SIZE + i] ?? 0;
        joined[used + i] = byte;
        bits |= byte;
      }
      if (bits < 128) {
        starts.push(at);
        used += size;
      } else starts.push(-at);
      at = end;
    }
    const names = decoder.decode(joined.subarray(0, used)), numbers = new DataView(file.buffer, file.byteOffset, file.length), shared = file.length <= SHARED;
    let taken = 0;
    for (let n = 0; n < starts.length; n++) {
      const start = starts[n]!, record = Math.abs(start), next = n + 1 < starts.length ? Math.abs(starts[n + 1]!) : at;
      const kind = kindAt(file, record), size = keySizeAt(file, record), from = record + HEAD_SIZE + size;
      if (kind === CLEAR) {
        entries.clear();
        live = HEADER_SIZE;
        continue;
      }
      let key: string;
      if (start < 0) {
        key = decoder.decode(file.subarray(record + HEAD_SIZE, from));
        noteHalf(key);
      } else {
        key = names.slice(taken, taken + size);
        taken += size;
      }
      if (kind === REMOVED) drop(key);
      else {
        const number = kind === NUMBER ? numbers.getFloat64(from, true) : kind === FLAG ? file[from] ?? 0 : 0;
        put(key, {
          kind, size: next - record, number, from, to: next, text: undefined,
          raw: shared ? undefined : file.slice(from, next), file: shared ? file : undefined,
        });
      }
    }
    filled = at;
    if (at === file.length) return;
    lost = file.length - at;
    disk.keepBad(file.slice(at));
    disk.cut(at);
  };
  load();

  const alive = (): void => { if (closed) throw new Error("native-kv: this file is closed"); };

  const append = (record: Uint8Array): void => {
    if (filled === 0) {
      const first = new Uint8Array(HEADER_SIZE + record.length);
      writeHeader(first);
      first.set(record, HEADER_SIZE);
      disk.append(first);
      filled = first.length;
    } else {
      disk.append(record);
      filled += record.length;
    }
    unsynced = true;
  };

  // Makes the file again with what counts only. When the disk refuses it, the old file is whole and this throws.
  const rewrite = (): void => {
    // Sized by what is written, not by what was read: a text that was not UTF-8 in the file is longer once it is encoded again.
    const kinds: number[] = [], keys: Uint8Array[] = [], values: Uint8Array[] = [];
    entries.forEach((entry: Entry, key: string): void => {
      const name = encoder.encode(key), value = payloadOf(entry);
      entry.size = HEAD_SIZE + name.length + value.length;
      kinds.push(entry.kind);
      keys.push(name);
      values.push(value);
    });
    const image = imageOf(kinds, keys, values);
    live = image.length;
    disk.replace(image);
    filled = live;
    unsynced = false;
    retryAt = 0;
  };

  // Done alone when what no longer counts is more than what counts.
  const compact = (): void => {
    const dead = filled - live;
    if (dead <= live || dead <= SLACK || filled < retryAt) return;
    try {
      rewrite();
    } catch {
      // The change that led here is in the old file, which goes on.
      retryAt = filled + SLACK;
    }
  };

  const tell = (key: string): void => {
    if (listeners.length === 0) return;
    // A copy: a listener may add or remove one.
    for (const listener of listeners.slice()) listener(key);
  };

  /** The name under which `key` is: itself, but for a key with half a character. */
  const named = (key: string): string => !replaced || entries.has(key) ? key : stored(key);

  const keep = (key: string, kind: number, value: Uint8Array): void => {
    alive();
    // A name of as many bytes as units is ASCII, and is itself.
    const bytes = keyBytes(key), name = bytes.length === key.length ? key : decoder.decode(bytes), old = entries.get(name);
    if (bytes.length !== key.length) noteHalf(name);
    if (old !== undefined && old.kind === kind && holds(old, value)) return;
    const record = recordOf(kind, bytes, value);
    append(record);
    put(name, entryOf(kind, record.length, value));
    compact();
    tell(name);
  };

  const held = (key: string, kind: number): Entry | undefined => {
    alive();
    let entry = entries.get(key);
    if (entry === undefined && replaced) entry = entries.get(stored(key));
    if (entry !== undefined && entry.kind !== kind) {
      throw new TypeError("native-kv: \"" + shown(key) + "\" holds " + (NAMES[entry.kind] ?? "") + ", not " + (NAMES[kind] ?? ""));
    }
    return entry;
  };

  const getString = (key: string): string | undefined => {
    // The read of a text already made goes straight: it is the one a program does the most.
    const made = closed ? undefined : entries.get(key);
    if (made !== undefined && made.kind === TEXT && made.text !== undefined) return made.text;
    const entry = held(key, TEXT);
    return entry === undefined ? undefined : textOf(entry);
  };

  const set = (key: string, value: boolean | string | number | ArrayBuffer | Uint8Array): void => {
    if (typeof value === "string") keep(key, TEXT, encoder.encode(value));
    else if (typeof value === "number") {
      const bytes = new Uint8Array(8);
      new DataView(bytes.buffer).setFloat64(0, value, true);
      keep(key, NUMBER, bytes);
    } else if (typeof value === "boolean") {
      const bytes = new Uint8Array(1);
      bytes[0] = value ? 1 : 0;
      keep(key, FLAG, bytes);
    } else {
      const given = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
      const copy = new Uint8Array(given.length);
      copy.set(given);
      keep(key, BYTES, copy);
    }
  };

  const remove = (key: string): boolean => {
    alive();
    const name = named(key);
    if (!entries.has(name)) return false;
    append(recordOf(REMOVED, keyBytes(name), new Uint8Array(0)));
    drop(name);
    compact();
    tell(name);
    return true;
  };

  const getAllKeys = (prefix?: string): string[] => {
    alive();
    const found: string[] = [];
    entries.forEach((_entry: Entry, key: string): void => { if (prefix === undefined || key.startsWith(prefix)) found.push(key); });
    return found;
  };

  const kv: Kv = {
    id,
    get length(): number {
      alive();
      return entries.size;
    },
    get byteSize(): number {
      alive();
      return filled;
    },
    set,
    getString,
    getNumber: (key: string): number | undefined => held(key, NUMBER)?.number,
    getBoolean: (key: string): boolean | undefined => {
      const entry = held(key, FLAG);
      return entry === undefined ? undefined : entry.number === 1;
    },
    getBuffer: (key: string): ArrayBuffer | undefined => {
      const entry = held(key, BYTES);
      const raw = entry === undefined ? undefined : bytesOf(entry);
      if (raw === undefined) return undefined;
      const copy = new ArrayBuffer(raw.length);
      new Uint8Array(copy).set(raw);
      return copy;
    },
    setObject: <T>(key: string, value: T): void => {
      const given: unknown = value;
      const json: unknown = given === undefined ? undefined : JSON.stringify(value);
      if (typeof json !== "string") throw new TypeError("native-kv: \"" + shown(key) + "\" was given what has no JSON");
      keep(key, OBJECT, encoder.encode(json));
    },
    getObject: <T>(key: string, reader?: JsonReader<T>): T | undefined => {
      const entry = held(key, OBJECT);
      return entry === undefined ? undefined : jsonReader(reader)(textOf(entry));
    },
    contains: (key: string): boolean => {
      alive();
      return entries.has(named(key));
    },
    remove,
    getAllKeys,
    clearAll: (): void => {
      alive();
      if (entries.size === 0) return;
      const gone = getAllKeys();
      append(recordOf(CLEAR, new Uint8Array(0), new Uint8Array(0)));
      entries.clear();
      live = HEADER_SIZE;
      compact();
      for (const key of gone) tell(key);
    },
    trim: (): void => {
      alive();
      if (filled > live) rewrite();
    },
    importAllFrom: (other: Kv): number => {
      alive();
      const source = sources.get(other);
      if (source === undefined) throw new Error("native-kv: importAllFrom takes an open Kv of native-kv");
      // All is taken before the first change: `other` may be this one, and a listener may change it.
      const names: string[] = [], kinds: number[] = [], values: Uint8Array[] = [];
      source((name: string, kind: number, value: Uint8Array): void => {
        names.push(name);
        kinds.push(kind);
        values.push(value);
      });
      for (let i = 0; i < names.length; i++) keep(names[i]!, kinds[i]!, values[i]!);
      return names.length;
    },
    addOnValueChangedListener: (onValueChanged: (key: string) => void): KvListener => {
      alive();
      // Each call is a listener of its own, also of a function that was added before.
      const mine = (key: string): void => onValueChanged(key);
      listeners.push(mine);
      return {
        remove: (): void => {
          const at = listeners.indexOf(mine);
          if (at >= 0) listeners.splice(at, 1);
        },
      };
    },
    flush: (): void => {
      alive();
      if (!unsynced) return;
      disk.sync();
      unsynced = false;
    },
    close: (): void => {
      alive();
      closed = true;
      sources.delete(kv);
      entries.clear();
      listeners.splice(0, listeners.length);
      disk.close();
    },
    state: (): KvState => {
      alive();
      return {
        getItem: (name: string): string | null => getString(name) ?? null,
        setItem: (name: string, value: string): void => set(name, value),
        removeItem: (name: string): void => { remove(name); },
      };
    },
    lost,
  };
  sources.set(kv, (take: (key: string, kind: number, value: Uint8Array) => void): void => {
    entries.forEach((entry: Entry, key: string): void => take(key, entry.kind, payloadOf(entry)));
  });
  return kv;
}
