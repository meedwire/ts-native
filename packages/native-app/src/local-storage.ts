// `localStorage`: the texts of the app, in a file of its own (`local.storage`) that outlives it. It opens when it is first asked, and a value is of the
// system when the call returns, so a process that is killed loses nothing. As in a browser, nothing waits for the drive: that is `flush` of a `Kv`.
import { openKvAt, type Kv } from "@meedwire/native-kv";
import { privateFolder } from "./files.ts";
import { opened } from "./opened.ts";
import type { Storage } from "./web-storage.ts";

export type { Storage } from "./web-storage.ts";

const ELSEWHERE = "Out of the window, keep values with createKv({ id }) of native-app/storage, under an id that only that process opens, and talk to the window by BroadcastChannel";

let box: Kv | undefined;

function open(): Kv {
  if (box !== undefined) return box;
  // It would take the file from the window, which may open at any moment.
  if (opened() !== undefined) throw new Error("localStorage: it is of the window of the app, as in the web, and the system opened this process for work in the background. " + ELSEWHERE);
  try {
    box = openKvAt(privateFolder(undefined) + "/local.storage", "localStorage");
    return box;
  } catch (error) {
    throw new Error("localStorage: it could not be opened, and only one process of an app has it at a time (" + (error instanceof Error ? error.message : "no reason was given") + "). " + ELSEWHERE, { cause: error });
  }
}

class LocalStorage implements Storage {
  /** The keys as `key` last gave them, so that walking them all does not list them once for each. */
  private keys: string[] | undefined;

  get length(): number { return open().length; }
  key(index: number): string | null {
    this.keys ??= open().getAllKeys();
    return this.keys[index >>> 0] ?? null;
  }
  getItem(key: string): string | null { return open().getString(key) ?? null; }
  setItem(key: string, value: string): void {
    const kv = open(), before = kv.length;
    kv.set(key, value);
    if (kv.length !== before) this.keys = undefined;
  }
  removeItem(key: string): void { if (open().remove(key)) this.keys = undefined; }
  clear(): void {
    open().clearAll();
    this.keys = undefined;
  }
}

export const localStorage: Storage = new LocalStorage();
