// A store of texts by key, in memory and in one file. This is what does not depend on the system: `storage.ts` gives it the file and the timer.
import { JSON } from "native:json";
import { Map } from "native:map";

/** The file of a store. What fails throws; only a file that is not there is `undefined`. */
export interface StoreFile {
  read(): Uint8Array | undefined;
  /** Writes beside the file, syncs and takes its place: the file is always whole, the old one or the new one. */
  write(bytes: Uint8Array): void;
  /** Keeps a file that cannot be understood under another name. */
  setAside(): void;
}

export interface Store {
  read(key: string): string | undefined;
  write(key: string, value: string): void;
  /** Says if there was one. */
  remove(key: string): boolean;
  keys(): string[];
  /** Writes now what was not written yet. */
  flush(): void;
}

function entryOf(item: unknown): [string, string] | undefined {
  if (!Array.isArray(item) || item.length !== 2) return undefined;
  const key: unknown = item[0], value: unknown = item[1];
  return typeof key === "string" && typeof value === "string" ? [key, value] : undefined;
}

/** The entries of a file, or `undefined` when it is not whole: a list of pairs only parses with its last bracket. */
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

export function writeEntries(entries: Map<string, string>): Uint8Array {
  const list: string[][] = [];
  entries.forEach((value: string, key: string): void => { list.push([key, value]); });
  return new TextEncoder().encode(JSON.stringify(list));
}

/** `later` runs a function after the turn that is running; `failed` hears of a writing that nobody was waiting for. */
export function storeOver(file: StoreFile, later: (run: () => void) => void, failed: (error: unknown) => void): Store {
  const bytes = file.read(), found = bytes === undefined ? undefined : readEntries(bytes);
  if (bytes !== undefined && found === undefined) file.setAside();
  const entries = found ?? new Map<string, string>();
  let changed = false, waiting = false;
  const flush = (): void => {
    if (!changed) return;
    file.write(writeEntries(entries));
    changed = false;
  };
  // All the changes of a turn are one writing.
  const touch = (): void => {
    changed = true;
    if (waiting) return;
    waiting = true;
    later((): void => {
      waiting = false;
      // What did not go stays to go with the next change or `flush`.
      try { flush(); } catch (error) { failed(error); }
    });
  };
  return {
    read: (key: string): string | undefined => entries.get(key),
    write: (key: string, value: string): void => {
      if (entries.get(key) === value) return;
      entries.set(key, value);
      touch();
    },
    remove: (key: string): boolean => {
      const there = entries.delete(key);
      if (there) touch();
      return there;
    },
    keys: (): string[] => {
      const keys: string[] = [];
      entries.forEach((_value: string, key: string): void => { keys.push(key); });
      return keys;
    },
    flush,
  };
}
