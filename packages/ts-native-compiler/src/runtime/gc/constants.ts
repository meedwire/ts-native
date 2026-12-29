/**
 * Frozen GC/allocator layout contract (Phase D, spec §0) — the single source of
 * truth shared by the self-hosted TS GC kernel (`./kernel.ts`), the
 * ts-native-asm builder (shims + telemetry BSS), and generated code.
 *
 * These values transliterate packages/ts-native-compiler/src/runtime/macos/ntsc_gc_runtime.c
 * and MUST stay byte-identical across the port: the fast-path header recovery
 * (`header = payload - 56`) breaks silently if any of them drift.
 *
 * NOTE: `kernel.ts` is woven into compiled programs and re-declares these values
 * as local `const`s (a cross-module import inside the woven runtime module is
 * unproven); any edit here MUST be mirrored there. A drift-guard unit test
 * asserting equality is the intended enforcement (spec D2).
 */

// --- NtscAllocationHeader: 56 bytes; payload = header + 56 ---
// 56-byte header (the Android C layout). payload is not stored — it is always
// `header + NTSC_ALLOCATION_HEADER_SIZE`. The macOS C's extra stored payload
// pointer (@32) and 16 reserved bytes (@64/@72) are dropped: the self-hosted GC
// now matches Android C's footprint and beats the old macOS C by 24 B/alloc.
export const NTSC_ALLOCATION_HEADER_SIZE = 56;
export const NTSC_HEADER_OFF_MAGIC = 0; // u64
export const NTSC_HEADER_OFF_SIZE = 8; // u64 requested bytes; of an object, a multiple of 8, and its bits 0 and 1 are marks (features/globals/runtime/frozen.ts, prototype.ts)
export const NTSC_HEADER_OFF_ALLOCATION_SIZE = 16; // u64 header+payload+guard, 16-aligned
export const NTSC_HEADER_OFF_KIND = 24; // u32 (NTSC_ALLOC_KIND_*)
export const NTSC_HEADER_OFF_MARKED = 28; // u32
export const NTSC_HEADER_OFF_CHUNK = 32; // NtscAllocationChunk*
export const NTSC_HEADER_OFF_NEXT = 40; // NtscAllocationHeader*
export const NTSC_HEADER_OFF_PREV = 48; // NtscAllocationHeader*

// --- NtscAllocationChunk: 48 bytes; chunk data (first header) at chunk + 48 ---
export const NTSC_ALLOCATION_CHUNK_SIZE = 48;
export const NTSC_CHUNK_OFF_NEXT = 0;
export const NTSC_CHUNK_OFF_PREV = 8;
export const NTSC_CHUNK_OFF_CAPACITY = 16;
export const NTSC_CHUNK_OFF_USED = 24;
export const NTSC_CHUNK_OFF_LIVE_ALLOCATIONS = 32;
export const NTSC_CHUNK_OFF_LIVE_BYTES = 40;
/** align16(sizeof(NtscAllocationChunk)) = 48: offset of the first header in a chunk. */
export const NTSC_CHUNK_DATA_OFFSET = 48;

// --- Allocation kinds (header.kind, u32) ---
export const NTSC_ALLOC_KIND_HEAP = 1;
export const NTSC_ALLOC_KIND_RAW = 2;

// --- Heap-object kinds (payload word 0 of KIND_HEAP allocations) ---
export const NTSC_HEAP_KIND_OBJECT = 1;
export const NTSC_HEAP_KIND_ARRAY = 2;
export const NTSC_HEAP_KIND_FUNCTION = 3;
export const NTSC_HEAP_KIND_ERROR = 4;
export const NTSC_HEAP_KIND_STRING = 5;
export const NTSC_HEAP_KIND_NUMBER = 6;
export const NTSC_HEAP_KIND_ASYNC_FRAME = 7;
export const NTSC_HEAP_KIND_FOREIGN_HANDLE = 8;
/** FFI-boxing-only kinds — leaves for the marker (fall-through, no children). */
export const NTSC_HEAP_KIND_FOREIGN_I64 = 9;
export const NTSC_HEAP_KIND_FOREIGN_U64 = 10;

// --- Heap-object field offsets read by the mark phase (relative to the payload) ---
export const NTSC_HEAP_OFF_KIND = 0;
export const NTSC_HEAP_OFF_FLAGS = 8; // OBJECT: presence-word count (payload_offset)
export const NTSC_HEAP_OFF_SHAPE = 16; // unread by the marker
export const NTSC_HEAP_OFF_SIZE = 24; // slot count (ARRAY: length)
/** Slots start at payload + 32 (== heap object base + 32). */
export const NTSC_HEAP_PAYLOAD_OFFSET = 32;

// --- Value tagging ---
export const NTSC_VALUE_TAG_MASK = 0x7;

// --- Header magic: 0x6e74736367637631 ("ntscgcv1") ---
// The full 64-bit value needs 63 bits and is NOT exactly representable as an
// f64 (53-bit mantissa) nor as a 61-bit tagged int, so neither a JS `number`
// literal nor `mem.readUsize`/`writeUsize` (which box through the tagged-int
// lane, lossy above 2^61) can round-trip it. The kernel therefore writes and
// compares the magic as two exact u32 halves at header offsets 0 (low) and 4
// (high) — byte-identical on little-endian (arm64/x86_64) to the C's single
// 64-bit store/compare. The bigint form is exported for build-time consumers
// (asm builder, tests) only; it must never flow into woven kernel code.
export const NTSC_GC_MAGIC = 0x6e74736367637631n;
export const NTSC_GC_MAGIC_LOW32 = 0x67637631; // bytes 0..3 (LE)
export const NTSC_GC_MAGIC_HIGH32 = 0x6e747363; // bytes 4..7 (LE)

// --- Sizing / pacing constants ---
export const NTSC_ALLOC_CHUNK_BYTES = 32768; // 32 KiB
// Legacy regular auto schedule after the startup/frame pacing windows.
export const NTSC_AUTO_GC_INITIAL_LIVE_BYTES = 268435456; // 256 MiB
export const NTSC_AUTO_GC_INTERVAL_BYTES = 201326592; // 192 MiB
// Startup schedule used before the first frame boundary. In cooperative mode
// crossing it records a request only; marking starts at ntsc_gc_step.
export const NTSC_AUTO_GC_STARTUP_LIVE_BYTES = 16777216; // 16 MiB
export const NTSC_AUTO_GC_STARTUP_INTERVAL_BYTES = 12582912; // 12 MiB
/**
 * ntsc_gc_collect_auto_frame caps the inherited schedule at FRAME_LIVE on
 * the first frame only. Subsequent frame collections schedule FRAME_INTERVAL
 * above the surviving heap (FRAME_INITIAL floor). FRAME_CHURN independently
 * bounds tracked allocation between marks at frame boundaries.
 */
export const NTSC_AUTO_GC_FRAME_LIVE_BYTES = 25165824; // 24 MiB
export const NTSC_AUTO_GC_FRAME_CHURN_BYTES = 12582912; // 12 MiB
export const NTSC_AUTO_GC_FRAME_INITIAL_LIVE_BYTES = 67108864; // 64 MiB
export const NTSC_AUTO_GC_FRAME_INTERVAL_BYTES = 16777216; // 16 MiB
/** Legacy (pre-B3 no-progress backoff); retained for rollback only, unused. */
export const NTSC_AUTO_GC_NO_PROGRESS_INTERVAL_BYTES = 134217728; // 128 MiB
/** Legacy 2 GiB alloc-growth valve; retained for rollback only, unused. */
export const NTSC_AUTO_GC_ALLOC_GROWTH_LIVE_BYTES = 2147483648;
/** D0: guard-free, aligned with the Android GC design. */
export const NTSC_ALLOC_GUARD_BYTES = 0;
/** P1.B/B1 toggle: 0 = single-cycle reclaim (current); 1 = legacy two-phase. */
export const NTSC_GC_DEFERRED_FREE = 0;
/** P1.B/B6 toggle: 0 = closures collected like any heap object (current). */
export const NTSC_GC_FUNCTIONS_ARE_ROOTS = 0;
/** P1.B/B4: retained empty default-capacity chunks (512 * 32KiB = 16MiB cap). */
export const NTSC_GC_CHUNK_FREELIST_CAP = 512;
/** P1.B/B5: max explicitly registered root ranges. */
export const NTSC_GC_MAX_ROOT_RANGES = 16;
