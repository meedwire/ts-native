import { abi, foreign, type i32, type usize } from "native:ffi";

const collect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const telemetry = foreign.lib("c").fn<(selector: usize) => usize>("ntsc_gc_telemetry");
const roots: { value: number }[] = [];
const replacements: { value: number }[] = [];
function fillRoots(): void {
  for (let i = 0; i < 32768; i++) {
    if (i === 0 || i === 16384 || i === 32767) roots.push({ value: i + 17 });
    else roots.push(roots[0]);
  }
}
collect();
const before = telemetry(8);
fillRoots();
collect();
const scanned = telemetry(8) - before;
let result = 0;
if (scanned >= 32768 && scanned < 65536) result += 1;
// Exercise reuse of dead blocks before observing the survivors. Only the
// backing store contains references to the original three objects.
for (let i = 0; i < 4096; i++) replacements.push({ value: -1 - i });
collect();
if (replacements[4095].value === -4096 && roots[0].value === 17 && roots[16384].value === 16401 && roots[32767].value === 32784) result += 2;

@abi("value", "raw-return")
function ntsc_gc_shared_array_scan_probe_result(): i32 {
  return result;
}
