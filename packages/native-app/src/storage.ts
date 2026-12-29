// What the app keeps between one opening and the next, in its private folder. Each file is of one system, and the compiler takes the one of the
// target; `files.ts` says what each of them has and stands for the systems that have none. It is not a place for secrets: `native-secrets` is.
// On Android the system comes with the window: call from components and handlers, not from a module as it starts.
import { console } from "native:console";
import { Map } from "native:map";
import { setTimeout } from "native:timers";
import { onActiveChange } from "./activity.ts";
import { atEnd, fileAt, privateFolder } from "./files.ts";
import { checkName } from "./folder-name.ts";
import { storeOver, type Store } from "./store.ts";

export type { Store } from "./store.ts";
/** Runs `run` as the program ends by itself or because the person closed it, and not when the system takes it away. The page is gone by then: only what is quick and does not wait. */
export { atEnd } from "./files.ts";

/** The private folder of the app, made if it is not there. `id` is for a program that is not an app (on Android the folder is of the app itself). */
export function dataFolder(id?: string): string { return privateFolder(id); }

let opened: Map<string, Store> | undefined;

function failed(error: unknown): void { console.error(error instanceof Error ? error.message : "native-app: could not write a store"); }
function flushAll(): void {
  opened?.forEach((store: Store): void => {
    try { store.flush(); } catch (error) { failed(error); }
  });
}
function firstStore(): Map<string, Store> {
  atEnd(flushAll);
  // A system may end an app that is behind without saying anything.
  onActiveChange((active: boolean): void => { if (!active) flushAll(); });
  return new Map<string, Store>();
}

/** The store `name` of the app, read whole when it is opened. The same name is the same store. */
export function openStore(name: string, id?: string): Store {
  const path = privateFolder(id) + "/" + checkName(name, "the name of a store");
  const stores = opened ?? firstStore();
  opened = stores;
  const known = stores.get(path);
  if (known !== undefined) return known;
  const store = storeOver(fileAt(privateFolder(id), name + ".json"), (run: () => void): void => { setTimeout(run, 0); }, failed);
  stores.set(path, store);
  return store;
}
