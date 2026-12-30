// A store of texts by key, over the values of `native-kv`. This is what does not depend on the system: `storage.ts` gives it the files.
import { JSON } from "native:json";
import { Map } from "native:map";
import { textImage, type Disk, type Kv } from "@meedwire/native-kv";

/** A whole file, as `files.ts` of each system gives it: what a version before this one kept is one. What fails throws; only a file that is not there is `undefined`. */
export interface StoreFile {
  read(): Uint8Array | undefined;
  exists(): boolean;
  /** Does nothing when it is not there. */
  remove(): void;
  /** Keeps a file that cannot be understood under another name. */
  setAside(): void;
}

export interface Store {
  read(key: string): string | undefined;
  write(key: string, value: string): void;
  /** Says if there was one. */
  remove(key: string): boolean;
  keys(): string[];
  /** Writes now what the disk had refused, and waits until all is in the disk. */
  flush(): void;
  /** Writes the file with what counts only, and deletes the one that a version before 0.0.6 left: of what was removed, no byte stays. */
  trim(): void;
}

function entryOf(item: unknown): [string, string] | undefined {
  if (!Array.isArray(item) || item.length !== 2) return undefined;
  const key: unknown = item[0], value: unknown = item[1];
  return typeof key === "string" && typeof value === "string" ? [key, value] : undefined;
}

/** The entries of a file of the old form, or `undefined` when it is not whole: a list of pairs only parses with its last bracket. */
export function readEntries(bytes: Uint8Array): Map<string, string> | undefined {
  const entries = new Map<string, string>();
  try {
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(parsed)) return undefined;
    for (let i = 0; i < parsed.length; i++) {
      const entry = entryOf(parsed[i]);
      if (entry === undefined) return undefined;
      entries.set(entry[0], entry[1]);
    }
  } catch { return undefined; }
  return entries;
}

/**
 * `disk`, with what `old` has brought in when there is no file yet. The old file stays: an update over the network may go back to the version that
 * reads only it. The new one is put whole, so a program that ends in the middle brings the old one again.
 */
export function migrating(disk: Disk, old: StoreFile): Disk {
  return {
    read: (): Uint8Array | undefined => {
      const now = disk.read();
      if (now !== undefined) return now;
      const bytes = old.read();
      if (bytes === undefined) return undefined;
      const entries = readEntries(bytes);
      if (entries === undefined) {
        old.setAside();
        return undefined;
      }
      const image = textImage(entries);
      disk.replace(image);
      return image;
    },
    append: (bytes: Uint8Array): void => disk.append(bytes),
    cut: (length: number): void => disk.cut(length),
    replace: (bytes: Uint8Array): void => disk.replace(bytes),
    sync: (): void => disk.sync(),
    keepBad: (bytes: Uint8Array): void => disk.keepBad(bytes),
    close: (): void => disk.close(),
  };
}

/** A write does not throw because of the disk: `failed` hears of it, and what did not go is tried again at the next change or `flush`. */
export function storeOver(kv: Kv, failed: (error: unknown) => void, old?: StoreFile): Store {
  // What the disk refused: the text, or `null` for a key that was removed. It is what the store says until it goes.
  const waiting = new Map<string, string | null>();
  const give = (key: string, value: string | null): void => {
    if (value === null) kv.remove(key);
    else kv.set(key, value);
  };
  const drain = (): void => {
    if (waiting.size === 0) return;
    const keys: string[] = [];
    waiting.forEach((_value: string | null, key: string): void => { keys.push(key); });
    for (const key of keys) {
      give(key, waiting.get(key) ?? null);
      waiting.delete(key);
    }
  };
  const change = (key: string, value: string | null): void => {
    if (waiting.size > 0) waiting.delete(key);
    try {
      drain();
      give(key, value);
    } catch (error) {
      // A key that is not taken is the caller's mistake, and no other try changes it.
      if (error instanceof RangeError) throw error;
      waiting.set(key, value);
      failed(error);
    }
  };
  const has = (key: string): boolean => waiting.size > 0 && waiting.has(key) ? waiting.get(key) !== null : kv.contains(key);
  return {
    read: (key: string): string | undefined => waiting.size > 0 && waiting.has(key) ? waiting.get(key) ?? undefined : kv.getString(key),
    write: (key: string, value: string): void => change(key, value),
    remove: (key: string): boolean => {
      const there = has(key);
      if (there) change(key, null);
      return there;
    },
    keys: (): string[] => {
      const kept = kv.getAllKeys();
      if (waiting.size === 0) return kept;
      const keys: string[] = [];
      for (const key of kept) if (has(key)) keys.push(key);
      waiting.forEach((value: string | null, key: string): void => { if (value !== null && !kv.contains(key)) keys.push(key); });
      return keys;
    },
    flush: (): void => {
      drain();
      kv.flush();
    },
    trim: (): void => {
      drain();
      kv.trim();
      old?.remove();
    },
  };
}
