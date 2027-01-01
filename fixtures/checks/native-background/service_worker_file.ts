/// <reference lib="webworker" />
import { console } from "native:console";
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", (event) => { event.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
self.addEventListener("sync", (event) => { event.waitUntil(self.registration.periodicSync.register(event.tag, { minInterval: event.lastChance ? 2 : 1 })); });
self.addEventListener("periodicsync", (event: PeriodicSyncEvent) => { console.log(event.tag, event.type); });
console.log("the file runs first", "sync" in self.registration, "periodicSync" in self.registration);
