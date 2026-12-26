# native:gc

Self-hosted GC/allocator. When `selfHostRuntime.gc` is enabled on a shared-GC
build, the compiler weaves `runtime/gc/kernel.ts` in place of the C file
`ntsc_gc_runtime.c`. The kernel keeps all state in a malloc'd control block
accessed via `native:mem`, calls libc `mmap`/`munmap` via `native:ffi`, and
exports the exact allocator/GC symbol contract (`ntsc_gc_alloc_heap_impl`,
`ntsc_gc_collect`, `ntsc_is_heap_payload`, …). The register-spill alloc shims and
the conservative-scan register capture stay as asm emitted by the backend.

## Cooperative collection (opt-in)

The self-hosted kernel preserves synchronous collection by default. A host that
owns an explicit safepoint can opt in with `ntsc_gc_set_cooperative(1)`:

- allocator and `ntsc_gc_collect_auto_frame` thresholds only record a pending
  request; neither entry starts marking while an allocation is being built;
- `ntsc_gc_request()` records a request explicitly;
- `ntsc_gc_pending()` returns `0/1`, and `ntsc_gc_phase()` returns `0` idle,
  `1` mark-pending, `2` sweep, `3` release, `4` rebuild, or `5` mark halfway;
- `ntsc_gc_live_bytes()` and `ntsc_gc_auto_threshold_bytes()` distinguish the
  live set from the request threshold (the threshold is not a hard heap cap);
- `ntsc_gc_step(maxWork)` returns `0` idle, `1` pending, or `2` completed by
  this call. `maxWork` counts one allocation header in sweep/rebuild or one
  chunk in release;
- `ntsc_gc_step_still(maxWork, entries)` is the same for a host with nothing else
  to do: the mark goes in pieces of `maxWork` words too. `entries` is how many
  times the program was entered for this call (`1` from a host, `0` from a loop
  inside the program). If it was entered more than that since the last piece, the
  mark starts again;
- `ntsc_gc_collect()` always drains the current/requested cycle synchronously,
  including when cooperative mode is enabled;
- `ntsc_gc_set_cooperative(0)` drains an active cycle before restoring legacy
  synchronous auto collection.

For startup/warm work, the safest order is `ntsc_gc_collect()` at a known idle
initialization safepoint, then `ntsc_gc_set_cooperative(1)`, then start the
resumable work. The initial drain publishes free lists that remain usable while
phase `1` is only pending.

With `ntsc_gc_step` marking is atomic and must run only at a real safepoint. Device evidence on
ARMv7 measured the current mark at about 202 ms (50,759 marked allocations and
233,349 scanned slots), versus about 41 ms sweep and 30 ms free-list rebuild.
Therefore cooperative post-mark slicing removes allocator reentrancy and bounds
sweep/release/rebuild work, but it does **not** claim a 4–8 ms first step. A host
must inspect `ntsc_gc_phase()` and defer phase `1` until an acceptable idle
safepoint, or use `ntsc_gc_step_still`. Marking while the program runs would
need a write barrier, which does not exist; see `documentation/reference/GC_COOPERATIVE_COLLECTION.md`.

While phase `1` is only pending, allocations may safely consume the previous
completed free lists. `begin_mark` clears what remains; during phases `2..4`,
allocations use bump space rather than a partially stale or rebuilt list. The
mark-complete allocation-list head is the sweep snapshot: allocations prepended
after mark are excluded and survive the cycle.
Release snapshots the chunk head, rebuild snapshots each chunk's `used` bound,
and churn accumulated after mark is retained for the next pacing decision.
Explicit root ranges must be registered before the mark step; unregistering
during a cycle only over-retains the already marked snapshot. Native FFI hosts
should use `ntsc_gc_register_root_range_raw` and
`ntsc_gc_unregister_root_range_raw`; the original symbols retain their legacy
Value ABI.

## Feature bootstrap ordering

The GC feature is first in the canonical registry. Its constants and control-block
binding must initialize before JSON and other feature modules allocate global
objects. The native shared-library canary `gc_shared_feature_bootstrap.ts` covers
this ordering. ELF targets run module initialization in `.init_array`; their hidden
`main` prevents another loaded module from intercepting that initialization.
Hosts must not call `main` a second time after the shared constructor has run.
