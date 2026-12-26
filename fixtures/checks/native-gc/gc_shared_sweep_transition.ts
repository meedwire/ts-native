import { abi, foreign, type i32, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";

const libc = foreign.lib("c");
const alloc = libc.fn<(bytes: usize) => usize>("ntsc_gc_alloc_raw_impl");
const register = libc.fn<(p: ptr<"void">, bytes: usize) => usize>("ntsc_gc_register_root_range_raw");
const unregister = libc.fn<(p: ptr<"void">) => usize>("ntsc_gc_unregister_root_range_raw");
const malloc = libc.fn<(bytes: usize) => ptr<"void">>("malloc");
const free = libc.fn<(p: ptr<"void">) => void>("free");
const collect = libc.fn<() => usize>("ntsc_gc_collect");
const request = libc.fn<() => usize>("ntsc_gc_request");
const step = libc.fn<(budget: usize) => usize>("ntsc_gc_step");
const cooperative = libc.fn<(enabled: usize) => usize>("ntsc_gc_set_cooperative");
const telemetry = libc.fn<(id: usize) => usize>("ntsc_gc_telemetry");

function checkTransition(roots: ptr<"void">): number {
  cooperative(1);
  for (let i = 0; i < 1024; i++) {
    const p = alloc(80);
    mem.writeUsize(p, 0, i + 1);
    mem.writeUsize(roots, i * 8, p);
    alloc(192);
  }
  register(roots, 8192);
  // Leave holes throughout several chunks. The second sweep must skip free spans.
  collect();
  if (telemetry(10) < 1000) return 1;
  // Synchronous collection publishes the holes in sweep, with no second pass.
  if (telemetry(13) === 0 || telemetry(14) === 0 || telemetry(4) !== 0) return 7;
  collect();
  const live = telemetry(9) - telemetry(10);
  if (live < 1024) return 2;
  for (let j = 0; j < 512; j++) mem.writeUsize(roots, j * 8, 0);
  request();
  if (step(1) !== 1) return 3;
  // The drain must resume the saved sweep, never restart with post-mark data.
  const fresh = alloc(64);
  mem.writeUsize(fresh, 0, 789);
  mem.writeUsize(roots, 0, fresh);
  collect();
  if (telemetry(9) !== live || telemetry(10) < 500) return 4;
  collect();
  if (mem.readUsize(mem.readUsize(roots, 0), 0) !== 789) return 5;
  for (let k = 512; k < 1024; k++) {
    if (mem.readUsize(mem.readUsize(roots, k * 8), 0) !== k + 1) return 6;
  }
  return 0;
}

const roots = malloc(8192);
const result = checkTransition(roots);
unregister(roots);
free(roots);

@abi("value", "raw-return")
function ntsc_gc_shared_sweep_transition_result(): i32 {
  return result;
}
