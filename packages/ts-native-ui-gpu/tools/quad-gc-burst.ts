// What arrives over the network, frame after frame: each one makes megabytes, nearly all garbage, and keeps a little. Says how many blocks
// of the heap were left holding what stays.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import { JSON } from "native:json";
import { collectAfterFrame } from "../src/quad-gc.ts";

interface Row { id: string; name: string; price: number; tags: string[] }
const burstLibrary = foreign.lib("c");
const burstCollect = burstLibrary.fn<() => usize>("ntsc_gc_collect"), burstLive = burstLibrary.fn<() => usize>("ntsc_gc_live_bytes");
// 13: the blocks that the last collection went through.
const burstTelemetry = burstLibrary.fn<(selector: usize) => usize>("ntsc_gc_telemetry");

const rows: Row[] = [], kept: Row[] = [];
for (let i = 0; i < 50; i++) rows.push({ id: "p" + String(i), name: "Product number " + String(i), price: i * 1.5, tags: ["a" + String(i), "b"] });
const text = JSON.stringify(rows);
for (let frame = 0; frame < 200; frame++) {
  for (let k = 0; k < 40; k++) {
    const one = JSON.parse<Row[]>(text)[k];
    if (one !== undefined) kept.push({ id: one.id + "x", name: one.name + "y", price: one.price, tags: [] });
  }
  collectAfterFrame();
}
burstCollect();
console.log("KEPT " + String(kept.length) + " LIVE " + String(burstLive()) + " BLOCKS " + String(burstTelemetry(13)));
