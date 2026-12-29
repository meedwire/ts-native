/**
 * Self-hosted GC/allocator kernel — a TypeScript port of
 * packages/ts-native-compiler/src/runtime/macos/ntsc_gc_runtime.c, compiled by ntsc
 * itself. Woven in place of the C file when the GC is self-hosted
 * (gc.selfHosted). Preserves the exact exported symbol contract:
 *   - @abi("value") entry points with the exact C names (ntsc_gc_init,
 *     ntsc_gc_alloc_heap_impl, ntsc_gc_alloc_raw_impl, ntsc_is_heap_payload,
 *     ntsc_gc_collect, ntsc_gc_collect_auto_if_needed,
 *     ntsc_gc_register_root_range, ntsc_gc_unregister_root_range), their raw
 *     pointer companion entries for native hosts, plus the
 *     opt-in generic cooperative seam (ntsc_gc_set_cooperative,
 *     ntsc_gc_request/pending/phase/step) and fixed phase telemetry getters;
 *   - the `_ntsc_alloc_heap`/`_ntsc_alloc_raw` register-spill entry shims and
 *     `_ntsc_gc_capture_registers` stay assembly (ts-native-asm builder), as do
 *     the 10 dlsym-visible telemetry counters and the `ntsc_gc_roots_start/end`
 *     BSS markers, all reached here via foreign.symbolAddress + mem.*.
 *
 * VALUE-ABI CONTRACT (integrator): every exported function takes and returns
 * TAGGED-INT scalars (value = raw << 3 | 1). C-ABI callers (the alloc shims,
 * dlsym users, the Android ntsc_is_heap_payload inline call) must tag raw
 * scalars on entry and untag the returned Value (asr #3) on exit; that
 * bridging lives in the asm shims, NOT here. A raw pointer passed untagged
 * (low bits 000) would be misread as a heap reference by the compiled
 * arithmetic and dereferenced. The single exception is the ignored `reason`
 * parameter of ntsc_gc_collect_auto_if_needed, which is never touched. The
 * cooperative/telemetry entries and the `*_root_range_raw` companions
 * explicitly declare raw-param/raw-return where their host contract is a
 * machine-word scalar.
 *
 * @noalloc discipline: the GC runs inside every allocation, so no function in
 * this module may allocate a TS heap object. No object/array/string literals,
 * no string concat, no try/catch, no closures; only integer arithmetic
 * (allocation-free for values <= 2^60), mem.*, and non-boxing FFI. Two
 * deliberate consequences:
 *   - `/` and `%` lower to runtime number math (doubles): every division here
 *     is made exact first (rem-subtract) so the result is integral and stays a
 *     tagged int (a fractional result would box a NUMBER — a reentrant alloc).
 *     Bitwise ops lower to 32-bit (ToInt32), so C's mask alignment
 *     `(v + a - 1) & ~(a - 1)` is replaced by the arithmetically identical
 *     remainder form (see ntsc_u64_div). Operands stay < 2^53 (addresses are
 *     < 2^48), so the double lane is exact.
 *   - FFI functions with pointer RETURNS box a foreign handle (an 8-byte heap
 *     allocation) — reentrant and, on a cold start (chunk mmap inside the
 *     first allocation), infinitely recursive. Chunk-grade memory therefore
 *     comes from the ntsc_gc_page_alloc/ntsc_gc_page_free asm shims, which
 *     return the pointer through an out-slot (mem.readUsize — no boxing).
 *     The shim bodies are per-platform: darwin posix_memalign(4096)/free
 *     (byte-identical to the D2-D4-proven path), android mmap/munmap — REQUIRED
 *     there, not just parity: bionic malloc-family pointers carry a top-byte
 *     TBI tag (0xB4...) that cannot round-trip the 61-bit tagged-int lane
 *     (lsl#3/asr#3 morphs 0xB4 into 0xF4 and free() aborts with "pointer tag
 *     truncated"), while mmap pages are untagged plain addresses < 2^48, which
 *     every kernel invariant (payload_min/max ordering, double-lane exactness)
 *     assumes. Page alignment (4096) and the never-zeroed-on-reuse property of
 *     the C allocator are preserved. Stack bounds come from the
 *     ntsc_gc_query_stack_bounds asm shim (per-platform: darwin pthread _np
 *     APIs, android pthread_getattr_np window) — void return, pointer arg, so
 *     it is allocation-free and safe to call INSIDE every collect. The kernel
 *     therefore allocates NOTHING itself, ever.
 *
 * All state lives in one raw control block (CB) allocated at init; the only TS
 * module global is g_gc (the CB base). Layout mirrors the C file's globals —
 * see the offset table below (spec §1.1, extended with cached symbol
 * addresses, the register-capture buffer and scratch).
 *
 * LAYOUT CONTRACT: the header/chunk/heap-object offsets and constants below
 * MUST stay identical to packages/ts-native-compiler/src/runtime/gc/constants.ts
 * (spec §0). They are re-declared here because this module is woven into
 * compiled programs and cannot import compiler-source modules.
 */
import { mem } from "native:mem";
import { foreign, abi } from "native:ffi";
import type { ptr } from "native:ffi";

// Este modulo compila no LANE RAW: todo `number` e uma palavra de maquina crua, sem
// tag. E o que permite guardar ENDERECO em variavel `number` — que numa palavra de
// 32 bits nao sobrevive a `(p << 3) | 1` (perde os 3 bits altos). Comparacoes de
// ordem sao SEM SINAL (endereco acima de 2^31 nao e negativo). Contrato completo em
// packages/ts-native-compiler/src/llvm/emitter/expr.ts (emitRawLaneBinary).
"use raw";

const c = foreign.lib("c");
// In-image asm shims (ts-native-asm builder) for chunk-grade raw memory: the
// pointer comes back through an out-slot (readUsize, no boxing) while an FFI
// pointer RETURN would allocate a foreign handle — see the header comment.
// Per-platform bodies: darwin posix_memalign(4096)/free; android mmap/munmap
// (bionic TBI heap tags cannot round-trip the tagged-int lane — see header).
// page_alloc writes the page-aligned address (or 0 on failure) into buf;
// page_free takes the address AND its byte size (munmap needs it; darwin free
// ignores it). size is address-width, so it is declared ptr<"void"> (usize
// would marshal 32-bit and truncate).
const ntsc_gc_page_alloc = c.fn<(buf: ptr<"void">, size: ptr<"void">) => void>("ntsc_gc_page_alloc");
const ntsc_gc_page_free = c.fn<(p: ptr<"void">, size: ptr<"void">) => void>("ntsc_gc_page_free");
// In-image asm shim (ts-native-asm builder): spills callee-saved registers +
// sp into buf (104 bytes on arm64, 56 on x86_64; buf is 112 with pad). Void
// return, pointer arg — allocation-free. Replaces the C's setjmp.
const ntsc_gc_capture_registers = c.fn<(buf: ptr<"void">) => void>("ntsc_gc_capture_registers");
// In-image asm shim (ts-native-asm builder), per-platform: writes the stack
// scan window as two u64 words into buf — [stack_high @0, stack_size @8], with
// stack_low = stack_high - stack_size. darwin: the whole thread stack via
// pthread_self + pthread_get_stackaddr_np/_stacksize_np (macOS-only _np API —
// the reason this lives in a per-platform shim: bionic does not have it).
// android: the C GC's conservative fixed window — [sp at query time,
// min(sp + 64KB, real stack top)] with the real bounds from
// pthread_getattr_np/pthread_attr_getstack, plus a small low-side slack so the
// register snapshot's captured sp stays in range. Writes [0, 0] on failure
// (the kernel then skips the stack scan). Void return, pointer arg —
// allocation-free, so it is called fresh on EVERY collect (required on
// android, where the window follows the current sp; on darwin the values are
// the constant thread bounds, matching the C's per-collect pthread queries).
const ntsc_gc_query_stack_bounds = c.fn<(buf: ptr<"void">) => void>("ntsc_gc_query_stack_bounds");
// In-image asm shim: clock_gettime(CLOCK_REALTIME, buf). Keeping the libc call
// behind a GC-specific symbol avoids duplicate generated FFI wrappers when the
// separately woven timer kernel also binds clock_gettime.
const ntsc_gc_clock_gettime = c.fn<(buf: ptr<"void">) => void>("ntsc_gc_clock_gettime");

// --- Frozen layout constants (spec §0 — MUST match ../gc/constants.ts) ---
// NtscAllocationHeader: 56 bytes (the Android C layout); payload = header + 56.
// The macOS C carried an extra stored `payload` pointer + 16 bytes of reserved
// padding (80 bytes); both are dropped here — `payload` is always exactly
// `header + HEADER_SIZE`, and the reserved words were dead while
// NTSC_GC_DEFERRED_FREE = 0. This makes the self-hosted GC match Android C's
// footprint and beat the old macOS C by 24 bytes/allocation.
const HEADER_SIZE = 56;
const HDR_OFF_MAGIC = 0; // u64 (written/compared as two u32 halves, see below)
const HDR_OFF_SIZE = 8; // u64 requested bytes
const HDR_OFF_ALLOCATION_SIZE = 16; // u64 header+payload+guard, 16-aligned
const HDR_OFF_KIND = 24; // u32
const HDR_OFF_MARKED = 28; // u32
const HDR_OFF_CHUNK = 32;
const HDR_OFF_NEXT = 40;
const HDR_OFF_PREV = 48;
// payload is not stored — it is always `header + HEADER_SIZE`.

// NtscAllocationChunk: 48 bytes; first header at chunk + 48 (= align16(48)).
const CHUNK_STRUCT_SIZE = 48;
const CHUNK_OFF_NEXT = 0;
const CHUNK_OFF_PREV = 8;
const CHUNK_OFF_CAPACITY = 16;
const CHUNK_OFF_USED = 24;
const CHUNK_OFF_LIVE_ALLOCATIONS = 32;
const CHUNK_OFF_LIVE_BYTES = 40;
const CHUNK_DATA_OFFSET = 48;

const ALLOC_KIND_HEAP = 1;
const ALLOC_KIND_RAW = 2;

const HEAP_KIND_OBJECT = 1;
// Word at descriptor - 16 of a descriptor built by features/objects/runtime/expando.ts
// (an object's own, for a key added after creation). Keep equal to __NTSC_EXPANDO_MAGIC.
const EXPANDO_DESCRIPTOR_MAGIC = 87395438548312;
const HEAP_KIND_ARRAY = 2;
const HEAP_KIND_FUNCTION = 3;
const HEAP_KIND_ERROR = 4;
const HEAP_KIND_STRING = 5;
const HEAP_KIND_NUMBER = 6;
const HEAP_KIND_ASYNC_FRAME = 7;
const HEAP_KIND_FOREIGN_HANDLE = 8;
// FFI-boxing-only kinds 9 (I64) / 10 (U64) are leaves — fall-through, like the
// C's final else-if chain.

const VALUE_TAG_MASK = 0x7;

// NTSC_GC_MAGIC = 0x6e74736367637631 needs 63 bits — not representable as an
// f64 number literal nor as a 61-bit tagged int, so it cannot round-trip
// through mem.writeUsize. It is written and compared as two exact u32 halves
// (little-endian: low half at header+0, high half at header+4), byte-identical
// to the C's single 64-bit store/compare. The sweep clears it with one 64-bit
// zero store (0 is representable), matching `header->magic = 0`.
const MAGIC_LOW32 = 0x67637631;
const MAGIC_HIGH32 = 0x6e747363;

// 32 KiB, nao 256 KiB. Um chunk e retido INTEIRO enquanto qualquer objeto dentro
// dele estiver vivo (nao ha compactacao), entao o tamanho do chunk e o quantum de
// desperdicio por pinning — e o desperdicio era enorme: no host macOS o pico de
// RSS batia 25x a heap viva (609 MiB de pico para ~25 MiB vivos).
//
// Varredura no host (flow memory-navigation, heap viva estavel em ~25 MiB):
//   256 KiB -> pico 609 MiB (25,1x)      32 KiB -> pico 270 MiB (10,7x)
//    16 KiB -> pico 196 MiB ( 7,8x)       8 KiB -> pico 132 MiB ( 5,3x)
//     4 KiB -> pico  97 MiB ( 3,8x)
// O tempo que subia junto (2,33x em 16 KiB) NAO era varredura: era enxurrada de
// mmap/munmap, porque o freelist de 64 chunks passou a cachear 1 MiB em vez de
// 16 MiB. Recompondo os mesmos ~16 MiB (CHUNK_FREELIST_CAP proporcional) o tempo
// volta para +15%.
//
// A escolha de 32 KiB e do DEVICE, nao do host. Medido no P2 (PB3T248Q77189),
// rajada de 20 teclas apos start limpo:
//   256 KiB: arena 108,8 MB | RSS 214,3 MB | quadro p90 22,8 ms
//    32 KiB: arena  67,1 MB | RSS 172,2 MB | quadro p90 22,4 ms  <- sem custo
//    16 KiB: arena  60,8 MB | RSS 158,9 MB | quadro p90 36,0 ms  <- +58% de p90
// 16 KiB entrega 6 MB a mais de arena cobrando 58% no p90 de quadro; num terminal
// de pagamento isso e caro demais pelo que rende. 8 KiB nem entra: quebra
// app macOS ao desenhar o quadro de forma intermitente.
const CHUNK_BYTES = 32768; // 32 KiB
// Marcapasso pela via do ALOCADOR (ntsc_alloc). Os dois numeros tem papeis
// diferentes e e isso que faz a combinacao funcionar:
//
// INITIAL e o unico coletor que existe durante o STARTUP — init de modulo,
// primeira cena e primeiro layout rodam antes do primeiro quadro, e portanto
// antes de ntsc_gc_collect_auto_frame existir como opcao. Herdado em 256 MiB, ele
// nunca disparava e o pico de arena do startup ficava marcado para o resto da
// sessao (medido no P2: 67 MB de arena com 9 MB vivos). Em 16 MiB o startup e
// podado enquanto acontece.
//
// INTERVAL fica ALTO de proposito: depois da primeira coleta o proximo limiar vira
// live + 192 MiB, ou seja esta via adormece e o marcapasso de fronteira de quadro
// (com seu gate de ociosidade) assume. Sem isso a via do alocador continua
// disparando durante a digitacao e a coleta cai no meio do quadro — medido no P2:
// p90 de 34 ms e pico de 245 ms, contra 32/36 ms com ela dormente.
const AUTO_GC_INITIAL_LIVE_BYTES = 268435456; // 256 MiB
const AUTO_GC_INTERVAL_BYTES = 201326592; // 192 MiB
const COOPERATIVE_VALVE_BYTES = 134217728; // 128 MiB
// Marcapasso de STARTUP: enquanto nao houve nenhuma fronteira de quadro, a via do
// alocador coleta a cada 16 MiB vivos. E a unica janela em que ela deve agir —
// depois disso o coletor de fronteira de quadro assume, com seu gate de
// ociosidade, e deixar a via do alocador acordada so faz a coleta cair no meio da
// digitacao (medido no P2: p90 34 ms / pico 245 ms acordada, contra 26/27 ms
// dormente).
const AUTO_GC_STARTUP_LIVE_BYTES = 16777216; // 16 MiB — primeira poda
const AUTO_GC_STARTUP_INTERVAL_BYTES = 12582912; // 12 MiB — passo entre podas
// The first frame caps the inherited startup schedule. Later frames use the
// post-collection live set plus the frame interval, with an independent churn
// trigger on every frame. Shared by Darwin and Android.
const AUTO_GC_FRAME_LIVE_BYTES = 25165824; // 24 MiB
// P3 (plano doc 07): o CHURN e o gatilho dominante do pacing por frame (o
// INTERVAL raramente decide). 24MiB dava pausas de ~51ms de sweep por ciclo;
// 12MiB corta a fatia pela metade (medido: max <35ms) com o mesmo trabalho
// total distribuido em ~2x ciclos.
const AUTO_GC_FRAME_CHURN_BYTES = 12582912; // 12 MiB
const AUTO_GC_FRAME_INITIAL_LIVE_BYTES = 67108864; // 64 MiB
// P3 (plano perf doc 07): 32MiB dava pausas de ~65ms por ciclo no pacing por
// frame do darwin; 16MiB corta a fatia varrida pela metade (medido: max <50ms)
// ao custo de ~2x mais ciclos com o mesmo trabalho total. Vale p/ Android
// tambem (mesmo pacing) — validado no emulador.
const AUTO_GC_FRAME_INTERVAL_BYTES = 16777216; // 16 MiB
const ALLOC_GUARD_BYTES = 0; // D0: guard-free (Android-aligned)
const CHUNK_FREELIST_CAP = 512; // B4 — ~16 MiB cacheados (64 chunks de 256 KiB antes)
const MAX_ROOT_RANGES = 16; // B5
// Dead toggles retained for rollback documentation only (spec §0): the
// NTSC_GC_DEFERRED_FREE=1 two-phase sweep and NTSC_GC_FUNCTIONS_ARE_ROOTS=1
// blanket closure pin are compiled out of the C and omitted here; see
// constants.ts and the C file history for their bodies.

// C: g_ntsc_payload_min = UINTPTR_MAX. No lane raw o literal `-1` materializa
// todos os bits da palavra (0xFFFF...), que SEM SINAL e maior que qualquer endereco —
// exatamente o UINTPTR_MAX do C. (A versao taggeada usava 2^59 por nao caber 2^64-1
// nos 61 bits; em 32 bits nem 2^59 caberia.) Tambem serve de UINT64_MAX no clamp de
// overflow do auto-GC, onde `SENTINEL - live` continua enorme sem sinal.
const PAYLOAD_MIN_SENTINEL = -1;

// --- Control block layout (single page-shim block, zero-filled) ---
// 0..112: the C file's scalar globals, in spec §1.1 order.
const OFF_ALLOCATIONS_HEAD = 0; // g_ntsc_allocations
const OFF_CHUNKS_HEAD = 8; // g_ntsc_chunks
const OFF_CURRENT_CHUNK = 16; // g_ntsc_current_chunk
const OFF_PAGES_PTR = 24; // tabela pagina->chunk (own raw allocation; era o registro ordenado)
const OFF_PAGES_CAPACITY = 32; // capacidade da tabela, em entradas (potencia de 2)
const OFF_PAGES_COUNT = 40; // entradas ocupadas (uma por pagina de 4 KiB de cada chunk vivo)
const OFF_PAYLOAD_MIN = 48; // g_ntsc_payload_min (init PAYLOAD_MIN_SENTINEL)
const OFF_PAYLOAD_MAX = 56; // g_ntsc_payload_max (init 0)
const OFF_NEXT_AUTO_GC_LIVE_BYTES = 64; // init AUTO_GC_INITIAL_LIVE_BYTES
const OFF_GC_RUNNING = 72;
const OFF_CONSERVATIVE_LOOKUP = 80;
const OFF_CHUNK_FREELIST_HEAD = 88;
const OFF_CHUNK_FREELIST_COUNT = 96;
const OFF_ROOT_RANGE_COUNT = 104;
// 112..368: g_ntsc_root_ranges inline — 16 entries x {start@0, bytes@8}. Kept
// in the CB (not a TS array) so register/unregister stay allocation-free.
const OFF_ROOT_RANGES = 112;
// 368..480: register-capture buffer for ntsc_gc_capture_registers (arm64
// writes 104 bytes, x86_64 56; tail stays zero from init — benign when
// scanned).
const OFF_CAPTURE_BUF = 368;
const CAPTURE_BUF_BYTES = 112;
// 480..560: cached addresses of the 10 dlsym-visible BSS counters (spec §3
// option b). Every bump is mem.writeUsize(addr, mem.readUsize(addr) + delta).
const OFF_CTR_SNAPSHOT_ALLOCATIONS = 480;
const OFF_CTR_SNAPSHOT_BYTES = 488;
const OFF_CTR_SNAPSHOT_HEAP_ALLOCATIONS = 496;
const OFF_CTR_SNAPSHOT_HEAP_BYTES = 504;
const OFF_CTR_SNAPSHOT_RAW_ALLOCATIONS = 512;
const OFF_CTR_SNAPSHOT_RAW_BYTES = 520;
const OFF_CTR_SNAPSHOT_LIVE_ALLOCATIONS = 528;
const OFF_CTR_SNAPSHOT_LIVE_BYTES = 536;
const OFF_CTR_GC_CYCLES = 544;
const OFF_CTR_GC_COLLECTED_BYTES = 552;
// 560..608: cached gc-roots markers, capture-shim address, stack bounds.
const OFF_ROOTS_START_ADDR = 560;
const OFF_ROOTS_END_ADDR = 568;
const OFF_CAPTURE_SHIM_ADDR = 576; // cached per spec; calls go via the FFI fn
// 584/592: out-buffer of ntsc_gc_query_stack_bounds — refreshed on every
// collect (see the shim comment above), no longer cached at init.
const OFF_STACK_HIGH = 584;
const OFF_STACK_SIZE = 592;
// 600: page-alloc out-slot scratch (never used reentrantly: the alloc path
// is single-threaded and nothing between write and read can allocate).
const OFF_MEMALIGN_OUT = 600;
// 608: bytes allocated since the last collect (allocation_size accounting) —
// the Android finish_frame churn trigger (C: g_ntsc_bytes_allocated_since_gc).
const OFF_BYTES_SINCE_GC = 608;
// 0 ate o renderer bater a primeira fronteira de quadro; ver o marcapasso de
// startup em ntsc_alloc_tracked.
const OFF_FRAME_PACING_ACTIVE = 696;
// Profundidade da marcacao. A marcacao e RECURSIVA (mark_value -> mark_allocation
// -> mark_slots -> mark_value): a profundidade nao e a da arvore visual, e a do
// GRAFO DE OBJETOS, e cresce com a heap. Um terminal ligado o dia todo acumula
// grafo, entao isso e candidato a causa do estouro de pilha registrado no P2 —
// medir antes de teorizar.
// Last completed collection telemetry. Phase duration is wall-clock
// microseconds; work counters make host/device measurements comparable even
// when clock resolution differs. The timespec scratch accepts both the 64-bit
// layout ({i64 sec, i64 nsec}) and ARMv7's 32-bit layout ({i32 sec, i32 nsec}).
const OFF_CLOCK_TIMESPEC = 720; // 16 bytes
const OFF_CLOCK_START_SEC = 736;
const OFF_CLOCK_START_NSEC = 744;
const OFF_PHASE_MARK_US = 752;
const OFF_PHASE_SWEEP_US = 760;
const OFF_PHASE_RELEASE_US = 768;
const OFF_PHASE_REBUILD_US = 776;
const OFF_WORK_ROOT_WORDS = 784;
const OFF_WORK_MARK_VALUES = 792;
const OFF_WORK_MARKED_ALLOCATIONS = 800;
const OFF_WORK_MARK_SLOTS = 808;
const OFF_WORK_SWEEP_HEADERS = 816;
const OFF_WORK_DEAD_HEADERS = 824;
const OFF_WORK_RELEASE_CHUNKS = 832;
const OFF_WORK_RELEASED_CHUNKS = 840;
const OFF_WORK_REBUILD_CHUNKS = 848;
const OFF_WORK_REBUILD_HEADERS = 856;
// Cooperative collection state. The allocator may request a cycle, but only
// ntsc_gc_step (or the synchronous ntsc_gc_collect drain) starts marking. Mark
// stays atomic; the remaining phases retain cursors and advance by work units.
const OFF_COOPERATIVE = 864;
const OFF_INCREMENTAL_PHASE = 872;
const OFF_STEP_RUNNING = 880;
const OFF_SWEEP_CURSOR = 888;
const OFF_CYCLE_COLLECTED = 896;
const OFF_RELEASE_CURSOR = 904;
const OFF_REBUILD_CHUNK = 912;
const OFF_REBUILD_CURSOR = 920;
const OFF_REBUILD_USED_LIMIT = 928;
const OFF_REBUILD_RUN_HEADER = 936;
const OFF_REBUILD_RUN_SPAN = 944;
const OFF_CHURN_AT_MARK = 952;
const OFF_CYCLE_SCHEDULE_KIND = 960;
const OFF_WATCH_TABLE = 968;
const OFF_WATCH_COUNT = 976;
const OFF_WATCH_DEAD = 984;
const OFF_WATCH_CAPACITY = 992;
// The mark is a loop over a list of ranges of words still to read, so it stops anywhere: { address, words } each, the last one first.
// An object is marked when its word is this cycle's number, so a mark that is given up needs nothing undone and a sweep writes nothing on
// what stays.
const OFF_MARK_LIST = 1000;
const OFF_MARK_TOP = 1008; // bytes in use
const OFF_MARK_CAPACITY = 1016; // bytes
const OFF_MARK_CYCLE = 1024;
const OFF_MARK_ENTRIES = 1032; // what _ntsc_host_entries said after the last piece
const OFF_HOST_ENTRIES_ADDR = 1040;
const OFF_EXPANDO_DEAD = 1048; // own descriptors of the objects that died, linked by the word of their magic
const OFF_EXPANDO_ASKED = 1056; // 1 once the runtime that builds them asked for the list
// The free blocks (see ntsc_free_list_take). They are here because the allocator cannot allocate.
const OFF_FREE_TOP = 1064; // every list from this one on is empty
const OFF_FREE_GAP = 1072; // the free block that small requests are cut from; it is in no list
const OFF_FREE_LIST_HEADS = 1080; // one per ntsc_free_class_index
const CB_SIZE = 1640;
const MARK_LIST_INITIAL_BYTES = 65536;
const MARK_CYCLE_LAST = 0x7fffffff;
// What an object costs over its words, in words: a mark reads its header, which is seldom in the cache.
const MARK_OBJECT_WORK = 8;
const WATCH_INITIAL_BYTES = 65536;

const GC_PHASE_IDLE = 0;
const GC_PHASE_MARK_PENDING = 1;
const GC_PHASE_SWEEP = 2;
const GC_PHASE_RELEASE = 3;
const GC_PHASE_REBUILD = 4;
const GC_PHASE_MARK = 5;

const GC_STEP_IDLE = 0;
const GC_STEP_PENDING = 1;
const GC_STEP_COMPLETE = 2;

const GC_SCHEDULE_NONE = 0;
const GC_SCHEDULE_STARTUP = 1;
const GC_SCHEDULE_AUTO = 2;
const GC_SCHEDULE_FRAME = 3;

// Only TS module global: the CB base, written once on the main thread.
let g_gc: number = 0;

// --- Allocation-free integer helpers ---

// Exact unsigned division: `/` alone would box a NUMBER for a fractional
// result (reentrant alloc); subtracting the remainder first keeps both ops in
// the integral tagged lane. Matches C integer division for value >= 0.
function ntsc_u64_div(value: number, divisor: number): number {
  return (value - (value % divisor)) / divisor;
}

// `alignment` is a power of two. In a raw module `&` works on the whole word.
function ntsc_align_u64(value: number, alignment: number): number {
  return (value + alignment - 1) & (0 - alignment);
}

function ntsc_gc_clock_read(cb: number, outSecOff: number, outNsecOff: number): void {
  const ts = cb + OFF_CLOCK_TIMESPEC;
  mem.fill(ts, 0, 16);
  ntsc_gc_clock_gettime(ts);
  const sec = mem.readU32(ts, 0);
  // LP64: nsec@8. ARMv7 libc: nsec@4. The unused word is zero because the
  // scratch is cleared first; when nsec itself is exactly zero either layout
  // produces the same value.
  const nsecAt8 = mem.readU32(ts, 8);
  const nsec = nsecAt8 !== 0 ? nsecAt8 : mem.readU32(ts, 4);
  mem.writeUsize(cb, outSecOff, sec);
  mem.writeUsize(cb, outNsecOff, nsec);
}

function ntsc_gc_phase_clock_begin(cb: number): void {
  ntsc_gc_clock_read(cb, OFF_CLOCK_START_SEC, OFF_CLOCK_START_NSEC);
}

function ntsc_gc_phase_clock_end_us(cb: number): number {
  const startSec = mem.readUsize(cb, OFF_CLOCK_START_SEC);
  const startNsec = mem.readUsize(cb, OFF_CLOCK_START_NSEC);
  ntsc_gc_clock_read(cb, OFF_CLOCK_START_SEC, OFF_CLOCK_START_NSEC);
  const endSec = mem.readUsize(cb, OFF_CLOCK_START_SEC);
  const endNsec = mem.readUsize(cb, OFF_CLOCK_START_NSEC);
  if (endSec < startSec) return 0;
  let secDelta = endSec - startSec;
  let nsecDelta = 0;
  if (endNsec >= startNsec) {
    nsecDelta = endNsec - startNsec;
  } else {
    if (secDelta === 0) return 0;
    secDelta = secDelta - 1;
    nsecDelta = 1000000000 - startNsec + endNsec;
  }
  // A collection phase longer than one hour indicates a clock adjustment or
  // corrupted telemetry; return 0 instead of overflowing ARMv7's raw word.
  if (secDelta > 3600) return 0;
  return secDelta * 1000000 + ntsc_u64_div(nsecDelta, 1000);
}

function ntsc_gc_reset_last_telemetry(cb: number): void {
  let off = OFF_PHASE_MARK_US;
  while (off <= OFF_WORK_REBUILD_HEADERS) {
    mem.writeUsize(cb, off, 0);
    off = off + 8;
  }
}

// Page-alloc wrapper: returns the raw page-aligned address (tagged int) or 0.
// The out-slot is raw memory owned by the caller (CB scratch, or the bootstrap
// slot during init). The shim zeroes/writes the slot itself; the pre-zero here
// only guards a shim that bails before its first store.
function ntsc_raw_alloc(outSlot: number, size: number): number {
  mem.writeUsize(outSlot, 0, 0);
  ntsc_gc_page_alloc(outSlot, size);
  return mem.readUsize(outSlot, 0);
}

// --- dlsym-visible counters (BSS symbols emitted by the asm builder) ---
function ntsc_counter_read(cb: number, slotOff: number): number {
  return mem.readUsize(mem.readUsize(cb, slotOff), 0);
}
function ntsc_counter_add(cb: number, slotOff: number, delta: number): void {
  const addr = mem.readUsize(cb, slotOff);
  mem.writeUsize(addr, 0, mem.readUsize(addr, 0) + delta);
}

// --- Header primitives ---

// C: ntsc_allocation_payload(header) — the payload immediately follows the
// header (no stored pointer; it is always `header + HEADER_SIZE`).
function ntsc_allocation_payload(header: number): number {
  return header + HEADER_SIZE;
}

// header->magic == NTSC_GC_MAGIC as two exact u32 half-compares (see MAGIC
// comment). 1/0.
function ntsc_header_magic_ok(header: number): number {
  if (mem.readU32(header, HDR_OFF_MAGIC) !== MAGIC_LOW32) return 0;
  if (mem.readU32(header, HDR_OFF_MAGIC + 4) !== MAGIC_HIGH32) return 0;
  return 1;
}

// --- Tabela pagina -> chunk (O(1)) ---
//
// Antes era um vetor de chunks ordenado por endereco com busca binaria (~10 passos
// por ponteiro): `ntsc_find_chunk` aparecia com 21-29% das amostras e o UNICO chamador
// e a marcacao do GC (ntsc_allocation_lookup <- mark_value/mark_allocation), nao o
// acesso a array/propriedade. Todo chunk comeca em endereco alinhado a pagina (4096:
// posix_memalign no darwin, mmap no android) e tem capacidade multipla de 4096, entao
// cada pagina de 4 KiB pertence a no maximo UM chunk. A tabela e de enderecamento
// aberto com sondagem linear: chave = endereco >> 12 (0 = vazio; a pagina 0 nunca
// pertence ao heap), valor = chunk. Carga maxima 1/2. Regioes mmap distantes por um
// multiplo da capacidade colidem. Espalhar paginas vizinhas evita cadeias longas
// tanto na busca quanto ao fechar buracos na remocao. O fator impar permuta os
// indices da tabela (potencia de dois). Manter inline no laco de mark_slots.
// Entrada: 16 bytes {pagina @0, chunk @8}. A tabela e alocacao crua propria (como o
// vetor que ela substitui); crescer reconstroi a partir da lista encadeada de chunks.
const PAGE_SHIFT = 12;
const PAGE_MULTIPLIER = 40503;
const PAGES_MIN_ENTRIES = 1024;

function ntsc_pages_insert_pages(table: number, mask: number, chunk: number): number {
  const first = chunk >>> PAGE_SHIFT;
  const pages = mem.readUsize(chunk, CHUNK_OFF_CAPACITY) >>> PAGE_SHIFT;
  let page = first;
  const end = first + pages;
  while (page < end) {
    let slot = (page * PAGE_MULTIPLIER) & mask;
    while (mem.readUsize(table, slot << 4) !== 0) slot = (slot + 1) & mask;
    mem.writeUsize(table, slot << 4, page);
    mem.writeUsize(table, (slot << 4) + 8, chunk);
    page = page + 1;
  }
  return pages;
}

// Reconstroi a tabela com `capacity` entradas a partir dos chunks ja encadeados.
// 0 se faltar memoria (a tabela antiga fica intacta).
function ntsc_pages_rebuild(cb: number, capacity: number): number {
  const next = ntsc_raw_alloc(cb + OFF_MEMALIGN_OUT, capacity << 4);
  if (next === 0) return 0;
  mem.fill(next, 0, capacity << 4);
  const mask = capacity - 1;
  let count = 0;
  let chunk = mem.readUsize(cb, OFF_CHUNKS_HEAD);
  while (chunk !== 0) {
    count = count + ntsc_pages_insert_pages(next, mask, chunk);
    chunk = mem.readUsize(chunk, CHUNK_OFF_NEXT);
  }
  const previous = mem.readUsize(cb, OFF_PAGES_PTR);
  const previous_capacity = mem.readUsize(cb, OFF_PAGES_CAPACITY);
  mem.writeUsize(cb, OFF_PAGES_PTR, next);
  mem.writeUsize(cb, OFF_PAGES_CAPACITY, capacity);
  mem.writeUsize(cb, OFF_PAGES_COUNT, count);
  if (previous !== 0) ntsc_gc_page_free(previous, previous_capacity << 4);
  return 1;
}

// Registra as paginas de um chunk AINDA NAO encadeado em OFF_CHUNKS_HEAD (a
// reconstrucao le a lista). 1 se registrou, 0 por falta de memoria.
function ntsc_pages_insert_chunk(cb: number, chunk: number): number {
  const needed = mem.readUsize(cb, OFF_PAGES_COUNT) + (mem.readUsize(chunk, CHUNK_OFF_CAPACITY) >>> PAGE_SHIFT);
  let capacity = mem.readUsize(cb, OFF_PAGES_CAPACITY);
  if (capacity === 0 || needed * 2 > capacity) {
    let next_capacity = capacity === 0 ? PAGES_MIN_ENTRIES : capacity;
    while (needed * 2 > next_capacity) next_capacity = next_capacity * 2;
    if (ntsc_pages_rebuild(cb, next_capacity) === 0) return 0;
    capacity = next_capacity;
  }
  const added = ntsc_pages_insert_pages(mem.readUsize(cb, OFF_PAGES_PTR), capacity - 1, chunk);
  mem.writeUsize(cb, OFF_PAGES_COUNT, mem.readUsize(cb, OFF_PAGES_COUNT) + added);
  return 1;
}

// Remove as paginas de um chunk (sondagem linear exige apagar com deslocamento
// para tras, sem lapides: cada entrada seguinte do mesmo cacho volta ao seu lugar
// se a posicao vaga estiver entre a casa dela e onde ela esta).
function ntsc_pages_remove_chunk(cb: number, chunk: number): void {
  const table = mem.readUsize(cb, OFF_PAGES_PTR);
  if (table === 0) return;
  const mask = mem.readUsize(cb, OFF_PAGES_CAPACITY) - 1;
  const first = chunk >>> PAGE_SHIFT;
  const pages = mem.readUsize(chunk, CHUNK_OFF_CAPACITY) >>> PAGE_SHIFT;
  let page = first;
  const end = first + pages;
  let removed = 0;
  while (page < end) {
    let hole = (page * PAGE_MULTIPLIER) & mask;
    let key = mem.readUsize(table, hole << 4);
    while (key !== 0 && key !== page) {
      hole = (hole + 1) & mask;
      key = mem.readUsize(table, hole << 4);
    }
    if (key === page) {
      let probe = (hole + 1) & mask;
      let probe_key = mem.readUsize(table, probe << 4);
      while (probe_key !== 0) {
        const home = (probe_key * PAGE_MULTIPLIER) & mask;
        // A entrada em `probe` pode ocupar `hole` se `home` NAO esta em (hole, probe] (ciclico).
        let stays = 0;
        if (hole <= probe) {
          if (home > hole && home <= probe) stays = 1;
        } else if (home > hole || home <= probe) {
          stays = 1;
        }
        if (stays === 0) {
          mem.writeUsize(table, hole << 4, probe_key);
          mem.writeUsize(table, (hole << 4) + 8, mem.readUsize(table, (probe << 4) + 8));
          hole = probe;
        }
        probe = (probe + 1) & mask;
        probe_key = mem.readUsize(table, probe << 4);
      }
      mem.writeUsize(table, hole << 4, 0);
      mem.writeUsize(table, (hole << 4) + 8, 0);
      removed = removed + 1;
    }
    page = page + 1;
  }
  mem.writeUsize(cb, OFF_PAGES_COUNT, mem.readUsize(cb, OFF_PAGES_COUNT) - removed);
}

// --- Containment / header recovery (C L259-307) ---

// Chunk que contem `payload`, ou 0. O(1): uma sondagem na tabela de paginas.
function ntsc_find_chunk(cb: number, payload: number): number {
  const table = mem.readUsize(cb, OFF_PAGES_PTR);
  if (table === 0) return 0;
  const mask = mem.readUsize(cb, OFF_PAGES_CAPACITY) - 1;
  const page = payload >>> PAGE_SHIFT;
  let slot = (page * PAGE_MULTIPLIER) & mask;
  let key = mem.readUsize(table, slot << 4);
  while (key !== 0) {
    if (key === page) return mem.readUsize(table, (slot << 4) + 8);
    slot = (slot + 1) & mask;
    key = mem.readUsize(table, slot << 4);
  }
  return 0;
}

function ntsc_allocation_lookup(cb: number, payload: number): number {
  if (payload < mem.readUsize(cb, OFF_PAYLOAD_MIN)) return 0;
  if (payload > mem.readUsize(cb, OFF_PAYLOAD_MAX)) return 0;
  const chunk = ntsc_find_chunk(cb, payload);
  if (chunk === 0) return 0;
  const chunk_data_start = chunk + CHUNK_DATA_OFFSET;

  if (mem.readUsize(cb, OFF_CONSERVATIVE_LOOKUP) === 0) {
    // Every payload is exactly `header + HEADER_SIZE`; recover the header
    // directly. Freed headers carry magic == 0 (cleared on sweep), so stale
    // payloads resolve to 0.
    if (payload < chunk_data_start + HEADER_SIZE) return 0;
    const header = payload - HEADER_SIZE;
    if (ntsc_header_magic_ok(header) === 0) return 0;
    // No stored payload field to cross-check: header recovery is exact
    // (payload == header + HEADER_SIZE) and magic is the authoritative validator.
    return header;
  }

  // Conservative mode: the pointer may target the interior of an object, so
  // walk the chunk's live headers. Freed headers keep allocation_size, so we
  // advance past them even though their magic is cleared.
  let cursor = CHUNK_DATA_OFFSET;
  const used = mem.readUsize(chunk, CHUNK_OFF_USED);
  while (cursor + HEADER_SIZE <= used) {
    const current = chunk + cursor;
    const allocation_size = mem.readUsize(current, HDR_OFF_ALLOCATION_SIZE);
    if (allocation_size === 0) break;
    if (ntsc_header_magic_ok(current) !== 0) {
      const start = ntsc_allocation_payload(current);
      const end = start + allocation_size;
      if (payload >= start && payload < end) return current;
    }
    cursor = cursor + allocation_size;
  }
  return 0;
}

// C L310-315. Takes the payload address as a tagged int; returns tagged 1/0.
// Pre-init there are no tracked allocations, so g_gc === 0 short-circuits to 0
// (the C reads its zero-initialized statics to the same effect).
@abi("value", "raw-return")
function ntsc_is_heap_payload(payload: number): number {
  if (g_gc === 0) return 0;
  const cb = g_gc;
  if (payload === 0 || (payload & VALUE_TAG_MASK) !== 0) return 0;
  const header = ntsc_allocation_lookup(cb, payload);
  if (header === 0) return 0;
  return mem.readU32(header, HDR_OFF_KIND) === ALLOC_KIND_HEAP ? 1 : 0;
}

// --- Chunk management (C L318-373) ---

function ntsc_allocate_chunk(cb: number, min_bytes: number): number {
  let capacity = CHUNK_BYTES;
  if (capacity < min_bytes + CHUNK_STRUCT_SIZE) {
    capacity = ntsc_align_u64(min_bytes + CHUNK_STRUCT_SIZE, 4096);
  }

  let chunk = 0;
  // B4: reuse a retained default-capacity chunk when the request fits one,
  // avoiding a fresh allocation. Oversized requests always allocate fresh.
  if (capacity === CHUNK_BYTES && mem.readUsize(cb, OFF_CHUNK_FREELIST_HEAD) !== 0) {
    chunk = mem.readUsize(cb, OFF_CHUNK_FREELIST_HEAD);
    mem.writeUsize(cb, OFF_CHUNK_FREELIST_HEAD, mem.readUsize(chunk, CHUNK_OFF_NEXT));
    mem.writeUsize(cb, OFF_CHUNK_FREELIST_COUNT, mem.readUsize(cb, OFF_CHUNK_FREELIST_COUNT) - 1);
  } else {
    // C: mmap(PROT_READ|PROT_WRITE, MAP_PRIVATE|MAP_ANONYMOUS). The page shim
    // is the non-boxing equivalent — see header. The chunk is NOT guaranteed
    // zeroed; like the C's freelist reuse, nothing in the GC reads beyond
    // `used`, and payload contents are the caller's to initialize.
    const memory = ntsc_raw_alloc(cb + OFF_MEMALIGN_OUT, capacity);
    if (memory === 0) return 0;
    chunk = memory;
    mem.writeUsize(chunk, CHUNK_OFF_CAPACITY, capacity);
  }

  mem.writeUsize(chunk, CHUNK_OFF_USED, ntsc_align_u64(CHUNK_STRUCT_SIZE, 16));
  mem.writeUsize(chunk, CHUNK_OFF_LIVE_ALLOCATIONS, 0);
  mem.writeUsize(chunk, CHUNK_OFF_LIVE_BYTES, 0);
  // Registra as paginas ANTES de encadear: a reconstrucao da tabela le a lista.
  if (ntsc_pages_insert_chunk(cb, chunk) === 0) {
    ntsc_gc_page_free(chunk, mem.readUsize(chunk, CHUNK_OFF_CAPACITY));
    return 0;
  }
  const head = mem.readUsize(cb, OFF_CHUNKS_HEAD);
  mem.writeUsize(chunk, CHUNK_OFF_NEXT, head);
  mem.writeUsize(chunk, CHUNK_OFF_PREV, 0);
  if (head !== 0) mem.writeUsize(head, CHUNK_OFF_PREV, chunk);
  mem.writeUsize(cb, OFF_CHUNKS_HEAD, chunk);
  return chunk;
}

// --- Reuso de blocos mortos dentro do chunk (free lists por classe) ---
//
// O alocador era bump puro com recuperacao apenas de CHUNK INTEIRO: liberar um
// objeto NAO devolvia seus bytes para reuso — o espaco so voltava quando TODOS
// os objetos daquele chunk morriam. Medido no P2: 9,3 MiB vivos ocupando 62 MB
// de arena. As listas abaixo devolvem esse espaco sem mover objeto nenhum
// (compactar exigiria GC que move, e nada aqui pode invalidar um ponteiro).
//
// As listas sao RECONSTRUIDAS do zero a cada coleta. O rebuild pode atravessar
// varios steps, mas o allocator nao as consome ate a publicacao completa. E o
// que garante que nenhuma entrada aponte para chunk ja devolvido ao SO: a
// reconstrucao roda DEPOIS da fase release, entao so blocos de chunks vivos
// entram. Entre coletas so entra nelas o que saiu delas: o que sobra do bloco corrente quando ele e trocado.
//
// A varredura linear que a reconstrucao usa nao e nova: ntsc_allocation_lookup
// ja andava bloco a bloco por allocation_size no modo conservador. Blocos mortos
// preservam allocation_size e zeram o magic, que e exatamente o que distingue
// morto de vivo aqui.
// Up to FREE_EXACT_BYTES there is a list for each size, so its first block fits without looking at others: most objects are small, and
// looking at blocks that are too short, spread over the heap, was half of what an allocation cost. Then one for each power of two.
const FREE_EXACT_BYTES = 1024;
const FREE_EXACT_COUNT = 64;
const FREE_CLASS_COUNT = 70;
const FREE_SPLIT_MIN_BYTES = 128; // sobra menor que isso fica com o bloco
const FREE_FIT_SCAN_LIMIT = 8; // passos de first-fit dentro de uma classe

function ntsc_gc_clear_free_lists(cb: number): void {
  mem.fill(cb + OFF_FREE_LIST_HEADS, 0, FREE_CLASS_COUNT * 8);
  mem.writeUsize(cb, OFF_FREE_TOP, 0);
  mem.writeUsize(cb, OFF_FREE_GAP, 0);
}

// Cadeia de comparacoes, nao logaritmo: ntsc_u64_div e divisao por software.
function ntsc_free_class_index(allocation_size: number): number {
  if (allocation_size < FREE_EXACT_BYTES) return allocation_size >>> 4;
  if (allocation_size < 2048) return 64;
  if (allocation_size < 4096) return 65;
  if (allocation_size < 8192) return 66;
  if (allocation_size < 16384) return 67;
  if (allocation_size < 32768) return 68;
  return 69;
}

function ntsc_free_list_push(cb: number, header: number, span: number): void {
  const class_index = ntsc_free_class_index(span);
  const head_off = OFF_FREE_LIST_HEADS + class_index * 8;
  mem.writeUsize(header, HDR_OFF_NEXT, mem.readUsize(cb, head_off));
  mem.writeUsize(cb, head_off, header);
  if (class_index >= mem.readUsize(cb, OFF_FREE_TOP)) mem.writeUsize(cb, OFF_FREE_TOP, class_index + 1);
}

// Takes out of its list a block with at least allocation_size bytes, the shortest there is of the exact sizes, or gives 0.
function ntsc_free_list_find(cb: number, class_index: number, allocation_size: number): number {
  const top = mem.readUsize(cb, OFF_FREE_TOP);
  let index = class_index;
  while (index < top) {
    const head_off = OFF_FREE_LIST_HEADS + index * 8;
    let previous = 0;
    let block = mem.readUsize(cb, head_off);
    let steps = 0;
    // Every block of a list above that of the request fits: only a list of a power of two that is its own takes more than one step.
    while (block !== 0 && steps < FREE_FIT_SCAN_LIMIT) {
      const next = mem.readUsize(block, HDR_OFF_NEXT);
      if (mem.readUsize(block, HDR_OFF_ALLOCATION_SIZE) >= allocation_size) {
        if (previous === 0) mem.writeUsize(cb, head_off, next);
        else mem.writeUsize(previous, HDR_OFF_NEXT, next);
        return block;
      }
      previous = block;
      block = next;
      steps = steps + 1;
    }
    index = index + 1;
  }
  // Nothing from here on: until a block is given back, nobody looks again.
  if (class_index < FREE_EXACT_COUNT && class_index < top) mem.writeUsize(cb, OFF_FREE_TOP, class_index);
  return 0;
}

// Devolve um bloco livre com pelo menos allocation_size bytes, ou 0. Primeiro um do tamanho exato; senao, um pedaco do bloco livre
// corrente (o gap), que so e trocado quando nao cabe mais: assim um pedido nao procura, e o que nasce junto fica junto.
function ntsc_free_list_take(cb: number, allocation_size: number): number {
  const class_index = ntsc_free_class_index(allocation_size);
  if (class_index < FREE_EXACT_COUNT) {
    const head_off = OFF_FREE_LIST_HEADS + class_index * 8;
    const exact = mem.readUsize(cb, head_off);
    if (exact !== 0) {
      mem.writeUsize(cb, head_off, mem.readUsize(exact, HDR_OFF_NEXT));
      return exact;
    }
  }
  let block = mem.readUsize(cb, OFF_FREE_GAP);
  let span = 0;
  if (block !== 0) span = mem.readUsize(block, HDR_OFF_ALLOCATION_SIZE);
  if (span < allocation_size) {
    const found = ntsc_free_list_find(cb, class_index, allocation_size);
    if (found === 0) return 0;
    if (block !== 0) ntsc_free_list_push(cb, block, span);
    block = found;
    span = mem.readUsize(found, HDR_OFF_ALLOCATION_SIZE);
  }
  const remainder = span - allocation_size;
  if (remainder < FREE_SPLIT_MIN_BYTES) {
    // Sobra pequena demais para virar bloco: fica com o alocado (e contabilizada
    // como tal, porque live_bytes acompanha allocation_size).
    mem.writeUsize(cb, OFF_FREE_GAP, 0);
    return block;
  }
  // The rest has a header of its own: who goes from block to block of a chunk goes by it.
  mem.writeUsize(block, HDR_OFF_ALLOCATION_SIZE, allocation_size);
  const tail = block + allocation_size;
  mem.writeUsize(tail, HDR_OFF_MAGIC, 0);
  mem.writeUsize(tail, HDR_OFF_SIZE, 0);
  mem.writeUsize(tail, HDR_OFF_ALLOCATION_SIZE, remainder);
  mem.writeUsize(tail, HDR_OFF_CHUNK, mem.readUsize(block, HDR_OFF_CHUNK));
  mem.writeUsize(cb, OFF_FREE_GAP, tail);
  return block;
}

// --- Tracked allocation (C L375-432) ---

// Requesting is allocation-safe: it records intent only. Marking starts later
// from ntsc_gc_step (or from the synchronous legacy drain).
function ntsc_gc_request_run(cb: number, scheduleKind: number): number {
  if (mem.readUsize(cb, OFF_INCREMENTAL_PHASE) === GC_PHASE_IDLE) {
    mem.writeUsize(cb, OFF_INCREMENTAL_PHASE, GC_PHASE_MARK_PENDING);
    mem.writeUsize(cb, OFF_CYCLE_SCHEDULE_KIND, scheduleKind);
  } else if (scheduleKind > mem.readUsize(cb, OFF_CYCLE_SCHEDULE_KIND)) {
    // A frame request has the tightest post-cycle schedule, followed by the
    // allocator's regular auto schedule and then the startup schedule.
    mem.writeUsize(cb, OFF_CYCLE_SCHEDULE_KIND, scheduleKind);
  }
  return GC_STEP_PENDING;
}

// The host collects between two events, but an event that goes on and on never gets there: past twice what was to ask for a collection,
// and at least COOPERATIVE_VALVE_BYTES, the allocator does it itself, as in a program without a host.
function ntsc_gc_ask_or_collect(cb: number, scheduleKind: number): void {
  const live = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
  if (live < COOPERATIVE_VALVE_BYTES || live < mem.readUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES) * 2) {
    ntsc_gc_request_run(cb, scheduleKind);
    return;
  }
  // A cycle that is past its mark ends first, and frees nothing of what came after it.
  const phase = mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
  if (phase !== GC_PHASE_IDLE && phase !== GC_PHASE_MARK_PENDING && phase !== GC_PHASE_MARK) ntsc_gc_collect_run(cb);
  ntsc_gc_request_run(cb, GC_SCHEDULE_FRAME);
  ntsc_gc_collect_run(cb);
}

function ntsc_alloc_tracked(cb: number, bytes: number, kind: number): number {
  let allocation_size = ntsc_align_u64(HEADER_SIZE + bytes + ALLOC_GUARD_BYTES, 16);
  // P1.B/B3: live-bytes trigger. Legacy mode drains synchronously; cooperative
  // mode records request-only because the caller is still constructing the
  // allocation returned by this function.
  if (mem.readUsize(cb, OFF_FRAME_PACING_ACTIVE) === 0) {
    // Sem fronteira de quadro ainda: esta via e o unico coletor. Vale no startup
    // de qualquer alvo e por toda a vida em hosts sem fronteira de quadro
    // — por isso ela AGENDA o proximo limiar em vez de comparar com um
    // valor fixo. (Com limiar fixo, passar de 16 MiB vivos fazia coletar a cada
    // alocacao: o smoke do macOS estourou o timeout de 120 s.)
    if (ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES) >= mem.readUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES)) {
      if (mem.readUsize(cb, OFF_COOPERATIVE) !== 0) {
        ntsc_gc_ask_or_collect(cb, GC_SCHEDULE_STARTUP);
      } else if (mem.readUsize(cb, OFF_GC_RUNNING) === 0) {
        ntsc_gc_collect_run(cb);
        // The heap doubles between two collections: what a program that keeps a lot pays for each byte stays the same.
        const live = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
        mem.writeUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES, live + (live > AUTO_GC_STARTUP_INTERVAL_BYTES ? live : AUTO_GC_STARTUP_INTERVAL_BYTES));
      }
    }
  } else if (ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES) >= mem.readUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES)) {
    if (mem.readUsize(cb, OFF_COOPERATIVE) !== 0) {
      ntsc_gc_ask_or_collect(cb, GC_SCHEDULE_AUTO);
    } else {
      ntsc_gc_collect_auto(cb);
    }
  }
  // Bloco morto reaproveitado antes de avancar o bump: e o que impede a arena de
  // crescer para sempre (ver as free lists acima).
  let header = 0;
  const incrementalPhase = mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
  // A pending request has not taken a mark/list/chunk snapshot yet, so the
  // previous cycle's complete free lists remain safe and provide headroom while
  // a host waits for an idle mark safepoint, and while a mark is halfway: its end clears any entries left.
  if (
    incrementalPhase === GC_PHASE_IDLE ||
    incrementalPhase === GC_PHASE_MARK_PENDING ||
    incrementalPhase === GC_PHASE_MARK
  ) {
    header = ntsc_free_list_take(cb, allocation_size);
  }
  let current = 0;
  if (header !== 0) {
    // O bloco pode ter ficado MAIOR que o pedido quando a sobra era pequena
    // demais para virar bloco proprio; a contabilidade segue o tamanho real.
    allocation_size = mem.readUsize(header, HDR_OFF_ALLOCATION_SIZE);
    current = mem.readUsize(header, HDR_OFF_CHUNK);
    if (current === 0) return 0;
  } else {
    current = mem.readUsize(cb, OFF_CURRENT_CHUNK);
    if (
      current === 0 ||
      mem.readUsize(current, CHUNK_OFF_USED) + allocation_size > mem.readUsize(current, CHUNK_OFF_CAPACITY)
    ) {
      current = ntsc_allocate_chunk(cb, allocation_size);
      mem.writeUsize(cb, OFF_CURRENT_CHUNK, current);
      if (current === 0) return 0;
    }
    const used = mem.readUsize(current, CHUNK_OFF_USED);
    header = current + used;
    mem.writeUsize(current, CHUNK_OFF_USED, used + allocation_size);
  }
  const payload = header + HEADER_SIZE;
  if (payload < mem.readUsize(cb, OFF_PAYLOAD_MIN)) {
    mem.writeUsize(cb, OFF_PAYLOAD_MIN, payload);
  }
  if (payload + allocation_size > mem.readUsize(cb, OFF_PAYLOAD_MAX)) {
    mem.writeUsize(cb, OFF_PAYLOAD_MAX, payload + allocation_size);
  }

  mem.writeU32(header, HDR_OFF_MAGIC, MAGIC_LOW32);
  mem.writeU32(header, HDR_OFF_MAGIC + 4, MAGIC_HIGH32);
  mem.writeUsize(header, HDR_OFF_SIZE, bytes);
  mem.writeUsize(header, HDR_OFF_ALLOCATION_SIZE, allocation_size);
  mem.writeU32(header, HDR_OFF_KIND, kind);
  // Marked from birth: what appears while a mark is halfway stays. The next cycle has another number.
  mem.writeU32(header, HDR_OFF_MARKED, mem.readUsize(cb, OFF_MARK_CYCLE));
  // payload is not stored (== header + HEADER_SIZE).
  mem.writeUsize(header, HDR_OFF_CHUNK, current);
  const allocations_head = mem.readUsize(cb, OFF_ALLOCATIONS_HEAD);
  mem.writeUsize(header, HDR_OFF_NEXT, allocations_head);
  mem.writeUsize(header, HDR_OFF_PREV, 0);
  if (allocations_head !== 0) mem.writeUsize(allocations_head, HDR_OFF_PREV, header);
  mem.writeUsize(cb, OFF_ALLOCATIONS_HEAD, header);

  mem.writeUsize(current, CHUNK_OFF_LIVE_ALLOCATIONS, mem.readUsize(current, CHUNK_OFF_LIVE_ALLOCATIONS) + 1);
  mem.writeUsize(current, CHUNK_OFF_LIVE_BYTES, mem.readUsize(current, CHUNK_OFF_LIVE_BYTES) + allocation_size);
  // B3 (Android): accumulate churn for the finish_frame trigger.
  mem.writeUsize(cb, OFF_BYTES_SINCE_GC, mem.readUsize(cb, OFF_BYTES_SINCE_GC) + allocation_size);
  // Two-accounting rule: snapshot *_bytes track requested `size`;
  // live_bytes tracks allocation_size.
  // Contadores INLINE. Cada `ntsc_counter_add` era uma chamada out-of-line com
  // prologo de 12 registradores callee-saved so para fazer um add — sao SEIS por
  // alocacao, e o quadro do POS faz ~96.800 alocacoes por reconstrucao, ou seja
  // ~580.000 chamadas. O corpo e duas leituras e uma escrita.
  const ctr_allocations = mem.readUsize(cb, OFF_CTR_SNAPSHOT_ALLOCATIONS);
  mem.writeUsize(ctr_allocations, 0, mem.readUsize(ctr_allocations, 0) + 1);
  const ctr_bytes = mem.readUsize(cb, OFF_CTR_SNAPSHOT_BYTES);
  mem.writeUsize(ctr_bytes, 0, mem.readUsize(ctr_bytes, 0) + bytes);
  const ctr_live_allocations = mem.readUsize(cb, OFF_CTR_SNAPSHOT_LIVE_ALLOCATIONS);
  mem.writeUsize(ctr_live_allocations, 0, mem.readUsize(ctr_live_allocations, 0) + 1);
  const ctr_live_bytes = mem.readUsize(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
  mem.writeUsize(ctr_live_bytes, 0, mem.readUsize(ctr_live_bytes, 0) + allocation_size);
  if (kind === ALLOC_KIND_HEAP) {
    const ctr_heap_allocations = mem.readUsize(cb, OFF_CTR_SNAPSHOT_HEAP_ALLOCATIONS);
    mem.writeUsize(ctr_heap_allocations, 0, mem.readUsize(ctr_heap_allocations, 0) + 1);
    const ctr_heap_bytes = mem.readUsize(cb, OFF_CTR_SNAPSHOT_HEAP_BYTES);
    mem.writeUsize(ctr_heap_bytes, 0, mem.readUsize(ctr_heap_bytes, 0) + bytes);
  } else {
    const ctr_raw_allocations = mem.readUsize(cb, OFF_CTR_SNAPSHOT_RAW_ALLOCATIONS);
    mem.writeUsize(ctr_raw_allocations, 0, mem.readUsize(ctr_raw_allocations, 0) + 1);
    const ctr_raw_bytes = mem.readUsize(cb, OFF_CTR_SNAPSHOT_RAW_BYTES);
    mem.writeUsize(ctr_raw_bytes, 0, mem.readUsize(ctr_raw_bytes, 0) + bytes);
  }

  return payload;
}

// Called by the _ntsc_alloc_heap asm spill shim (bytes tagged on entry; o
// endereco volta CRU). "raw-return" e obrigatorio, nao otimizacao: um ponteiro nao
// cabe no lane de inteiro taggeado de 32 bits — `(p << 3) | 1` perde os 3 bits
// altos, e no ARM32 qualquer endereco >= 2^29 (todo mmap da bionic) voltava
// corrompido. Em 64 bits o round-trip cabia e mascarava o problema.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_alloc_heap_impl(bytes: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_alloc_tracked(cb, bytes, ALLOC_KIND_HEAP);
}

// C L438-440.
@abi("value", "raw-param", "raw-return") // ver ntsc_gc_alloc_heap_impl: ponteiro nao cabe no lane taggeado
function ntsc_gc_alloc_raw_impl(bytes: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_alloc_tracked(cb, bytes, ALLOC_KIND_RAW);
}

// --- Mark phase (C L442-545) ---

// Charge each range once before visiting it. Root words and payload slots remain distinct.
function ntsc_gc_mark_slots(cb: number, slots: number, count: number, workOffset: number): void {
  if (slots === 0) return;
  mem.writeUsize(cb, workOffset, mem.readUsize(cb, workOffset) + count);
  // Todo slot e um valor visitado (telemetria).
  mem.writeUsize(cb, OFF_WORK_MARK_VALUES, mem.readUsize(cb, OFF_WORK_MARK_VALUES) + count);
  // Este laco e o caminho quente do marcador (~1,6 M valores por ciclo numa lista de 300
  // itens): o teste de tag, a faixa do heap, a sondagem da tabela de paginas e o teste
  // "ja marcado" ficam INLINE (a mesma sequencia de ntsc_gc_mark_candidate, que atende as
  // valores avulsos). Chamar uma funcao por slot custava mais que o trabalho: prologo/epilogo de 6
  // pares de registradores + quadro. Nada aqui aloca, entao min/max/tabela nao mudam
  // durante a marcacao e saem do laco. So o objeto nao marcado chama mark_allocation.
  const payload_min = mem.readUsize(cb, OFF_PAYLOAD_MIN);
  const payload_max = mem.readUsize(cb, OFF_PAYLOAD_MAX);
  const table = mem.readUsize(cb, OFF_PAGES_PTR);
  const mask = mem.readUsize(cb, OFF_PAGES_CAPACITY) - 1;
  const conservative = mem.readUsize(cb, OFF_CONSERVATIVE_LOOKUP);
  const cycle = mem.readUsize(cb, OFF_MARK_CYCLE);
  let index = 0;
  while (index < count) {
    const candidate = mem.readUsize(slots, index << 3);
    index = index + 1;
    if (candidate === 0) continue;
    if ((candidate & VALUE_TAG_MASK) !== 0) continue;
    if (candidate < payload_min) continue;
    if (candidate > payload_max) continue;
    if (conservative !== 0) {
      ntsc_gc_mark_candidate(cb, candidate);
      continue;
    }
    if (table === 0) continue;
    const page = candidate >>> PAGE_SHIFT;
    let slot = (page * PAGE_MULTIPLIER) & mask;
    let key = mem.readUsize(table, slot << 4);
    while (key !== page && key !== 0) {
      slot = (slot + 1) & mask;
      key = mem.readUsize(table, slot << 4);
    }
    if (key === 0) continue;
    if (candidate < mem.readUsize(table, (slot << 4) + 8) + CHUNK_DATA_OFFSET + HEADER_SIZE) continue;
    const header = candidate - HEADER_SIZE;
    if (mem.readU32(header, HDR_OFF_MARKED) === cycle) continue;
    if (mem.readU32(header, HDR_OFF_MAGIC) !== MAGIC_LOW32) continue;
    if (mem.readU32(header, HDR_OFF_MAGIC + 4) !== MAGIC_HIGH32) continue;
    ntsc_gc_mark_allocation(cb, header);
  }
}

function ntsc_gc_mark_payload_words(cb: number, header: number): void {
  if (header === 0) return;
  const payload = ntsc_allocation_payload(header);
  const size = mem.readUsize(header, HDR_OFF_SIZE);
  ntsc_gc_mark_later(cb, payload, size >> 3);
}

// An object whose descriptor was built at run time (a key added after creation)
// keeps what the descriptor references outside the object: the key strings
// (descriptor + 8 + 16 * i + 8) and the external values (descriptor - 8) of the
// keys past the object's inline slots. The descriptor itself is malloc memory:
// the sweep of the object hands it over (ntsc_gc_release_expando). A static
// shape has no magic word before it.
function ntsc_gc_mark_expando(cb: number, object: number, inline_slots: number): void {
  const shape = mem.readUsize(object, 16);
  if (shape === 0) return;
  if (mem.readUsize(shape - 16, 0) !== EXPANDO_DESCRIPTOR_MAGIC) return;
  const key_count = mem.readUsize(shape, 0);
  let index = 0;
  while (index < key_count) {
    ntsc_gc_mark_value(cb, mem.readUsize(shape, 8 + index * 16 + 8));
    index = index + 1;
  }
  if (key_count > inline_slots) {
    ntsc_gc_mark_later(cb, mem.readUsize(shape - 8, 0), key_count - inline_slots);
  }
}

// The object of a header that dies leaves its own descriptor in a list: malloc memory, which `ntsc_gc_expando_take` hands to
// the runtime that made it (features/objects/runtime/expando.ts). The shape is erased, so the next visit to the same words,
// which stay as they are until something is allocated over them, finds nothing.
function ntsc_gc_release_expando(cb: number, header: number): void {
  if (mem.readU32(header, HDR_OFF_KIND) !== ALLOC_KIND_HEAP) return;
  const object = header + HEADER_SIZE;
  const heap_kind = mem.readUsize(object, 0);
  if (heap_kind !== HEAP_KIND_OBJECT && heap_kind !== HEAP_KIND_ERROR && heap_kind !== HEAP_KIND_FUNCTION) return;
  const shape = mem.readUsize(object, 16);
  if (shape === 0 || mem.readUsize(shape - 16, 0) !== EXPANDO_DESCRIPTOR_MAGIC) return;
  mem.writeUsize(object, 16, 0);
  mem.writeUsize(shape - 16, 0, mem.readUsize(cb, OFF_EXPANDO_DEAD));
  mem.writeUsize(cb, OFF_EXPANDO_DEAD, shape);
}

// The descriptors of the objects that died since the last call, or 0.
@abi("value", "raw-return")
function ntsc_gc_expando_take(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  const dead = mem.readUsize(cb, OFF_EXPANDO_DEAD);
  mem.writeUsize(cb, OFF_EXPANDO_DEAD, 0);
  mem.writeUsize(cb, OFF_EXPANDO_ASKED, 1);
  return dead;
}

// Leaves a range of words to be read later. Without memory for the list it is read now, one inside the other.
function ntsc_gc_mark_later(cb: number, slots: number, count: number): void {
  if (slots === 0 || count === 0) return;
  let top = mem.readUsize(cb, OFF_MARK_TOP);
  if (top === mem.readUsize(cb, OFF_MARK_CAPACITY) && ntsc_gc_mark_list_grow(cb) === 0) {
    ntsc_gc_mark_slots(cb, slots, count, OFF_WORK_MARK_SLOTS);
    return;
  }
  top = mem.readUsize(cb, OFF_MARK_TOP);
  const entry = mem.readUsize(cb, OFF_MARK_LIST) + top;
  mem.writeUsize(entry, 0, slots);
  mem.writeUsize(entry, 8, count);
  mem.writeUsize(cb, OFF_MARK_TOP, top + 16);
}

function ntsc_gc_mark_list_grow(cb: number): number {
  const list = mem.readUsize(cb, OFF_MARK_LIST);
  const capacity = mem.readUsize(cb, OFF_MARK_CAPACITY);
  const grown = capacity === 0 ? MARK_LIST_INITIAL_BYTES : capacity * 2;
  const next = ntsc_raw_alloc(cb + OFF_MARK_LIST, grown);
  if (next === 0) {
    mem.writeUsize(cb, OFF_MARK_LIST, list);
    return 0;
  }
  if (list !== 0) {
    mem.copy(next, list, capacity);
    ntsc_gc_page_free(list, capacity);
  }
  mem.writeUsize(cb, OFF_MARK_CAPACITY, grown);
  return 1;
}

// Reads what the list has until it is empty or the work is done. Returns the work left, 0 when it stopped halfway.
function ntsc_gc_mark_run(cb: number, budget: number): number {
  let left = budget;
  while (left > 0) {
    const top = mem.readUsize(cb, OFF_MARK_TOP);
    if (top === 0) return left;
    const entry = mem.readUsize(cb, OFF_MARK_LIST) + top - 16;
    const slots = mem.readUsize(entry, 0);
    const count = mem.readUsize(entry, 8);
    if (count > left) {
      // The rest of it stays where it is.
      mem.writeUsize(entry, 0, slots + left * 8);
      mem.writeUsize(entry, 8, count - left);
      ntsc_gc_mark_slots(cb, slots, left, OFF_WORK_MARK_SLOTS);
      return 0;
    }
    mem.writeUsize(cb, OFF_MARK_TOP, top - 16);
    ntsc_gc_mark_slots(cb, slots, count, OFF_WORK_MARK_SLOTS);
    left = left > count + MARK_OBJECT_WORK ? left - count - MARK_OBJECT_WORK : 0;
  }
  return 0;
}

function ntsc_gc_mark_allocation(cb: number, header: number): void {
  const cycle = mem.readUsize(cb, OFF_MARK_CYCLE);
  if (header === 0 || mem.readU32(header, HDR_OFF_MARKED) === cycle) return;
  mem.writeUsize(
    cb,
    OFF_WORK_MARKED_ALLOCATIONS,
    mem.readUsize(cb, OFF_WORK_MARKED_ALLOCATIONS) + 1,
  );
  mem.writeU32(header, HDR_OFF_MARKED, cycle);
  if (mem.readU32(header, HDR_OFF_KIND) !== ALLOC_KIND_HEAP) {
    // RAW: conservatively scan the payload as size/8 words.
    ntsc_gc_mark_payload_words(cb, header);
    return;
  }

  const object = header + HEADER_SIZE;
  const heap_kind = mem.readUsize(object, 0);
  const heap_flags = mem.readUsize(object, 8);
  const heap_size = mem.readUsize(object, 24);
  const payload = object + 32; // slots base (uint64_t*)

  if (heap_kind === HEAP_KIND_ARRAY) {
    // Only a match of a RegExp has flags: its index, or the list of `indices` (features/regexp).
    if (heap_flags !== 0) ntsc_gc_mark_value(cb, heap_flags);
    // The RAW backing is conservatively scanned to its allocation size by
    // mark_allocation, even when reached first through another root. Scanning
    // length again would revisit the same slots. Reject tagged placeholders
    // during construction and preserve the bounded walk for non-RAW storage.
    const data_ptr = mem.readUsize(payload, 8);
    if (data_ptr !== 0 && (data_ptr & VALUE_TAG_MASK) === 0) {
      const data_header = ntsc_allocation_lookup(cb, data_ptr);
      if (data_header !== 0) {
        ntsc_gc_mark_allocation(cb, data_header);
        if (mem.readU32(data_header, HDR_OFF_KIND) === ALLOC_KIND_HEAP || data_ptr !== data_header + HEADER_SIZE) {
          const capacity = mem.readUsize(data_header, HDR_OFF_SIZE) >> 3;
          ntsc_gc_mark_later(cb, data_ptr, heap_size < capacity ? heap_size : capacity);
        }
      }
    }
  } else if (heap_kind === HEAP_KIND_STRING) {
    ntsc_gc_mark_later(cb, payload + 8, 1);
  } else if (
    heap_kind === HEAP_KIND_OBJECT ||
    heap_kind === HEAP_KIND_ERROR ||
    heap_kind === HEAP_KIND_ASYNC_FRAME
  ) {
    // OBJECT skips heap_flags presence words before its heap_size value slots;
    // the others start at slot 0.
    const payload_offset = heap_kind === HEAP_KIND_OBJECT ? heap_flags : 0;
    // Mesma disciplina do array: nunca percorrer alem do que a alocacao comporta.
    // O header ja esta em maos aqui, entao o teto sai de graca.
    const object_words = mem.readUsize(header, HDR_OFF_SIZE) >> 3;
    const slots_available = object_words > 4 + payload_offset ? object_words - 4 - payload_offset : 0;
    ntsc_gc_mark_later(
      cb,
      payload + payload_offset * 8,
      heap_size < slots_available ? heap_size : slots_available,
    );
  } else if (heap_kind === HEAP_KIND_FUNCTION) {
    // Its words are the code and what it captured, counted by the allocation: heap_size counts slots of properties, and is 0 (FUNCTION_SLOTS).
    ntsc_gc_mark_later(cb, payload, (mem.readUsize(header, HDR_OFF_SIZE) >> 3) - 4);
  }
  if (heap_kind === HEAP_KIND_OBJECT || heap_kind === HEAP_KIND_FUNCTION || heap_kind === HEAP_KIND_ERROR) {
    ntsc_gc_mark_expando(cb, object, heap_size);
  }
  // NUMBER / FOREIGN_HANDLE / I64(9) / U64(10): leaves — no children.
}

// Palavra de raiz/valor avulso: conta a visita e filtra a tag; o resto e o candidato.
function ntsc_gc_mark_value(cb: number, candidate: number): void {
  mem.writeUsize(cb, OFF_WORK_MARK_VALUES, mem.readUsize(cb, OFF_WORK_MARK_VALUES) + 1);
  // Word tag test: raw lane, `&` is word-wide and preserves the low 3 bits of any
  // address. Garbage stack words are always rejected by the payload_min/max range
  // check in the candidate path.
  if (candidate === 0 || (candidate & VALUE_TAG_MASK) !== 0) return;
  ntsc_gc_mark_candidate(cb, candidate);
}

// Candidato com tag 000 e != 0: faixa do heap -> tabela de paginas -> header ->
// magic -> ja marcado? Tudo numa funcao so (o caminho quente do marcador roda 1,6 M
// vezes por ciclo; cada chamada a mais custava mais que o trabalho dela). So o objeto
// ainda nao marcado chama ntsc_gc_mark_allocation. Modo conservador (ponteiro para o
// interior de um objeto) cai no lookup completo.
function ntsc_gc_mark_candidate(cb: number, candidate: number): void {
  if (candidate < mem.readUsize(cb, OFF_PAYLOAD_MIN)) return;
  if (candidate > mem.readUsize(cb, OFF_PAYLOAD_MAX)) return;
  if (mem.readUsize(cb, OFF_CONSERVATIVE_LOOKUP) !== 0) {
    const found = ntsc_allocation_lookup(cb, candidate);
    if (found !== 0) ntsc_gc_mark_allocation(cb, found);
    return;
  }
  const table = mem.readUsize(cb, OFF_PAGES_PTR);
  if (table === 0) return;
  const mask = mem.readUsize(cb, OFF_PAGES_CAPACITY) - 1;
  const page = candidate >>> PAGE_SHIFT;
  let slot = (page * PAGE_MULTIPLIER) & mask;
  let key = mem.readUsize(table, slot << 4);
  while (key !== page) {
    if (key === 0) return;
    slot = (slot + 1) & mask;
    key = mem.readUsize(table, slot << 4);
  }
  const chunk = mem.readUsize(table, (slot << 4) + 8);
  if (candidate < chunk + CHUNK_DATA_OFFSET + HEADER_SIZE) return;
  const header = candidate - HEADER_SIZE;
  if (mem.readU32(header, HDR_OFF_MAGIC) !== MAGIC_LOW32) return;
  if (mem.readU32(header, HDR_OFF_MAGIC + 4) !== MAGIC_HIGH32) return;
  ntsc_gc_mark_allocation(cb, header);
}

function ntsc_gc_mark_range_with_mode(cb: number, start: number, end: number, conservative: number): void {
  if (start === 0 || end === 0) return;
  let lo = start;
  let hi = end;
  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }
  lo = ntsc_align_u64(lo, 8); // C: (start + 7) & ~7

  const previous_conservative_lookup = mem.readUsize(cb, OFF_CONSERVATIVE_LOOKUP);
  mem.writeUsize(cb, OFF_CONSERVATIVE_LOOKUP, conservative);
  // Only complete words belong to the range. Alignment can move the
  // first word past the end of a short range, so guard before subtracting.
  if (hi > lo) {
    const words = (hi - lo) >> 3;
    if (words > 0) ntsc_gc_mark_slots(cb, lo, words, OFF_WORK_ROOT_WORDS);
  }
  mem.writeUsize(cb, OFF_CONSERVATIVE_LOOKUP, previous_conservative_lookup);
}

function ntsc_gc_mark_range(cb: number, start: number, end: number): void {
  ntsc_gc_mark_range_with_mode(cb, start, end, 0);
}

function ntsc_gc_mark_static_roots(cb: number): void {
  ntsc_gc_mark_range(
    cb,
    mem.readUsize(cb, OFF_ROOTS_START_ADDR),
    mem.readUsize(cb, OFF_ROOTS_END_ADDR),
  );
}

// C L525-545. setjmp is not FFI-callable (return-twice), so the register
// snapshot comes from the ntsc_gc_capture_registers asm shim; the C's
// `&stack_marker` local (TS locals have no address) is replaced by the lowest
// captured word that lies within the stack — on both arches that is the
// captured SP, the true low-water mark at capture time. Stack bounds come from
// the per-platform ntsc_gc_query_stack_bounds shim, queried fresh on every
// collect (on android the window follows the current sp; on darwin the values
// are the constant thread bounds, matching the C's per-collect queries).
function ntsc_gc_mark_stack_roots(cb: number): void {
  const buf = cb + OFF_CAPTURE_BUF;
  // Zero first: the shim writes 104 bytes on arm64 but only 56 on x86_64, and
  // C's setjmp always fills its whole jmp_buf — without this, stale words from
  // the previous collect would pollute the scan and the marker-min selection.
  mem.fill(buf, 0, CAPTURE_BUF_BYTES);
  ntsc_gc_capture_registers(buf);
  // Scan the register snapshot itself (the C scans its jmp_buf the same way).
  ntsc_gc_mark_range_with_mode(cb, buf, buf + CAPTURE_BUF_BYTES, 0);

  // The shim writes [stack_high, stack_size] directly into the CB slots.
  ntsc_gc_query_stack_bounds(cb + OFF_STACK_HIGH);
  const stack_high = mem.readUsize(cb, OFF_STACK_HIGH);
  const stack_size = mem.readUsize(cb, OFF_STACK_SIZE);
  if (stack_high === 0 || stack_size === 0) return;
  const stack_low = stack_high - stack_size;

  let marker = 0;
  let off = 0;
  while (off < CAPTURE_BUF_BYTES) {
    const word = mem.readUsize(buf, off);
    if (word >= stack_low && word <= stack_high) {
      if (marker === 0 || word < marker) marker = word;
    }
    off = off + 8;
  }
  // C: if (marker < stack_low || marker > stack_high) return;
  if (marker === 0) return;

  ntsc_gc_mark_range_with_mode(cb, marker, stack_high, 0);
}

function ntsc_gc_register_root_range_run(cb: number, start: number, bytes: number): number {
  if (start === 0 || bytes === 0) return 0;
  const count = mem.readUsize(cb, OFF_ROOT_RANGE_COUNT);
  let i = 0;
  while (i < count) {
    if (mem.readUsize(cb, OFF_ROOT_RANGES + i * 16) === start) {
      mem.writeUsize(cb, OFF_ROOT_RANGES + i * 16 + 8, bytes);
      return 1;
    }
    i = i + 1;
  }
  if (count >= MAX_ROOT_RANGES) return 0;
  mem.writeUsize(cb, OFF_ROOT_RANGES + count * 16, start);
  mem.writeUsize(cb, OFF_ROOT_RANGES + count * 16 + 8, bytes);
  mem.writeUsize(cb, OFF_ROOT_RANGE_COUNT, count + 1);
  return 1;
}

// P1.B/B5 (C L553-565): register a contiguous range of C-managed memory that
// holds live TS Values. Scanned conservatively on every collect.
// Re-registering the same `start` updates the byte length. Bounded to
// MAX_ROOT_RANGES entries, stored inline in the CB. Cooperative callers must
// add new ranges while idle/mark-pending, before the atomic root snapshot; a
// range first published after sweep begins cannot resurrect an old allocation.
@abi("value")
function ntsc_gc_register_root_range(start: number, bytes: number): void {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return;
  ntsc_gc_register_root_range_run(cb, start, bytes);
}

// Raw-pointer companion for native:ffi/C hosts. The legacy Value-ABI symbol
// above remains unchanged; this entry avoids forcing a host to synthesize
// `(raw << 3) | 1`, which is not representable in ARMv7's tagged-int lane.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_register_root_range_raw(start: number, bytes: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_gc_register_root_range_run(cb, start, bytes);
}

function ntsc_gc_unregister_root_range_run(cb: number, start: number): number {
  const count = mem.readUsize(cb, OFF_ROOT_RANGE_COUNT);
  let i = 0;
  while (i < count) {
    if (mem.readUsize(cb, OFF_ROOT_RANGES + i * 16) === start) {
      let j = i;
      while (j + 1 < count) {
        mem.writeUsize(cb, OFF_ROOT_RANGES + j * 16, mem.readUsize(cb, OFF_ROOT_RANGES + (j + 1) * 16));
        mem.writeUsize(cb, OFF_ROOT_RANGES + j * 16 + 8, mem.readUsize(cb, OFF_ROOT_RANGES + (j + 1) * 16 + 8));
        j = j + 1;
      }
      mem.writeUsize(cb, OFF_ROOT_RANGE_COUNT, count - 1);
      return 1;
    }
    i = i + 1;
  }
  return 0;
}

// C L567-577.
@abi("value")
function ntsc_gc_unregister_root_range(start: number): void {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return;
  ntsc_gc_unregister_root_range_run(cb, start);
}

@abi("value", "raw-param", "raw-return")
function ntsc_gc_unregister_root_range_raw(start: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_gc_unregister_root_range_run(cb, start);
}

function ntsc_gc_mark_explicit_roots(cb: number): void {
  const count = mem.readUsize(cb, OFF_ROOT_RANGE_COUNT);
  let i = 0;
  while (i < count) {
    const start = mem.readUsize(cb, OFF_ROOT_RANGES + i * 16);
    const bytes = mem.readUsize(cb, OFF_ROOT_RANGES + i * 16 + 8);
    if (start !== 0 && bytes !== 0) {
      ntsc_gc_mark_range(cb, start, start + bytes);
    }
    i = i + 1;
  }
}

function ntsc_gc_mark_roots(cb: number): void {
  ntsc_gc_mark_static_roots(cb);
  ntsc_gc_mark_stack_roots(cb);
  ntsc_gc_mark_explicit_roots(cb);
  // NTSC_GC_FUNCTIONS_ARE_ROOTS = 0: the legacy blanket closure pin
  // (C L591-601) is compiled out, matching the C.
}

// --- Collect (C L604-654) ---

// --- Watched objects ---
//
// An object that stands for something outside of the heap (a reference of the system) is watched: { payload, word }.
// The mark says which ones died, before anything is swept, and their words wait at the end of the same table for
// `ntsc_gc_watch_take`: the collector itself calls nobody. Every entry has the room of its word reserved, so the two
// lists never meet, a collection never needs memory and what it writes never reaches an entry not yet read.

// Makes room for one entry more. The words that wait keep their distance to the end.
function ntsc_gc_watch_reserve(cb: number): number {
  const table = mem.readUsize(cb, OFF_WATCH_TABLE);
  const count = mem.readUsize(cb, OFF_WATCH_COUNT);
  const dead = mem.readUsize(cb, OFF_WATCH_DEAD);
  const capacity = mem.readUsize(cb, OFF_WATCH_CAPACITY);
  if ((count + 1) * 24 + dead * 8 <= capacity) return table;
  const grown = capacity === 0 ? WATCH_INITIAL_BYTES : capacity * 2;
  ntsc_gc_page_alloc(cb + OFF_WATCH_TABLE, grown);
  const next = mem.readUsize(cb, OFF_WATCH_TABLE);
  if (next === 0) {
    mem.writeUsize(cb, OFF_WATCH_TABLE, table);
    return 0;
  }
  if (table !== 0) {
    mem.copy(next, table, count * 16);
    mem.copy(next + grown - dead * 8, table + capacity - dead * 8, dead * 8);
    ntsc_gc_page_free(table, capacity);
  }
  mem.writeUsize(cb, OFF_WATCH_CAPACITY, grown);
  return next;
}

// Watches the object and answers where its word goes, or 0 when it is not an object of this heap.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_watch(payload: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0 || ntsc_allocation_lookup(cb, payload) === 0) return 0;
  const table = ntsc_gc_watch_reserve(cb);
  if (table === 0) return 0;
  const count = mem.readUsize(cb, OFF_WATCH_COUNT);
  const entry = table + count * 16;
  mem.writeUsize(entry, 0, payload);
  mem.writeUsize(entry, 8, 0);
  mem.writeUsize(cb, OFF_WATCH_COUNT, count + 1);
  return entry + 8;
}

// How many live objects are watched.
@abi("value", "raw-return")
function ntsc_gc_watch_count(): number {
  return g_gc === 0 ? 0 : mem.readUsize(g_gc, OFF_WATCH_COUNT);
}

// The word of an object that died, once, or 0 when no other waits.
@abi("value", "raw-return")
function ntsc_gc_watch_take(): number {
  if (g_gc === 0) return 0;
  const dead = mem.readUsize(g_gc, OFF_WATCH_DEAD);
  if (dead === 0) return 0;
  mem.writeUsize(g_gc, OFF_WATCH_DEAD, dead - 1);
  return mem.readUsize(mem.readUsize(g_gc, OFF_WATCH_TABLE) + mem.readUsize(g_gc, OFF_WATCH_CAPACITY) - dead * 8, 0);
}

// Right after the mark: the survivors move down over the dead ones.
function ntsc_gc_watch_after_mark(cb: number): void {
  const count = mem.readUsize(cb, OFF_WATCH_COUNT);
  if (count === 0) return;
  const table = mem.readUsize(cb, OFF_WATCH_TABLE);
  const end = table + mem.readUsize(cb, OFF_WATCH_CAPACITY);
  const cycle = mem.readUsize(cb, OFF_MARK_CYCLE);
  let dead = mem.readUsize(cb, OFF_WATCH_DEAD);
  let kept = 0;
  let i = 0;
  while (i < count) {
    const payload = mem.readUsize(table + i * 16, 0);
    const word = mem.readUsize(table + i * 16, 8);
    if (mem.readU32(payload - HEADER_SIZE, HDR_OFF_MARKED) === cycle) {
      mem.writeUsize(table + kept * 16, 0, payload);
      mem.writeUsize(table + kept * 16, 8, word);
      kept = kept + 1;
    } else if (word !== 0) {
      dead = dead + 1;
      mem.writeUsize(end - dead * 8, 0, word);
    }
    i = i + 1;
  }
  mem.writeUsize(cb, OFF_WATCH_COUNT, kept);
  mem.writeUsize(cb, OFF_WATCH_DEAD, dead);
}

function ntsc_gc_phase_add_us(cb: number, offset: number): void {
  mem.writeUsize(cb, offset, mem.readUsize(cb, offset) + ntsc_gc_phase_clock_end_us(cb));
}

// The cycle starts, or starts again when the program ran in the middle of the mark.
function ntsc_gc_mark_open(cb: number): void {
  if (mem.readUsize(cb, OFF_GC_RUNNING) === 0) ntsc_counter_add(cb, OFF_CTR_GC_CYCLES, 1);
  mem.writeUsize(cb, OFF_GC_RUNNING, 1);
  ntsc_gc_reset_last_telemetry(cb);
  ntsc_gc_phase_clock_begin(cb);
  mem.writeUsize(cb, OFF_CYCLE_COLLECTED, 0);
  mem.writeUsize(cb, OFF_CHURN_AT_MARK, mem.readUsize(cb, OFF_BYTES_SINCE_GC));
  mem.writeUsize(cb, OFF_MARK_TOP, 0);
  const cycle = mem.readUsize(cb, OFF_MARK_CYCLE);
  mem.writeUsize(cb, OFF_MARK_CYCLE, cycle === MARK_CYCLE_LAST ? 1 : cycle + 1);
  ntsc_gc_mark_roots(cb);
}

function ntsc_gc_mark_close(cb: number): void {
  // Old free-list entries may point into chunks released later in this cycle.
  // Keep them unreachable until rebuild has completed; allocations while any
  // later phase is active use bump space only.
  ntsc_gc_clear_free_lists(cb);
  ntsc_gc_watch_after_mark(cb);
  // The list head is the snapshot boundary. Later allocations prepend to the
  // live list and are deliberately outside this cursor, so they cannot be
  // swept without having participated in the mark.
  mem.writeUsize(cb, OFF_SWEEP_CURSOR, mem.readUsize(cb, OFF_ALLOCATIONS_HEAD));
  mem.writeUsize(cb, OFF_INCREMENTAL_PHASE, GC_PHASE_SWEEP);
}

function ntsc_gc_begin_mark(cb: number): void {
  ntsc_gc_mark_open(cb);
  while (mem.readUsize(cb, OFF_MARK_TOP) !== 0) ntsc_gc_mark_run(cb, 1 << 28);
  ntsc_gc_mark_close(cb);
  ntsc_gc_phase_add_us(cb, OFF_PHASE_MARK_US);
}

// One piece of a mark, for a host with nothing else to do: ENTRIES says how many times the program was entered for this call, which is one
// from the outside and none from a loop of its own. If it was entered more than that since the last piece it may have moved a reference to
// where the mark already read, so the mark starts again. Nothing else can hide one: until then only the collector ran.
function ntsc_gc_mark_piece(cb: number, budget: number, entries: number): void {
  const entered = mem.readUsize(mem.readUsize(cb, OFF_HOST_ENTRIES_ADDR), 0);
  const known = mem.readUsize(cb, OFF_INCREMENTAL_PHASE) === GC_PHASE_MARK && entered === mem.readUsize(cb, OFF_MARK_ENTRIES) + entries;
  mem.writeUsize(cb, OFF_MARK_ENTRIES, entered);
  if (known) {
    ntsc_gc_phase_clock_begin(cb);
  } else {
    ntsc_gc_mark_open(cb);
    mem.writeUsize(cb, OFF_INCREMENTAL_PHASE, GC_PHASE_MARK);
  }
  if (ntsc_gc_mark_run(cb, budget) !== 0) {
    // This call has its own registers and stack: they are read again, and what they lead to that is new goes now.
    ntsc_gc_mark_roots(cb);
    while (mem.readUsize(cb, OFF_MARK_TOP) !== 0) ntsc_gc_mark_run(cb, 1 << 28);
    ntsc_gc_mark_close(cb);
  }
  ntsc_gc_phase_add_us(cb, OFF_PHASE_MARK_US);
}

// No mutator can run within a step. Publish cursor, live counters and work
// together at the boundary; post-mark prepends stay ahead of this cursor.
function ntsc_gc_sweep_batch(cb: number, budget: number): number {
  const cycle = mem.readUsize(cb, OFF_MARK_CYCLE);
  const expandos = mem.readUsize(cb, OFF_EXPANDO_ASKED);
  let current = mem.readUsize(cb, OFF_SWEEP_CURSOR);
  let work = 0;
  let dead = 0;
  let bytes = 0;
  while (current !== 0 && work < budget) {
    const next = mem.readUsize(current, HDR_OFF_NEXT);
    if (mem.readU32(current, HDR_OFF_MARKED) !== cycle) {
      const prev = mem.readUsize(current, HDR_OFF_PREV);
      if (prev !== 0) mem.writeUsize(prev, HDR_OFF_NEXT, next);
      else mem.writeUsize(cb, OFF_ALLOCATIONS_HEAD, next);
      if (next !== 0) mem.writeUsize(next, HDR_OFF_PREV, prev);

      const size = mem.readUsize(current, HDR_OFF_ALLOCATION_SIZE);
      dead = dead + 1;
      bytes = bytes + size;
      const chunk = mem.readUsize(current, HDR_OFF_CHUNK);
      if (chunk !== 0) {
        mem.writeUsize(chunk, CHUNK_OFF_LIVE_ALLOCATIONS, mem.readUsize(chunk, CHUNK_OFF_LIVE_ALLOCATIONS) - 1);
        mem.writeUsize(chunk, CHUNK_OFF_LIVE_BYTES, mem.readUsize(chunk, CHUNK_OFF_LIVE_BYTES) - size);
      }
      if (expandos !== 0) ntsc_gc_release_expando(cb, current);
      // Preserve the allocation size for the physical chunk walk.
      mem.writeUsize(current, HDR_OFF_MAGIC, 0);
    }
    current = next;
    work = work + 1;
  }
  mem.writeUsize(cb, OFF_SWEEP_CURSOR, current);
  ntsc_gc_account_sweep(cb, work, dead, bytes);
  return work;
}

function ntsc_gc_account_sweep(cb: number, work: number, dead: number, bytes: number): void {
  mem.writeUsize(cb, OFF_WORK_SWEEP_HEADERS, mem.readUsize(cb, OFF_WORK_SWEEP_HEADERS) + work);
  if (dead !== 0) {
    mem.writeUsize(cb, OFF_WORK_DEAD_HEADERS, mem.readUsize(cb, OFF_WORK_DEAD_HEADERS) + dead);
    mem.writeUsize(cb, OFF_CYCLE_COLLECTED, mem.readUsize(cb, OFF_CYCLE_COLLECTED) + bytes);
    ntsc_counter_add(cb, OFF_CTR_SNAPSHOT_LIVE_ALLOCATIONS, 0 - dead);
    ntsc_counter_add(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES, 0 - bytes);
  }
}

// A synchronous drain starting at mark has no intervening allocations. Visit
// each chunk in address order instead of chasing the allocation list across
// pages. Rebuild that list for future cooperative sweeps before returning.
function ntsc_gc_sweep_chunks(cb: number): void {
  const cycle = mem.readUsize(cb, OFF_MARK_CYCLE);
  const expandos = mem.readUsize(cb, OFF_EXPANDO_ASKED);
  let chunk = mem.readUsize(cb, OFF_CHUNKS_HEAD);
  let head = 0;
  let work = 0;
  let chunks = 0;
  let headers = 0;
  let dead = 0;
  let bytes = 0;
  while (chunk !== 0) {
    let header = chunk + CHUNK_DATA_OFFSET;
    const end = chunk + mem.readUsize(chunk, CHUNK_OFF_USED);
    let gap = header;
    let inspected = 0;
    let survivors = 0;
    let retained = 0;
    while (header + HEADER_SIZE <= end) {
      inspected = inspected + 1;
      const size = mem.readUsize(header, HDR_OFF_ALLOCATION_SIZE);
      if (size === 0) break;
      // Split tails may contain arbitrary mark bits. Check the magic too.
      if (mem.readU32(header, HDR_OFF_MARKED) === cycle &&
          mem.readU32(header, HDR_OFF_MAGIC) === MAGIC_LOW32 &&
          mem.readU32(header, HDR_OFF_MAGIC + 4) === MAGIC_HIGH32) {
        // A survivor proves the chunk cannot be released. Only then can a
        // preceding gap be put on the free list, including pre-existing holes.
        if (gap < header) ntsc_gc_publish_gap(cb, chunk, gap, header - gap);
        gap = header + size;
        mem.writeUsize(header, HDR_OFF_NEXT, head);
        if (head !== 0) mem.writeUsize(head, HDR_OFF_PREV, header);
        head = header;
        survivors = survivors + 1;
        retained = retained + size;
      } else {
        // What was already a hole has no magic, and what is in it is of nobody.
        if (expandos !== 0 &&
            mem.readU32(header, HDR_OFF_MAGIC) === MAGIC_LOW32 &&
            mem.readU32(header, HDR_OFF_MAGIC + 4) === MAGIC_HIGH32) ntsc_gc_release_expando(cb, header);
        mem.writeUsize(header, HDR_OFF_MAGIC, 0);
      }
      header = header + size;
    }
    if (survivors !== 0) {
      if (gap < header) ntsc_gc_publish_gap(cb, chunk, gap, header - gap);
      chunks = chunks + 1;
      headers = headers + inspected;
    }
    const count = mem.readUsize(chunk, CHUNK_OFF_LIVE_ALLOCATIONS);
    work = work + count;
    dead = dead + (count - survivors);
    bytes = bytes + (mem.readUsize(chunk, CHUNK_OFF_LIVE_BYTES) - retained);
    mem.writeUsize(chunk, CHUNK_OFF_LIVE_ALLOCATIONS, survivors);
    mem.writeUsize(chunk, CHUNK_OFF_LIVE_BYTES, retained);
    chunk = mem.readUsize(chunk, CHUNK_OFF_NEXT);
  }
  if (head !== 0) mem.writeUsize(head, HDR_OFF_PREV, 0);
  mem.writeUsize(cb, OFF_ALLOCATIONS_HEAD, head);
  mem.writeUsize(cb, OFF_SWEEP_CURSOR, 0);
  mem.writeUsize(cb, OFF_WORK_REBUILD_CHUNKS, chunks);
  mem.writeUsize(cb, OFF_WORK_REBUILD_HEADERS, headers);
  ntsc_gc_account_sweep(cb, work, dead, bytes);
}

function ntsc_gc_release_one(cb: number, chunk: number): void {
  const next = mem.readUsize(chunk, CHUNK_OFF_NEXT);
  mem.writeUsize(cb, OFF_RELEASE_CURSOR, next);
  mem.writeUsize(cb, OFF_WORK_RELEASE_CHUNKS, mem.readUsize(cb, OFF_WORK_RELEASE_CHUNKS) + 1);
  if (mem.readUsize(chunk, CHUNK_OFF_LIVE_ALLOCATIONS) !== 0) return;

  mem.writeUsize(cb, OFF_WORK_RELEASED_CHUNKS, mem.readUsize(cb, OFF_WORK_RELEASED_CHUNKS) + 1);
  const prev = mem.readUsize(chunk, CHUNK_OFF_PREV);
  if (prev !== 0) mem.writeUsize(prev, CHUNK_OFF_NEXT, next);
  else mem.writeUsize(cb, OFF_CHUNKS_HEAD, next);
  if (next !== 0) mem.writeUsize(next, CHUNK_OFF_PREV, prev);
  if (mem.readUsize(cb, OFF_CURRENT_CHUNK) === chunk) {
    mem.writeUsize(cb, OFF_CURRENT_CHUNK, 0);
  }
  ntsc_pages_remove_chunk(cb, chunk);
  if (
    mem.readUsize(chunk, CHUNK_OFF_CAPACITY) === CHUNK_BYTES &&
    mem.readUsize(cb, OFF_CHUNK_FREELIST_COUNT) < CHUNK_FREELIST_CAP
  ) {
    mem.writeUsize(chunk, CHUNK_OFF_NEXT, mem.readUsize(cb, OFF_CHUNK_FREELIST_HEAD));
    mem.writeUsize(chunk, CHUNK_OFF_PREV, 0);
    mem.writeUsize(cb, OFF_CHUNK_FREELIST_HEAD, chunk);
    mem.writeUsize(cb, OFF_CHUNK_FREELIST_COUNT, mem.readUsize(cb, OFF_CHUNK_FREELIST_COUNT) + 1);
  } else {
    ntsc_gc_page_free(chunk, mem.readUsize(chunk, CHUNK_OFF_CAPACITY));
  }
}

function ntsc_gc_publish_gap(cb: number, chunk: number, header: number, span: number): void {
  mem.writeUsize(header, HDR_OFF_ALLOCATION_SIZE, span);
  mem.writeUsize(header, HDR_OFF_CHUNK, chunk);
  ntsc_free_list_push(cb, header, span);
}

function ntsc_gc_rebuild_publish_run(cb: number): void {
  const header = mem.readUsize(cb, OFF_REBUILD_RUN_HEADER);
  if (header === 0) return;
  const span = mem.readUsize(cb, OFF_REBUILD_RUN_SPAN);
  ntsc_gc_publish_gap(cb, mem.readUsize(cb, OFF_REBUILD_CHUNK), header, span);
  mem.writeUsize(cb, OFF_REBUILD_RUN_HEADER, 0);
  mem.writeUsize(cb, OFF_REBUILD_RUN_SPAN, 0);
}

// Returns 1 after inspecting one physical header, or 0 when rebuild is done.
function ntsc_gc_rebuild_batch(cb: number, budget: number): number {
  let chunk = mem.readUsize(cb, OFF_REBUILD_CHUNK);
  let cursor = mem.readUsize(cb, OFF_REBUILD_CURSOR);
  let used = mem.readUsize(cb, OFF_REBUILD_USED_LIMIT);
  let work = 0;
  let headers = 0;
  while (chunk !== 0 && work < budget) {
    if (cursor === 0) {
      // Freeze the physical upper bound. A mutator may append between steps.
      used = mem.readUsize(chunk, CHUNK_OFF_USED);
      mem.writeUsize(cb, OFF_WORK_REBUILD_CHUNKS, mem.readUsize(cb, OFF_WORK_REBUILD_CHUNKS) + 1);
      cursor = CHUNK_DATA_OFFSET;
      // Exact accounting includes unsplit tails. A full chunk has no free
      // spans to publish, including after any post-mark bump allocations.
      if (mem.readUsize(chunk, CHUNK_OFF_LIVE_BYTES) + CHUNK_DATA_OFFSET === used) {
        // A skipped chunk still costs one step, but inspected no headers.
        cursor = used;
        work = work + 1;
      }
    }
    while (cursor + HEADER_SIZE <= used && work < budget) {
      const header = chunk + cursor;
      const size = mem.readUsize(header, HDR_OFF_ALLOCATION_SIZE);
      headers = headers + 1;
      work = work + 1;
      if (size === 0) {
        cursor = used;
        break;
      }
      cursor = cursor + size;
      if (ntsc_header_magic_ok(header) !== 0) {
        if (mem.readUsize(cb, OFF_REBUILD_RUN_HEADER) !== 0) ntsc_gc_rebuild_publish_run(cb);
      } else if (mem.readUsize(cb, OFF_REBUILD_RUN_HEADER) === 0) {
        mem.writeUsize(cb, OFF_REBUILD_RUN_HEADER, header);
        mem.writeUsize(cb, OFF_REBUILD_RUN_SPAN, size);
      } else {
        mem.writeUsize(cb, OFF_REBUILD_RUN_SPAN, mem.readUsize(cb, OFF_REBUILD_RUN_SPAN) + size);
      }
    }
    if (cursor + HEADER_SIZE > used) {
      ntsc_gc_rebuild_publish_run(cb);
      chunk = mem.readUsize(chunk, CHUNK_OFF_NEXT);
      mem.writeUsize(cb, OFF_REBUILD_CHUNK, chunk);
      cursor = 0;
    }
  }
  mem.writeUsize(cb, OFF_REBUILD_CURSOR, cursor);
  mem.writeUsize(cb, OFF_REBUILD_USED_LIMIT, used);
  mem.writeUsize(cb, OFF_WORK_REBUILD_HEADERS, mem.readUsize(cb, OFF_WORK_REBUILD_HEADERS) + headers);
  return work;
}

function ntsc_gc_schedule_completed_cycle(cb: number): void {
  const kind = mem.readUsize(cb, OFF_CYCLE_SCHEDULE_KIND);
  if (kind === GC_SCHEDULE_NONE) return;
  const live = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
  let interval = AUTO_GC_STARTUP_INTERVAL_BYTES;
  let floor = 0;
  if (kind === GC_SCHEDULE_AUTO) {
    interval = AUTO_GC_INTERVAL_BYTES;
    floor = AUTO_GC_INITIAL_LIVE_BYTES;
  } else if (kind === GC_SCHEDULE_FRAME) {
    interval = AUTO_GC_FRAME_INTERVAL_BYTES;
    floor = AUTO_GC_FRAME_INITIAL_LIVE_BYTES;
  }
  let next = PAYLOAD_MIN_SENTINEL;
  if (PAYLOAD_MIN_SENTINEL - live >= interval) next = live + interval;
  if (next < floor) next = floor;
  mem.writeUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES, next);
}

function ntsc_gc_finish_cycle(cb: number): void {
  const collected = mem.readUsize(cb, OFF_CYCLE_COLLECTED);
  ntsc_counter_add(cb, OFF_CTR_GC_COLLECTED_BYTES, collected);

  // Reset only churn that existed at the atomic mark. Allocations made while
  // sweep/release/rebuild yielded remain visible to the next pacing decision.
  const churn = mem.readUsize(cb, OFF_BYTES_SINCE_GC);
  const atMark = mem.readUsize(cb, OFF_CHURN_AT_MARK);
  mem.writeUsize(cb, OFF_BYTES_SINCE_GC, churn >= atMark ? churn - atMark : 0);
  ntsc_gc_schedule_completed_cycle(cb);

  mem.writeUsize(cb, OFF_CYCLE_SCHEDULE_KIND, GC_SCHEDULE_NONE);
  mem.writeUsize(cb, OFF_INCREMENTAL_PHASE, GC_PHASE_IDLE);
  mem.writeUsize(cb, OFF_GC_RUNNING, 0);
}

// Advances at most maxWork indivisible units after the atomic mark. A unit is
// one header during sweep/rebuild, one release chunk or one fully live chunk skipped at rebuild.
function ntsc_gc_step_run(cb: number, maxWork: number): number {
  let phase = mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
  if (phase === GC_PHASE_IDLE) return GC_STEP_IDLE;
  if (maxWork === 0) return GC_STEP_PENDING;
  if (mem.readUsize(cb, OFF_STEP_RUNNING) !== 0) return GC_STEP_PENDING;
  mem.writeUsize(cb, OFF_STEP_RUNNING, 1);

  let work = 0;
  if (phase === GC_PHASE_MARK_PENDING || phase === GC_PHASE_MARK) {
    // A mark that was halfway starts again: whoever calls this says nothing of what ran since.
    ntsc_gc_begin_mark(cb);
    work = work + 1;
    phase = GC_PHASE_SWEEP;
  }

  while (work < maxWork && phase !== GC_PHASE_IDLE) {
    if (phase === GC_PHASE_SWEEP) {
      if (mem.readUsize(cb, OFF_SWEEP_CURSOR) === 0) {
        mem.writeUsize(cb, OFF_RELEASE_CURSOR, mem.readUsize(cb, OFF_CHUNKS_HEAD));
        mem.writeUsize(cb, OFF_INCREMENTAL_PHASE, GC_PHASE_RELEASE);
        phase = GC_PHASE_RELEASE;
      } else {
        ntsc_gc_phase_clock_begin(cb);
        work = work + ntsc_gc_sweep_batch(cb, maxWork - work);
        ntsc_gc_phase_add_us(cb, OFF_PHASE_SWEEP_US);
      }
    } else if (phase === GC_PHASE_RELEASE) {
      if (mem.readUsize(cb, OFF_RELEASE_CURSOR) === 0) {
        mem.writeUsize(cb, OFF_REBUILD_CHUNK, mem.readUsize(cb, OFF_CHUNKS_HEAD));
        mem.writeUsize(cb, OFF_REBUILD_CURSOR, 0);
        mem.writeUsize(cb, OFF_REBUILD_RUN_HEADER, 0);
        mem.writeUsize(cb, OFF_REBUILD_RUN_SPAN, 0);
        mem.writeUsize(cb, OFF_INCREMENTAL_PHASE, GC_PHASE_REBUILD);
        phase = GC_PHASE_REBUILD;
      } else {
        ntsc_gc_phase_clock_begin(cb);
        while (work < maxWork && mem.readUsize(cb, OFF_RELEASE_CURSOR) !== 0) {
          ntsc_gc_release_one(cb, mem.readUsize(cb, OFF_RELEASE_CURSOR));
          work = work + 1;
        }
        ntsc_gc_phase_add_us(cb, OFF_PHASE_RELEASE_US);
      }
    } else if (phase === GC_PHASE_REBUILD) {
      ntsc_gc_phase_clock_begin(cb);
      work = work + ntsc_gc_rebuild_batch(cb, maxWork - work);
      ntsc_gc_phase_add_us(cb, OFF_PHASE_REBUILD_US);
      if (mem.readUsize(cb, OFF_REBUILD_CHUNK) === 0) {
        ntsc_gc_finish_cycle(cb);
        phase = GC_PHASE_IDLE;
      }
    }
    phase = mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
  }

  mem.writeUsize(cb, OFF_STEP_RUNNING, 0);
  return phase === GC_PHASE_IDLE ? GC_STEP_COMPLETE : GC_STEP_PENDING;
}

// Synchronous compatibility body. If a cooperative cycle is already in
// progress, manual collection drains that same snapshot before returning.
function ntsc_gc_collect_run(cb: number): number {
  if (mem.readUsize(cb, OFF_STEP_RUNNING) !== 0) return 0;
  if (mem.readUsize(cb, OFF_INCREMENTAL_PHASE) === GC_PHASE_IDLE) {
    ntsc_gc_request_run(cb, GC_SCHEDULE_NONE);
  }
  // Never rescan a partially stepped heap: objects allocated since its
  // mark are protected by the saved list cursor, not by a mark bit.
  const phase = mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
  if (phase === GC_PHASE_MARK_PENDING || phase === GC_PHASE_MARK) {
    mem.writeUsize(cb, OFF_STEP_RUNNING, 1);
    ntsc_gc_begin_mark(cb);
    ntsc_gc_phase_clock_begin(cb);
    ntsc_gc_sweep_chunks(cb);
    ntsc_gc_phase_add_us(cb, OFF_PHASE_SWEEP_US);
    ntsc_gc_phase_clock_begin(cb);
    mem.writeUsize(cb, OFF_RELEASE_CURSOR, mem.readUsize(cb, OFF_CHUNKS_HEAD));
    while (mem.readUsize(cb, OFF_RELEASE_CURSOR) !== 0) {
      ntsc_gc_release_one(cb, mem.readUsize(cb, OFF_RELEASE_CURSOR));
    }
    ntsc_gc_phase_add_us(cb, OFF_PHASE_RELEASE_US);
    ntsc_gc_finish_cycle(cb);
    mem.writeUsize(cb, OFF_STEP_RUNNING, 0);
  }
  while (mem.readUsize(cb, OFF_INCREMENTAL_PHASE) !== GC_PHASE_IDLE) {
    ntsc_gc_step_run(cb, 65536);
  }
  return mem.readUsize(cb, OFF_CYCLE_COLLECTED);
}

@abi("value", "raw-return")
function ntsc_gc_live_bytes(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
}

@abi("value", "raw-return")
function ntsc_gc_auto_threshold_bytes(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return mem.readUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES);
}

// Current/last completed collection telemetry. Unknown selector ids return 0
// so older/newer hosts can probe capabilities safely.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_telemetry(selector: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  // Compare with raw literals, not top-level selector constants. The compiler's
  // module initializer table is flat, while this function is a raw-parameter
  // ABI entry; keeping selector ids local prevents another woven module from
  // changing their lane representation or initializer slot.
  if (selector === 1) return mem.readUsize(cb, OFF_PHASE_MARK_US);
  if (selector === 2) return mem.readUsize(cb, OFF_PHASE_SWEEP_US);
  if (selector === 3) return mem.readUsize(cb, OFF_PHASE_RELEASE_US);
  if (selector === 4) return mem.readUsize(cb, OFF_PHASE_REBUILD_US);
  if (selector === 5) return mem.readUsize(cb, OFF_WORK_ROOT_WORDS);
  if (selector === 6) return mem.readUsize(cb, OFF_WORK_MARK_VALUES);
  if (selector === 7) return mem.readUsize(cb, OFF_WORK_MARKED_ALLOCATIONS);
  if (selector === 8) return mem.readUsize(cb, OFF_WORK_MARK_SLOTS);
  if (selector === 9) return mem.readUsize(cb, OFF_WORK_SWEEP_HEADERS);
  if (selector === 10) return mem.readUsize(cb, OFF_WORK_DEAD_HEADERS);
  if (selector === 11) return mem.readUsize(cb, OFF_WORK_RELEASE_CHUNKS);
  if (selector === 12) return mem.readUsize(cb, OFF_WORK_RELEASED_CHUNKS);
  if (selector === 13) return mem.readUsize(cb, OFF_WORK_REBUILD_CHUNKS);
  if (selector === 14) return mem.readUsize(cb, OFF_WORK_REBUILD_HEADERS);
  return 0;
}

function ntsc_gc_last_telemetry_read(offset: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return mem.readUsize(cb, offset);
}

// Fixed no-parameter diagnostic entries. They deliberately duplicate the
// selector view above: hosts with a raw/JNI scalar bridge can read a snapshot
// without trusting parameter tagging at that outer boundary.
@abi("value", "raw-return")
function ntsc_gc_last_mark_us(): number {
  return ntsc_gc_last_telemetry_read(OFF_PHASE_MARK_US);
}
@abi("value", "raw-return")
function ntsc_gc_last_sweep_us(): number {
  return ntsc_gc_last_telemetry_read(OFF_PHASE_SWEEP_US);
}
@abi("value", "raw-return")
function ntsc_gc_last_release_us(): number {
  return ntsc_gc_last_telemetry_read(OFF_PHASE_RELEASE_US);
}
@abi("value", "raw-return")
function ntsc_gc_last_rebuild_us(): number {
  return ntsc_gc_last_telemetry_read(OFF_PHASE_REBUILD_US);
}
@abi("value", "raw-return")
function ntsc_gc_last_root_words(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_ROOT_WORDS);
}
@abi("value", "raw-return")
function ntsc_gc_last_mark_values(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_MARK_VALUES);
}
@abi("value", "raw-return")
function ntsc_gc_last_marked_allocations(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_MARKED_ALLOCATIONS);
}
@abi("value", "raw-return")
function ntsc_gc_last_mark_slots(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_MARK_SLOTS);
}
@abi("value", "raw-return")
function ntsc_gc_last_sweep_headers(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_SWEEP_HEADERS);
}
@abi("value", "raw-return")
function ntsc_gc_last_dead_headers(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_DEAD_HEADERS);
}
@abi("value", "raw-return")
function ntsc_gc_last_release_chunks(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_RELEASE_CHUNKS);
}
@abi("value", "raw-return")
function ntsc_gc_last_released_chunks(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_RELEASED_CHUNKS);
}
@abi("value", "raw-return")
function ntsc_gc_last_rebuild_chunks(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_REBUILD_CHUNKS);
}
@abi("value", "raw-return")
function ntsc_gc_last_rebuild_headers(): number {
  return ntsc_gc_last_telemetry_read(OFF_WORK_REBUILD_HEADERS);
}

// Opt-in compatibility gate. Disabled preserves the legacy synchronous auto
// collector. Enabled turns allocator/frame pacing triggers into request-only
// operations; a safepoint must call ntsc_gc_step to advance the cycle.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_set_cooperative(enabled: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  if (mem.readUsize(cb, OFF_STEP_RUNNING) !== 0) {
    return mem.readUsize(cb, OFF_COOPERATIVE);
  }
  if (enabled === 0) {
    // Legacy mode has no partially published free-list state. Finish an active
    // cooperative snapshot before making synchronous auto collection visible.
    if (mem.readUsize(cb, OFF_INCREMENTAL_PHASE) !== GC_PHASE_IDLE) {
      ntsc_gc_collect_run(cb);
    }
    mem.writeUsize(cb, OFF_COOPERATIVE, 0);
    return 0;
  }
  mem.writeUsize(cb, OFF_COOPERATIVE, 1);
  return 1;
}

@abi("value", "raw-return")
function ntsc_gc_request(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return GC_STEP_IDLE;
  return ntsc_gc_request_run(cb, GC_SCHEDULE_NONE);
}

// Gives the empty chunks kept for the next allocations back to the system. Returns how many bytes that was. For a host with nothing to do
// after a cycle: the next chunks cost a call to the system each.
@abi("value", "raw-return")
function ntsc_gc_trim(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  let chunk = mem.readUsize(cb, OFF_CHUNK_FREELIST_HEAD);
  let bytes = 0;
  while (chunk !== 0) {
    const next = mem.readUsize(chunk, CHUNK_OFF_NEXT);
    const capacity = mem.readUsize(chunk, CHUNK_OFF_CAPACITY);
    ntsc_gc_page_free(chunk, capacity);
    bytes = bytes + capacity;
    chunk = next;
  }
  mem.writeUsize(cb, OFF_CHUNK_FREELIST_HEAD, 0);
  mem.writeUsize(cb, OFF_CHUNK_FREELIST_COUNT, 0);
  return bytes;
}

@abi("value", "raw-return")
function ntsc_gc_pending(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return mem.readUsize(cb, OFF_INCREMENTAL_PHASE) === GC_PHASE_IDLE ? 0 : 1;
}

@abi("value", "raw-return")
function ntsc_gc_phase(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return GC_PHASE_IDLE;
  return mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
}

// Status: 0 = idle/no request, 1 = pending, 2 = completed by this call.
// maxWork counts one header (sweep/rebuild) or one chunk (release); the atomic
// mark is one indivisible unit and is intentionally reported separately by
// phase telemetry because it cannot honor a time/work slice.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_step(maxWork: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return GC_STEP_IDLE;
  return ntsc_gc_step_run(cb, maxWork);
}

// The same for a host with nothing else to do: the mark goes in pieces too. ENTRIES: see ntsc_gc_mark_piece. MAXWORK counts words read there.
@abi("value", "raw-param", "raw-return")
function ntsc_gc_step_still(maxWork: number, entries: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return GC_STEP_IDLE;
  const phase = mem.readUsize(cb, OFF_INCREMENTAL_PHASE);
  if (phase !== GC_PHASE_MARK_PENDING && phase !== GC_PHASE_MARK) return ntsc_gc_step_run(cb, maxWork);
  if (maxWork === 0 || mem.readUsize(cb, OFF_STEP_RUNNING) !== 0) return GC_STEP_PENDING;
  mem.writeUsize(cb, OFF_STEP_RUNNING, 1);
  ntsc_gc_mark_piece(cb, maxWork, entries);
  mem.writeUsize(cb, OFF_STEP_RUNNING, 0);
  return GC_STEP_PENDING;
}

// Exported entry (C L604): full mark-sweep, returns collected bytes.
@abi("value", "raw-return")
function ntsc_gc_collect(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_gc_collect_run(cb);
}

// Internal body of the auto trigger (C L656-678 sans the ignored reason).
function ntsc_gc_collect_auto(cb: number): number {
  const live_before = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
  if (live_before < mem.readUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES)) return 0;
  if (mem.readUsize(cb, OFF_GC_RUNNING) !== 0) return 0;

  const collected = ntsc_gc_collect_run(cb);
  const live_after = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);

  // P1.B/B3: schedule the next collect a fixed interval above the post-collect
  // live set. C clamps at UINT64_MAX; the tagged-int analog is the 2^59
  // sentinel (unreachable — live_after would have to approach 576 PB, and the
  // subtraction below is comparison slop only, never stored).
  let next_auto = 0;
  if (PAYLOAD_MIN_SENTINEL - live_after < AUTO_GC_INTERVAL_BYTES) {
    next_auto = PAYLOAD_MIN_SENTINEL;
  } else {
    next_auto = live_after + AUTO_GC_INTERVAL_BYTES;
  }
  if (next_auto < AUTO_GC_INITIAL_LIVE_BYTES) {
    next_auto = AUTO_GC_INITIAL_LIVE_BYTES;
  }
  mem.writeUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES, next_auto);
  return collected;
}

// Exported entry (C L656). `reason` is ignored exactly as in the C
// ((void)reason) and MUST NOT be touched: C callers pass a raw char*, which is
// not a valid Value.
@abi("value", "raw-return")
function ntsc_gc_collect_auto_if_needed(reason: number): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  return ntsc_gc_collect_auto(cb);
}

// A permanent absolute cap would request another collection every idle frame
// whenever the reachable heap alone exceeds it. Preserve the schedule set by
// the previous drain, including cooperative completion, after the handoff.
@abi("value", "raw-return")
function ntsc_gc_collect_auto_frame(): number {
  const cb = ntsc_gc_ensure_init();
  if (cb === 0) return 0;
  const live_before = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
  let threshold = mem.readUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES);
  if (mem.readUsize(cb, OFF_FRAME_PACING_ACTIVE) === 0) {
    mem.writeUsize(cb, OFF_FRAME_PACING_ACTIVE, 1);
    if (threshold > AUTO_GC_FRAME_LIVE_BYTES) threshold = AUTO_GC_FRAME_LIVE_BYTES;
  }
  const churn = mem.readUsize(cb, OFF_BYTES_SINCE_GC);
  if (live_before < threshold && churn < AUTO_GC_FRAME_CHURN_BYTES) return 0;
  if (mem.readUsize(cb, OFF_COOPERATIVE) !== 0) {
    ntsc_gc_request_run(cb, GC_SCHEDULE_FRAME);
    return 0;
  }
  if (mem.readUsize(cb, OFF_GC_RUNNING) !== 0) return 0;

  const collected = ntsc_gc_collect_run(cb);
  const live_after = ntsc_counter_read(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES);
  let next_auto = 0;
  if (PAYLOAD_MIN_SENTINEL - live_after < AUTO_GC_FRAME_INTERVAL_BYTES) {
    next_auto = PAYLOAD_MIN_SENTINEL;
  } else {
    next_auto = live_after + AUTO_GC_FRAME_INTERVAL_BYTES;
  }
  if (next_auto < AUTO_GC_FRAME_INITIAL_LIVE_BYTES) {
    next_auto = AUTO_GC_FRAME_INITIAL_LIVE_BYTES;
  }
  mem.writeUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES, next_auto);
  return collected;
}

// --- Init ---

// Allocates and zero-fills the CB, seeds the C globals' initial values, and
// caches the 10 telemetry counter addresses + gc-roots markers + capture-shim
// address. Idempotent; returns the CB base (0 only if posix_memalign fails, in
// which case every entry point degrades to the C's mmap-failure behavior:
// alloc returns NULL). Fully allocation-free: stack bounds are no longer
// queried here — the ntsc_gc_query_stack_bounds asm shim provides them fresh
// on every collect (see ntsc_gc_mark_stack_roots).
//
// Symbol-name note: the BSS labels below are spelled with their leading
// underscore ("_ntsc_..."), which is the literal label the asm builder emits
// on BOTH formats. Mach-O keeps an already-underscored name unchanged and ELF
// uses it verbatim, so one spelling resolves on darwin and android alike (an
// underscore-less name would only resolve on Mach-O, where the mangler
// prepends the underscore).
function ntsc_gc_ensure_init(): number {
  return g_gc !== 0 ? g_gc : ntsc_gc_create();
}

function ntsc_gc_create(): number {
  // Bootstrap out-slot for the CB's own page allocation: the ntsc_gc_cycles
  // BSS counter, which is guaranteed 0 (no collect can precede init) and is
  // restored to 0 immediately after.
  const boot = foreign.symbolAddress("_ntsc_gc_cycles");
  mem.writeUsize(boot, 0, 0);
  ntsc_gc_page_alloc(boot, CB_SIZE);
  const cb = mem.readUsize(boot, 0);
  mem.writeUsize(boot, 0, 0);
  if (cb === 0) return 0;
  mem.fill(cb, 0, CB_SIZE);

  // C static initializers (all other fields are 0).
  mem.writeUsize(cb, OFF_PAYLOAD_MIN, PAYLOAD_MIN_SENTINEL);
  // Comeca no marcapasso de STARTUP; o de fronteira de quadro reescreve isto na
  // primeira vez que roda (e no darwin, que nao tem quadros, ele fica valendo).
  mem.writeUsize(cb, OFF_NEXT_AUTO_GC_LIVE_BYTES, AUTO_GC_STARTUP_LIVE_BYTES);

  // Cache the 10 dlsym-visible counter addresses (BSS symbols emitted by the
  // asm builder; spec §3 option b). Underscore spelling: see the header note.
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_ALLOCATIONS, foreign.symbolAddress("_ntsc_memory_snapshot_allocations"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_BYTES, foreign.symbolAddress("_ntsc_memory_snapshot_bytes"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_HEAP_ALLOCATIONS, foreign.symbolAddress("_ntsc_memory_snapshot_heap_allocations"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_HEAP_BYTES, foreign.symbolAddress("_ntsc_memory_snapshot_heap_bytes"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_RAW_ALLOCATIONS, foreign.symbolAddress("_ntsc_memory_snapshot_raw_allocations"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_RAW_BYTES, foreign.symbolAddress("_ntsc_memory_snapshot_raw_bytes"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_LIVE_ALLOCATIONS, foreign.symbolAddress("_ntsc_memory_snapshot_live_allocations"));
  mem.writeUsize(cb, OFF_CTR_SNAPSHOT_LIVE_BYTES, foreign.symbolAddress("_ntsc_memory_snapshot_live_bytes"));
  mem.writeUsize(cb, OFF_CTR_GC_CYCLES, foreign.symbolAddress("_ntsc_gc_cycles"));
  mem.writeUsize(cb, OFF_CTR_GC_COLLECTED_BYTES, foreign.symbolAddress("_ntsc_gc_collected_bytes"));

  // Static-root window markers + capture shim (in-image symbols; the shims are
  // function labels, which carry no underscore on ELF — see the header note).
  mem.writeUsize(cb, OFF_ROOTS_START_ADDR, foreign.symbolAddress("_ntsc_gc_roots_start"));
  mem.writeUsize(cb, OFF_ROOTS_END_ADDR, foreign.symbolAddress("_ntsc_gc_roots_end"));
  mem.writeUsize(cb, OFF_HOST_ENTRIES_ADDR, foreign.symbolAddress("_ntsc_host_entries"));
  mem.writeUsize(cb, OFF_MARK_CYCLE, 1);
  mem.writeUsize(cb, OFF_CAPTURE_SHIM_ADDR, foreign.symbolAddress("ntsc_gc_capture_registers"));

  g_gc = cb;
  return cb;
}

// Exported entry: idempotent init, returns the CB base as a tagged int.
@abi("value")
function ntsc_gc_init(): number {
  return ntsc_gc_ensure_init();
}
