import { console } from "native:console";
import { performance } from "native:performance";

const a = performance.now();
let monotonic = true;
let sawSubMs = false;
let prev = a;
for (let i = 0; i < 256; i++) {
  const next = performance.now();
  const delta = next - prev;
  if (next < prev) monotonic = false;
  if (delta > 0 && delta < 1) sawSubMs = true;
  prev = next;
}
const b = performance.now();

performance.mark("boot");
performance.measure("boot-measure", "boot");

const entries = performance.getEntries();
const last = entries[entries.length - 1];

console.log("PERF_BASIC_MONOTONIC", monotonic);
console.log("PERF_BASIC_SUBMS", sawSubMs);
console.log("PERF_BASIC_DIFF", b - a);
console.log("PERF_BASIC_TIME_ORIGIN", performance.timeOrigin);
console.log("PERF_BASIC_APPROX", performance.timeOrigin + b);
console.log("PERF_BASIC_ENTRIES", entries.length);
console.log("PERF_BASIC_ENTRY_LAST", last.entryType);
console.log("PERF_BASIC_DONE");

if (!monotonic) throw new Error("PERF_BASIC_NON_MONOTONIC");
if (!sawSubMs) throw new Error("PERF_BASIC_NO_SUBMS");
if (entries.length < 2) throw new Error("PERF_BASIC_TOO_FEW_ENTRIES");
if (last.duration < 0) throw new Error("PERF_BASIC_NEGATIVE_DURATION");
