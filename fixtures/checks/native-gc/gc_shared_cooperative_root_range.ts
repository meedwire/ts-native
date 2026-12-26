import { mem } from "native:mem";
import {
  abi,
  foreign,
  type i32,
  type ptr,
  type usize,
} from "native:ffi";

const libc = foreign.lib("c");
const mmap = libc.fn<(
  address: usize,
  length: usize,
  protection: i32,
  flags: i32,
  fd: i32,
  offset: i32,
) => ptr<"void">>("mmap");
const munmap = libc.fn<(address: ptr<"void">, length: usize) => i32>("munmap");
const gcAllocHeap = libc.fn<(bytes: usize) => ptr<"void">>(
  "ntsc_gc_alloc_heap_impl",
);
const gcRegisterRootRange = libc.fn<(start: ptr<"void">, bytes: usize) => usize>(
  "ntsc_gc_register_root_range_raw",
);
const gcUnregisterRootRange = libc.fn<(start: ptr<"void">) => usize>(
  "ntsc_gc_unregister_root_range_raw",
);
const gcSetCooperative = libc.fn<(enabled: usize) => usize>(
  "ntsc_gc_set_cooperative",
);
const gcRequest = libc.fn<() => usize>("ntsc_gc_request");
const gcStep = libc.fn<(maxWork: usize) => usize>("ntsc_gc_step");

const MAP_PRIVATE = 0x02;
const MAP_ANON_LINUX = 0x20;
const MAP_ANON_DARWIN = 0x1000;
function mapRootPage(): ptr<"void"> {
  const viaLinux = mmap(0, 4096, 3, MAP_PRIVATE | MAP_ANON_LINUX, -1, 0);
  if (mem.addr(viaLinux) !== -1) return viaLinux;
  return mmap(0, 4096, 3, MAP_PRIVATE | MAP_ANON_DARWIN, -1, 0);
}

// Keep the tracked payload address out of module BSS and out of the caller's
// live frame: after this helper returns the mmap slot is its only intentional
// root.
function allocateHeapTargetIntoPage(page: ptr<"void">, offset: usize): void {
  const target = gcAllocHeap(32);
  mem.writeUsize(target, 0, 1); // HeapKind.Object
  mem.writeUsize(target, 8, 0); // no presence words
  mem.writeUsize(target, 16, 0); // no shape
  mem.writeUsize(target, 24, 0); // no child slots
  mem.writeUsize(page, offset, mem.addr(target));
}

function isTrackedHeapAddress(address: usize): usize {
  // The live-allocation header magic is authoritative. The rooted and control
  // allocations share a chunk, so the rooted allocation also keeps the page
  // mapped while sweep clears the control header's magic.
  if (mem.readU32(address - 56, 0) !== 0x67637631) return 0;
  return mem.readU32(address - 56, 4) === 0x6e747363 ? 1 : 0;
}

let rootRangeResult = 0;
const page = mapRootPage();
const pageAddress = mem.addr(page);
if (pageAddress !== -1) rootRangeResult += 1;

allocateHeapTargetIntoPage(page, 0);
// A second call at the same depth overwrites conservative stack residue from
// the rooted target. Slot 8 is deliberately outside the registered range.
allocateHeapTargetIntoPage(page, 8);
gcRegisterRootRange(page, 8);

gcSetCooperative(1);
gcRequest();
gcStep(1);
let status = 1;
let steps = 0;
while (status === 1 && steps < 100000) {
  status = gcStep(31);
  steps += 1;
}
if (status === 2 && isTrackedHeapAddress(mem.readUsize(page, 0)) === 1) {
  rootRangeResult += 2;
}

// Replace the registered slot between the next cycle's mark and sweep. The new
// allocation is outside sweep_cursor and must survive without being marked.
gcRequest();
gcStep(1);
allocateHeapTargetIntoPage(page, 0);
status = 1;
steps = 0;
while (status === 1 && steps < 100000) {
  status = gcStep(31);
  steps += 1;
}
if (status === 2 && isTrackedHeapAddress(mem.readUsize(page, 0)) === 1) {
  rootRangeResult += 4;
}

if (gcUnregisterRootRange(page) === 1) rootRangeResult += 32;
// Clobber the helper/FFI frames again so the former root at slot 0 is not kept
// alive by a stale conservative stack word during the proof cycle.
allocateHeapTargetIntoPage(page, 8);
gcRequest();
gcStep(1);
status = 1;
steps = 0;
while (status === 1 && steps < 100000) {
  status = gcStep(31);
  steps += 1;
}
if (status === 2 && isTrackedHeapAddress(mem.readUsize(page, 0)) === 0) {
  rootRangeResult += 16;
}
if (munmap(page, 4096) === 0) rootRangeResult += 8;

@abi("value", "raw-return")
function ntsc_gc_shared_cooperative_root_range_probe_result(): i32 {
  return rootRangeResult;
}
