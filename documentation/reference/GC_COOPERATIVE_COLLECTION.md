# Cooperative GC and incremental-marking gate

## Status and evidence

The self-hosted TypeScript GC has an opt-in cooperative seam. Sweep,
empty-chunk release, and free-list rebuild are resumable through
`ntsc_gc_step(maxWork)`, where marking is atomic. `ntsc_gc_step_still` also
slices the mark, while nothing but the collector runs (see "Mark in pieces").
The default remains the legacy synchronous collector.

ARMv7 evidence from the warm renderer workload (2026-09-01):

| phase | wall time | work |
|---|---:|---:|
| mark | 202.107 ms | 70,443 root words; 314,654 mark calls; 50,759 allocations; 233,349 slots |
| sweep | 41.141 ms | 144,965 headers; 94,206 dead |
| release | 0.173 ms | 552 chunks; 0 returned in this cycle |
| rebuild | 30.449 ms | 552 chunks; 160,260 header inspections |

The full slice was 277.998 ms wall / 277.896 ms CPU. This proves that slicing
only post-mark work cannot satisfy a 4–8 ms pause target: the first cooperative
step still contains an indivisible ~202 ms mark. Hosts must inspect
`ntsc_gc_phase()` and run phase `1` only at an acceptable idle safepoint.

## Frame pacing and memory bounds

The first call to `ntsc_gc_collect_auto_frame()` switches the allocator from
startup pacing to frame pacing. That call caps the inherited live-byte
threshold at 24 MiB. Later frames use the scheduled threshold directly.
A completed frame collection schedules the next live-byte trigger at
`max(64 MiB, post-collection live bytes + 16 MiB)`. Reapplying the 24 MiB
cap on every call would request a collection even on an idle frame with
74 MiB of reachable objects.

Every frame boundary also checks whether tracked allocations since the
last mark reached 12 MiB. Either trigger suffices. A host in cooperative mode
still has to service the request at a safepoint. The heap can grow by the
allocations made before that boundary and while a drain is deferred. These
thresholds bound the request interval, not process RSS or GPU memory.
Explicit requests survive a frame check below both thresholds.

The Darwin shared-library probe in
`fixtures/checks/native-gc/gc_shared_frame_pacing.ts` holds a 74 MiB root,
checks that the next idle frame stays idle and allocates four batches of
12 × 1 MiB. Each twelfth allocation triggers a request at the boundary.
After each drain the tracked live set must remain within 2 MiB of its
initial post-collection size. Run it with
`bun test packages/ts-native-compiler/src/features/gc/gc.test.ts -t "frame pacing"`.
Rebuild the shared library to pick up changes to the embedded kernel.

## Synchronous collection

A full drain starting in idle or mark-pending has no mutator between mark
and sweep. It walks the physical spans of each chunk once, links survivors
for the next cooperative sweep and coalesces gaps as it goes. The first
survivor makes a chunk safe to reuse. Until then no gap is published, so
an empty chunk can be released without leaving a dangling free-list entry.
The sweep timer includes this work and the separate rebuild timer is zero.
Selectors 13 and 14 report surviving chunks and physical headers inspected
in those chunks, including spans in fully occupied chunks. Selector 9
continues to count allocations present at the snapshot.

Once a step has marked roots, a manual drain must instead finish that
snapshot using its saved cursors. A physical sweep at that point would
reclaim unmarked allocations created between steps. The native probe
`gc_shared_sweep_transition.ts` alternates these paths on a fragmented heap.

## Implemented cooperative contract

- `ntsc_gc_set_cooperative(1)` is required. Mode `0` preserves legacy behavior.
- Allocator and frame pacing thresholds become request-only in mode `1`.
- `ntsc_gc_request()` records intent; it never marks.
- `ntsc_gc_pending()` is `0/1` and `ntsc_gc_phase()` is `0` idle, `1`
  mark-pending, `2` sweep, `3` release, `4` rebuild, `5` mark halfway.
- `ntsc_gc_live_bytes()` and `ntsc_gc_auto_threshold_bytes()` expose live set
  and request threshold separately; the latter is not an allocation ceiling.
- `ntsc_gc_step(maxWork)` returns `0` idle, `1` pending, `2` completed. After
  the atomic mark, one work unit is one allocation header in sweep/rebuild or
  one chunk in release. A fully occupied chunk skipped during rebuild consumes
  one unit even though it has no free span. Selector 13 counts entered chunks,
  selector 14 counts inspected headers only. The cursors and batched counters
  are published before returning to the mutator. A partially built free run
  stays private across steps. See `gc_shared_rebuild_budget.ts` for the
  one-unit test with 32 rooted chunks.
- `ntsc_gc_collect()` always drains an active/requested cycle synchronously.
- While mark is only pending, allocations may consume the previous completed
  free lists. The end of the mark clears the remainder. Allocations made after mark
  prepend ahead of the saved sweep cursor and are not reclaimed by that cycle;
  free-list consumption then stays disabled until rebuild is fully published.
  Release snapshots the chunk head; rebuild snapshots each
  chunk's `used` bound. Churn created after mark is carried into the next cycle.
- Explicit root ranges must be registered before phase `1` advances. A range
  may be unregistered later (the snapshot merely over-retains it for one cycle).
  Native FFI hosts use the raw-pointer companions
  `ntsc_gc_register_root_range_raw`/`ntsc_gc_unregister_root_range_raw`; the
  original Value-ABI symbols remain available unchanged.

Mark visits the full allocation of a RAW array backing conservatively. For
an exact backing pointer this already covers every element, so the array
does not scan its logical prefix again. Selector 8 counts actual slot visits.
Non-RAW storage keeps the bounded element walk. The shared probe
`gc_shared_array_scan.ts` checks visits and array-only references across
allocation churn and a second collection.

The implementation is single-mutator. It does not add synchronization or make
the allocator/collector safe for concurrent application threads.

## Mark in pieces

`ntsc_gc_step_still(maxWork, entries)` is for a host with nothing else to do.

- **State.** What is left to read is a list of `{ address, words }` outside the
  heap, so the mark stops at any word and a long linked list takes no stack.
- **Marked means "this cycle's number".** A mark that is given up needs nothing
  undone, and the sweep writes nothing on what stays. New objects are born
  marked.
- **No write barrier.** The invariant is that no program code runs between two
  pieces. Every function the system calls (`abi.c`, `jni.method`) adds one to
  `_ntsc_host_entries`; `entries` says how many of those are this very call. Any
  other count restarts the mark. A message loop inside the program is not an
  entry, so it must report on its own that something ran (`PAGE_RAN` in
  `quad-gc.ts`).
- **End.** The roots are read once more, because the last call has its own stack
  and registers, and what they add is marked at once.
- `ntsc_gc_step` and `ntsc_gc_collect` do not trust a mark halfway: they start
  it again and finish it in the same call.

app de pedidos on a Redmi, 57 to 78 thousand live objects, pieces of 16384 words: the
longest piece of a whole collection is usually about 2 ms (1.8 to 3.5; 7.8 in
the first collection of the process). As one block the mark alone took 9 to
16 ms. The sum of the pieces is larger, 12 to 28 ms, all of it with the screen
still. Test: `gc_shared_still_mark.ts`.

## Complete mutation-store inventory for incremental marking

Incremental marking is not safe until every mutation below participates in one
barrier contract. Construction-only stores must be distinguished from mutation
stores so an uninitialized word is never treated as an old `Value`.

| write family | current extension point | required SATB treatment |
|---|---|---|
| BSS/module roots and top-level locals | `llvm/emitter/slots.ts` `storeSlot` -> `asm.storeMem` | pre-write barrier on the old root value; frame slots need no later barrier after the atomic stack snapshot |
| typed object field writes | `runtime-core.ts` `emitTypedDispatchWrite`; `expr.ts` `StoreField` | pre-write barrier before `storeFieldSlot`; presence-bit-only writes carry no reference |
| dynamic object property writes | `runtime-core.ts` `RUNTIME_CORE_SYMBOLS.setProperty` -> `storeHeapSlotDyn` | pre-write barrier on the old dynamic slot |
| statically resolved member writes | `runtime-core.ts` `emitPropertyWrite` -> `storeHeapSlot`/`storeArrayElem` | pre-write barrier on the overwritten slot |
| array element assignment and `push` | `storeArrayElem` / `storeArrayElemDyn` | pre-write barrier when overwriting an initialized element; append into a post-snapshot allocation is initialization |
| array `pop`/length shrink | `emitNativeArrayPop` and every `HEAP_SIZE_OFFSET` shrink | log every element removed from the logical length before publishing the smaller length, even if stale bytes remain in the backing store |
| array backing-store replacement | `emitNativeArrayPush` -> `storeArrayDataPtr` after `memcpy` | log the old RAW backing-store pointer before replacement; the copied/new store follows the new-allocation rule |
| async frame mutation | `emitAsyncFrameStore` -> `storeHeapSlot` | pre-write barrier on the old frame slot |
| closure/function/error/object/array construction | `emitObjectAlloc*`, `emitFunctionAlloc`, `emitBoundClosureValue`, `emitErrorAlloc`, `emitArrayAlloc` | use explicit initialization-store APIs; never read/barrier uninitialized payload |
| runtime-generated arrays/objects | `runtime-core.ts` enumeration/property helpers and FFI boxing paths | classify each `storeHeapSlot*`/`storeArray*` call as initialization or mutation; no unclassified direct store remains |
| `native:mem` raw stores and bulk copies | `features/mem/resolve-pass.ts` lowers `mem.write*`, `mem.copy`, `mem.fill` directly | remain byte operations; code storing TS Values must use a new `mem.writeValue`/bulk barrier intrinsic or an explicit GC barrier API |
| C/host writes into registered root ranges | external to the compiler | host must call a slot/range pre-write barrier, or mutate only before the mark safepoint; registration alone cannot protect post-snapshot overwrites |
| GC metadata/free-list/chunk writes | `runtime/gc/kernel.ts` | never barrier; these words are not mutator `Value` edges |

Direct `backend.storeToReg` is intentionally too low-level to barrier globally:
it also writes stack frames, FFI scratch, libc structs, GC metadata, raw buffers,
and counters. The maintainable compiler seam is typed ASM operations that state
whether a destination is a heap `Value`, root `Value`, initialization, or raw
bytes. A guardrail should reject new heap mutations that bypass those operations.

## Executable SATB/tri-color implementation plan (not implemented)

1. **Typed store surface.** Add `storeHeapValueInit`,
   `storeHeapValuePreBarrier`, `storeRootValuePreBarrier`, and a bulk/root-range
   barrier to the ASM contract. Migrate every row in the inventory. Add an
   architecture check that only construction sites use `Init` and no mutable
   heap write calls `storeToReg` directly.
2. **Allocation-free work queue.** At mark start, count/snapshot the old
   allocation list and reserve a raw header queue large enough for that
   snapshot. Discovery atomically changes `marked: 0 -> 1` and enqueues once,
   so the queue cannot exceed the snapshot allocation count. Allocation failure
   must fall back to the synchronous collector before the mutator resumes.
3. **New-allocation color.** New allocations during mark use a distinct
   `marked=2` (black/new) state and remain ahead of the saved allocation-list
   boundary. Add a resumable clear-new phase before publishing idle so the next
   cycle starts with mark `0`; do not silently leave new objects marked.
4. **SATB pre-write barrier.** While marking is active, shade/enqueue the old
   referenced allocation before every mutable heap/root overwrite. The barrier
   performs tag/range/chunk/magic validation and never allocates or recursively
   scans. Static/non-heap Values are ignored.
5. **Resumable scanner.** Replace recursive `mark_value -> mark_allocation`
   traversal with queue + `{header, region, slotCursor, slotLimit}` state.
   `maxWork` counts scanned slots, not whole allocations, so a large RAW payload
   cannot create an unbounded step. Preserve exact kind rules for OBJECT,
   ARRAY/backing RAW store, FUNCTION, ERROR, STRING, ASYNC_FRAME, and leaf kinds.
6. **Atomic root snapshot.** Capture BSS, registers, stack, and registered ranges
   once, enqueueing discovered headers. Root registration after this point is a
   contract error unless the new range is barrier-scanned before any sweep;
   hosts should register ranges while idle.
7. **Termination and phase handoff.** On the single mutator, an empty queue at a
   safepoint is stable. Disable the barrier, then enter the already implemented
   incremental sweep using the original allocation-head snapshot.
8. **Coverage gates.** Add mutation-during-mark fixtures for typed/dynamic object
   fields, array overwrite/push/pop/grow, async frames, BSS roots, registered raw
   ranges, bulk copies, new allocations, queue capacity/failure, and a RAW block
   larger than one time slice. Each fixture must prove old snapshot objects
   survive exactly one cycle and become collectible in the next.
9. **Device acceptance.** On ARMv7, record max and p99 for root snapshot and every
   marking/sweep/release/rebuild step. Acceptance is max 4–6 ms after the root
   snapshot, no missing survivor/UAF, bounded queue memory, no free-list or
   sorted-chunk stale pointer, and measured disabled-barrier overhead on normal
   allocation/render workloads. Until these gates pass, incremental marking
   remains unsupported and must not be enabled by a host.

### Page index locality

An address range mapped contiguously by the OS can span thousands of consecutive pages. Two such ranges separated by a multiple of the hash table size collide on every page when only the low page bits select the slot. Multiplication by an odd stride before masking scatters adjacent home slots while permuting the power-of-two table. The same home slot calculation applies to inserts, all lookup paths and both parts of backward-shift deletion. Stored keys remain the full page number. The GC feature test bounds probe length on two such mappings at half capacity.
