import "native:string";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import { abi, foreign, type i32 } from "native:ffi";

// Every runtime symbol a Windows DLL image pulls by plain C name must resolve at link time:
// private libc adapters (strtol/puts/abort), the self-hosted GC exports and the timer page allocator.
const gcCollect = foreign.lib("c").fn<() => i32>("ntsc_gc_collect");
const gcTelemetry = foreign.lib("c").fn<(selector: i32) => i32>("ntsc_gc_telemetry");
const gcSetCooperative = foreign.lib("c").fn<(enabled: i32) => i32>("ntsc_gc_set_cooperative");
const gcLastMarkUs = foreign.lib("c").fn<() => i32>("ntsc_gc_last_mark_us");

export function ntsc_windows_closure(value: i32): i32 {
  setTimeout(() => { console.log("tick"); }, 1);
  const parsed = Number("12") + value;
  const items = [parsed, parsed + 1];
  // The pair of an object literal is found by plain C name when a key is deleted.
  const pair: { size?: number; taken: number } = { get size(): number { return 1; }, taken: 2 };
  delete pair.size;
  gcSetCooperative(0);
  return gcCollect() + gcTelemetry(1) + gcLastMarkUs() + items.length + (pair.size ?? 0) + `${parsed}`.length;
}
abi.c(ntsc_windows_closure);
