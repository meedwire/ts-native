// What the app keeps between one opening and the next, in its private folder. Each file is of one system, and the compiler takes the one of the
// target; `files.ts` says what each of them has and stands for the systems that have none. It is not a place for secrets: `native-secrets` is.
// On Android the system comes with the window: call from components and handlers, not from a module as it starts.
import { console } from "native:console";
import { Map } from "native:map";
import { diskAt, kvOver, openedAt, openKvAt, type Kv } from "@meedwire/native-kv";
import { onActiveChange } from "./activity.ts";
import { atEnd, fileAt, privateFolder } from "./files.ts";
import { checkName } from "./folder-name.ts";
import { migrating, storeOver, type Store } from "./store.ts";

export type { Kv, KvListener, KvState } from "@meedwire/native-kv";
export type { Store } from "./store.ts";
/** Runs `run` as the program ends by itself or because the person closed it, and not when the system takes it away. The page is gone by then: only what is quick and does not wait. */
export { atEnd } from "./files.ts";

/** The private folder of the app, made if it is not there. `id` is for a program that is not an app (on Android the folder is of the app itself). */
export function dataFolder(id?: string): string { return privateFolder(id); }

interface Opened { stores: Map<string, Store>; files: Map<string, Kv>; boxes: string[] }
let opened: Opened | undefined;

function failed(error: unknown): void { console.error(error instanceof Error ? error.message : "native-app: could not write a store"); }
function flushAll(): void {
  opened?.stores.forEach((store: Store): void => {
    try { store.flush(); } catch (error) { failed(error); }
  });
  for (const path of opened?.boxes ?? []) {
    try { openedAt(path)?.flush(); } catch (error) { failed(error); }
  }
}
function all(): Opened {
  if (opened !== undefined) return opened;
  atEnd(flushAll);
  // A system may end an app that is behind without saying anything.
  onActiveChange((active: boolean): void => { if (!active) flushAll(); });
  opened = { stores: new Map<string, Store>(), files: new Map<string, Kv>(), boxes: [] };
  return opened;
}

/** The store `name` of the app, read whole when it is opened. The same name is the same store. Its file is `<name>.kv`. */
export function openStore(name: string, id?: string): Store {
  const folder = privateFolder(id), path = folder + "/" + checkName(name, "the name of a store") + ".kv";
  const { stores, files } = all();
  const known = stores.get(path);
  if (known !== undefined) return known;
  // Versions before 0.0.6 kept the whole store in `<name>.json`.
  const disk = diskAt(path), old = fileAt(folder, name + ".json");
  try {
    const kv = kvOver(migrating(disk, old)), store = storeOver(kv, failed, old);
    stores.set(path, store);
    files.set(path, kv);
    return store;
  } catch (error) {
    disk.close();
    throw error;
  }
}

// The file `name`, that nothing here has open, and what was left beside it.
function eraseFile(folder: string, name: string): boolean {
  const file = fileAt(folder, name), there = file.exists();
  // One that another process holds throws here, and nothing goes.
  if (there) diskAt(folder + "/" + name).close();
  file.remove();
  fileAt(folder, name + ".bad").remove();
  fileAt(folder, name + ".new").remove();
  return there;
}

/** Closes the store `name` if it is open, and deletes its file, also the one of the versions before 0.0.6, and what was left beside it. Says if there was one. */
export function deleteStore(name: string, id?: string): boolean {
  const folder = privateFolder(id), file = checkName(name, "the name of a store") + ".kv", path = folder + "/" + file, old = fileAt(folder, name + ".json");
  if (opened !== undefined) {
    opened.files.get(path)?.close();
    opened.files.delete(path);
    opened.stores.delete(path);
  }
  const before = old.exists(), there = eraseFile(folder, file);
  old.remove();
  return there || before;
}

export interface KvConfiguration {
  id: string;
  /** The id of the app, for a program that is not one (as `dataFolder` takes it). */
  appId?: string;
  // Options of react-native-mmkv that are not here, named so that giving one is a type error, also in an object made before the call.
  encryptionKey?: never;
  encryptionType?: never;
  mode?: never;
  readOnly?: never;
  compareBeforeSet?: never;
  recoveryStrategy?: never;
  path?: never;
}

// A `Kv` of the app is the file `<id>.box`: a store of the same name is another file.
function boxName(id: string): string { return checkName(id, "the id of a kv") + ".box"; }

/** The values of the app under `configuration.id`, of every kind that `native-kv` keeps. The same id is the same `Kv` while it is open. */
export function createKv(configuration: KvConfiguration): Kv {
  const path = privateFolder(configuration.appId) + "/" + boxName(configuration.id);
  const kv = openKvAt(path, configuration.id);
  const { boxes } = all();
  if (!boxes.includes(path)) boxes.push(path);
  return kv;
}

/** If the app has the file of a `Kv` under `id`. */
export function existsKv(id: string, appId?: string): boolean {
  return fileAt(privateFolder(appId), boxName(id)).exists();
}

/** Closes the `Kv` of `id` if it is open, and deletes its file and what was left beside it. Says if there was one. */
export function deleteKv(id: string, appId?: string): boolean {
  const folder = privateFolder(appId), name = boxName(id);
  openedAt(folder + "/" + name)?.close();
  return eraseFile(folder, name);
}
