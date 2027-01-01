// What a page of the web does: this file and `sw.ts` are the same in a browser. `chrome.ts` opens them in one.
import { note } from "./note.ts";

export async function askPage(): Promise<void> {
  await navigator.serviceWorker.register(new URL("./sw.ts", import.meta.url), { type: "module" });
  const { sync, periodicSync } = await navigator.serviceWorker.ready;
  for (const tag of ["good", "bad", "long"]) await sync.register(tag);
  note("waiting: " + (await sync.getTags()).join());
  // A browser wants the page to be installed for this one.
  try { await periodicSync.register("refresh", { minInterval: 60_000 }); } catch (error) { note("no interval: " + (error instanceof Error ? error.name : "")); }
  note("coming back: " + (await periodicSync.getTags()).join());
}
export async function leavePage(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  if (registration !== undefined) await registration.unregister();
}
