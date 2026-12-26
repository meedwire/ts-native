import { abi, foreign, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const allocate = libc.fn<(bytes: usize) => usize>("ntsc_gc_alloc_raw_impl");
const register = libc.fn<(address: ptr<"void">, bytes: usize) => usize>("ntsc_gc_register_root_range_raw");
const unregister = libc.fn<(address: ptr<"void">) => usize>("ntsc_gc_unregister_root_range_raw");
const malloc = libc.fn<(bytes: usize) => ptr<"void">>("malloc");
const free = libc.fn<(address: ptr<"void">) => void>("free");
const cooperative = libc.fn<(enabled: usize) => usize>("ntsc_gc_set_cooperative");
const request = libc.fn<() => usize>("ntsc_gc_request");
const step = libc.fn<(budget: usize) => usize>("ntsc_gc_step");
const telemetry = libc.fn<(id: usize) => usize>("ntsc_gc_telemetry");

function checkBudget(slots: ptr<"void">): number {
  cooperative(1);
  // Every allocation exceeds a regular chunk. Mark must retain all 32.
  for (let i = 0; i < 32; i++) mem.writeUsize(slots, i * 8, allocate(65536));
  register(slots, 256);
  request();
  let status = step(1);
  let skipped = 0;
  let exceeded = 0;
  let calls = 0;
  while (status === 1 && calls < 100000) {
    const chunks = telemetry(13);
    const headers = telemetry(14);
    status = step(1);
    const visited = telemetry(13) - chunks;
    const inspected = telemetry(14) - headers;
    if (visited > 1 || inspected > 1) exceeded = 1;
    if (visited === 1 && inspected === 0) skipped++;
    calls++;
  }
  unregister(slots);
  if (exceeded !== 0) return 1;
  if (status !== 2 || skipped < 32) return 2;
  return 0;
}
const slots = malloc(256);
const budgetResult = checkBudget(slots);
free(slots);

@abi("value", "raw-return")
function ntsc_gc_shared_rebuild_budget_result(): i32 {
  return budgetResult;
}
