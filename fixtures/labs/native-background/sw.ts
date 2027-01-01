/// <reference lib="webworker" />
import { setTimeout } from "native:timers";
import { note } from "./note.ts";
declare const self: ServiceWorkerGlobalScope;

const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

self.addEventListener("install", (event) => { event.waitUntil(wait(100).then(() => { note("installed"); })); });
self.addEventListener("activate", (event) => { note("active"); event.waitUntil(self.clients.claim()); });

async function send(tag: string, lastChance: boolean): Promise<void> {
  note("sync " + tag + (lastChance ? " last" : ""));
  // Longer than any system gives: it is ended by the word of the system, or by itself after ten minutes.
  await wait(tag === "long" ? 600_000 : 200);
  if (tag === "bad") throw new Error("the server refused it");
  note("done " + tag);
}
self.addEventListener("sync", (event) => { event.waitUntil(send(event.tag, event.lastChance)); });
self.addEventListener("periodicsync", (event) => { note("periodic " + event.tag); });
