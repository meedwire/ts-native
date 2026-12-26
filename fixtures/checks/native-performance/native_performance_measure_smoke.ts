import { console } from "native:console";
import { performance } from "native:performance";

performance.mark("boot");
performance.measure("boot-measure", "boot");

const entries = performance.getEntries();
const last = entries[entries.length - 1];

console.log("PERF_MEASURE_SMOKE_COUNT", entries.length);
console.log("PERF_MEASURE_SMOKE_LAST", last.entryType);
console.log("PERF_MEASURE_SMOKE_DURATION", last.duration);
console.log("PERF_MEASURE_SMOKE_DONE");

if (entries.length < 2) throw new Error("PERF_MEASURE_SMOKE_TOO_FEW_ENTRIES");
if (last.duration < 0) throw new Error("PERF_MEASURE_SMOKE_NEGATIVE_DURATION");
