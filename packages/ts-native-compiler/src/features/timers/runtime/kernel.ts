/**
 * Self-hosted timer kernel — a TypeScript port of
 * packages/ts-native-compiler/src/runtime/timers/ntsc_timer_runtime.c, compiled by ntsc
 * itself. Woven in place of the C file when the timers feature is self-hosted
 * (selfHostRuntime.timers). Preserves the exact exported symbol contract:
 *   - 8 @abi("value") entry points (ntsc_timer_*_runtime), called by generated
 *     code via emitRuntimeValueCall (tagged Values in/out, no TS env);
 *   - 2 C ABI host-wake functions (ntsc_timer_wait_ready_host /
 *     ntsc_timer_shutdown_waiters, registered with abi.c), called from a host
 *     thread by C/dlsym;
 *   - the C ABI pthread worker (ntsc_timer_thread_main, abi.c).
 *
 * The module is in the raw lane ("use raw"): no function here allocates.
 *
 * All state shared with the pthread worker lives in one malloc'd control block
 * (CB) and separately-malloc'd dynamic arrays whose base pointers live in the CB.
 * The only TS module global is g_cb (the CB base), written once on the main
 * thread before the worker exists. The worker receives the CB via its `arg`.
 *
 * Simplifications vs. the C kernel: a single clock (CLOCK_REALTIME, portable id
 * 0 on macOS/Linux/Android) is used for both "now" and the condvar deadline, and
 * deadlines are stored as absolute realtime nanoseconds — removing the C's
 * monotonic/realtime dual-clock recompute and the per-platform CLOCK_MONOTONIC
 * id. Timer semantics (ordering, tiebreak, repeat, cancel) are preserved.
 */
import { mem } from "native:mem";
import { foreign, abi } from "native:ffi";
import type { ptr, usize, i32 } from "native:ffi";
import { timerPageAlloc, timerPageFree } from "./pages.ts";

// Every number here is a machine word, not a Value. The timer thread and the
// waiter thread of a host run this code while the program allocates and
// collects on its own thread; in the Value lane the C entry of
// `ntsc_timer_thread_main` boxed its argument with `ntsc_alloc_heap`, a race
// with the collector that turned the control block into garbage (SIGSEGV at a
// small address, about 1 run in 6 of an app with many timers). The value-ABI
// entries at the end untag their arguments and tag what they return.
"use raw";

const c = foreign.lib("c");
// Anonymous pages come from `pages.ts` (mmap; `pages.windows.ts` uses VirtualAlloc): see the
// note there on why not malloc.
const pthread_create = c.fn<(t: ptr<"void">, a: ptr<"void">, f: ptr<"void">, arg: ptr<"void">) => i32>("pthread_create");
const pthread_join = c.fn<(t: ptr<"void">, r: ptr<"void">) => i32>("pthread_join");
const pthread_mutex_init = c.fn<(m: ptr<"void">, a: ptr<"void">) => i32>("pthread_mutex_init");
const pthread_mutex_lock = c.fn<(m: ptr<"void">) => i32>("pthread_mutex_lock");
const pthread_mutex_unlock = c.fn<(m: ptr<"void">) => i32>("pthread_mutex_unlock");
const pthread_cond_init = c.fn<(cd: ptr<"void">, a: ptr<"void">) => i32>("pthread_cond_init");
const pthread_cond_broadcast = c.fn<(cd: ptr<"void">) => i32>("pthread_cond_broadcast");
const pthread_cond_wait = c.fn<(cd: ptr<"void">, m: ptr<"void">) => i32>("pthread_cond_wait");
const pthread_cond_timedwait = c.fn<(cd: ptr<"void">, m: ptr<"void">, ts: ptr<"void">) => i32>("pthread_cond_timedwait");
const clock_gettime = c.fn<(clk: i32, tp: ptr<"void">) => i32>("clock_gettime");

const CLOCK_REALTIME = 0;
const US_PER_SEC = 1000000;

// --- Control block layout (single calloc block) ---
export const OFF_MUTEX = 0; // 64 bytes slack (max pthread_mutex_t = 64 on macOS)
export const OFF_COND = 64; // 64 bytes slack
const OFF_NEXT_ID = 128; // usize, init 1
const OFF_SEQUENCE = 136; // usize, init 1
const OFF_ACTIVE_COUNT = 144; // usize
const OFF_SHUTDOWN = 152; // u32
const OFF_THREAD_START = 156; // u32
const OFF_TABLE_PTR = 160; // usize -> the records, TIMER_SIZE each
const OFF_TABLE_CAP = 168; // usize, records; a power of two
const OFF_HEAP_PTR = 176; // usize -> heap entries (32B each)
const OFF_HEAP_LEN = 184; // usize
const OFF_HEAP_CAP = 192; // usize
export const OFF_READY_PTR = 200; // usize -> ready entries (8B each)
export const OFF_READY_HEAD = 208; // usize
export const OFF_READY_LEN = 216; // usize
const OFF_READY_CAP = 224; // usize
const OFF_THREAD = 232; // pthread_t handle (16B slack)
const OFF_TS_MONO = 248; // 16B timespec scratch (now)
const OFF_TS_WAIT = 264; // 16B timespec scratch (condwait deadline)
const OFF_POP_SCRATCH = 280; // 32B heap-pop out-param scratch
// Nome qualificado de proposito: `const` de topo com o mesmo nome em modulos
// diferentes COLIDEM no ntsc (o mapa nome->slot e plano para o programa inteiro)
// e o ultimo vence. Este kernel e o do GC (runtime/gc/kernel.ts) sao tecidos no
// MESMO .so e os dois declaravam `CB_SIZE`: o GC (720) passava a ler 320 e
// alocava/zerava menos da metade do control block que usa ate o offset 608 —
// escrita fora da alocacao em todo build shared. Enquanto o compilador nao tiver
// escopo de modulo, nome de topo aqui precisa ser unico no .so inteiro.
const OFF_TABLE_LEN = 312; // usize, records in use
const OFF_HEAP_STALE = 320; // usize, entries of the heap that no longer say when a timer runs
const TIMER_CB_SIZE = 336;

// Record of a timer: id@0 delay@8 interval@16 deadline@24 (microseconds)
//   generation@32 repeat@40(u32) active@44(u32)
// It is in the table by its id (open addressing, id 0 is a free place) from the moment it is made until it is cancelled or, when it runs once,
// taken to run. Ids only grow and are never used again. A record moves when another one goes away: an address is good until the lock is let go.
const TIMER_SIZE = 48;
const TIMER_TABLE_INITIAL = 256;
// Heap entry (32B): id@0 generation@8 deadline_ns@16 sequence@24
const HEAP_ENTRY_SIZE = 32;
// Ready entry (8B): id@0
export const READY_ENTRY_SIZE = 8;

// TS module global: the CB base (written once on the main thread).
let g_cb: number = 0;

function pageAlloc(size: number): number {
  return timerPageAlloc(size);
}

// Grow-by-copy replacement for realloc: fresh anonymous pages, copy the live
// bytes, unmap the old block (old sizes are always known from the CB caps).
function pageGrow(oldPtr: number, oldBytes: number, newBytes: number): number {
  const p = pageAlloc(newBytes);
  if (p === 0) return 0;
  if (oldPtr !== 0 && oldBytes > 0) {
    mem.copy(p, oldPtr, oldBytes);
    timerPageFree(oldPtr, oldBytes);
  }
  return p;
}

export function ensureInit(): number {
  if (g_cb !== 0) return g_cb;
  const cb = pageAlloc(TIMER_CB_SIZE);
  pthread_mutex_init(cb + OFF_MUTEX, 0);
  pthread_cond_init(cb + OFF_COND, 0);
  mem.writeUsize(cb, OFF_NEXT_ID, 1);
  mem.writeUsize(cb, OFF_SEQUENCE, 1);
  g_cb = cb;
  return cb;
}

// Before any other thread exists: a host's waiter and the program's first timer
// would otherwise race to create it.
ensureInit();

function lockCB(cb: number): void {
  pthread_mutex_lock(cb + OFF_MUTEX);
}
function unlockCB(cb: number): void {
  pthread_mutex_unlock(cb + OFF_MUTEX);
}
function broadcast(cb: number): void {
  pthread_cond_broadcast(cb + OFF_COND);
}

// --- Timer table / record accessors ---
// Where a record goes when its place is free. Ids are one after the other: by their last bits a thousand timers would be one run of the table, which
// each cancel walks to its end. An odd factor puts them apart and gives those of a table a place each.
function timerHome(id: number, mask: number): number {
  return (id * 40503) & mask;
}
export function findLocked(cb: number, id: number): number {
  const cap = mem.readUsize(cb, OFF_TABLE_CAP);
  if (id === 0 || cap === 0) return 0;
  const table = mem.readUsize(cb, OFF_TABLE_PTR);
  let at = timerHome(id, cap - 1);
  for (;;) {
    const record = table + at * TIMER_SIZE;
    const held = mem.readUsize(record, 0);
    if (held === id) return record;
    if (held === 0) return 0;
    at = (at + 1) & (cap - 1);
  }
}
// The free place where ID goes.
function timerPlace(table: number, cap: number, id: number): number {
  let at = timerHome(id, cap - 1);
  while (mem.readUsize(table, at * TIMER_SIZE) !== 0) at = (at + 1) & (cap - 1);
  return table + at * TIMER_SIZE;
}
// A new record for ID, all zeros but its id. 0 without memory.
function addLocked(cb: number, id: number): number {
  const cap = mem.readUsize(cb, OFF_TABLE_CAP);
  const len = mem.readUsize(cb, OFF_TABLE_LEN);
  if (len * 4 >= cap * 3) {
    const next = cap === 0 ? TIMER_TABLE_INITIAL : cap * 2;
    const grown = pageAlloc(next * TIMER_SIZE);
    if (grown === 0) return 0;
    const old = mem.readUsize(cb, OFF_TABLE_PTR);
    let at = 0;
    while (at < cap) {
      const record = old + at * TIMER_SIZE;
      const held = mem.readUsize(record, 0);
      if (held !== 0) mem.copy(timerPlace(grown, next, held), record, TIMER_SIZE);
      at = at + 1;
    }
    if (old !== 0) timerPageFree(old, cap * TIMER_SIZE);
    mem.writeUsize(cb, OFF_TABLE_PTR, grown);
    mem.writeUsize(cb, OFF_TABLE_CAP, next);
  }
  const t = timerPlace(mem.readUsize(cb, OFF_TABLE_PTR), mem.readUsize(cb, OFF_TABLE_CAP), id);
  mem.fill(t, 0, TIMER_SIZE);
  mem.writeUsize(t, 0, id);
  mem.writeUsize(cb, OFF_TABLE_LEN, len + 1);
  return t;
}
// Takes the record at T away. The ones after it that are not where their id says come back, so that a search never stops early.
function removeLocked(cb: number, t: number): void {
  const table = mem.readUsize(cb, OFF_TABLE_PTR);
  const mask = mem.readUsize(cb, OFF_TABLE_CAP) - 1;
  let hole = (t - table) / TIMER_SIZE;
  let at = (hole + 1) & mask;
  for (;;) {
    const record = table + at * TIMER_SIZE;
    const held = mem.readUsize(record, 0);
    if (held === 0) break;
    if (((at - timerHome(held, mask)) & mask) >= ((at - hole) & mask)) {
      mem.copy(table + hole * TIMER_SIZE, record, TIMER_SIZE);
      hole = at;
    }
    at = (at + 1) & mask;
  }
  mem.writeUsize(table, hole * TIMER_SIZE, 0);
  mem.writeUsize(cb, OFF_TABLE_LEN, mem.readUsize(cb, OFF_TABLE_LEN) - 1);
}

// --- Min-heap by (deadline_ns, sequence) ---
function heapLess(hp: number, i: number, j: number): number {
  const di = mem.readUsize(hp, i * HEAP_ENTRY_SIZE + 16);
  const dj = mem.readUsize(hp, j * HEAP_ENTRY_SIZE + 16);
  if (di < dj) return 1;
  if (di > dj) return 0;
  const si = mem.readUsize(hp, i * HEAP_ENTRY_SIZE + 24);
  const sj = mem.readUsize(hp, j * HEAP_ENTRY_SIZE + 24);
  return si < sj ? 1 : 0;
}
function heapSwap(hp: number, i: number, j: number): void {
  // Swap two 32B entries via the tail scratch is overkill; swap word-by-word.
  const ai = i * HEAP_ENTRY_SIZE;
  const aj = j * HEAP_ENTRY_SIZE;
  let k = 0;
  while (k < HEAP_ENTRY_SIZE) {
    const a = mem.readUsize(hp, ai + k);
    const b = mem.readUsize(hp, aj + k);
    mem.writeUsize(hp, ai + k, b);
    mem.writeUsize(hp, aj + k, a);
    k = k + 8;
  }
}
function heapReserve(cb: number, len: number): void {
  const cap = mem.readUsize(cb, OFF_HEAP_CAP);
  if (len <= cap) return;
  let next = cap === 0 ? 64 : cap;
  while (next < len) next = next * 2;
  const p = pageGrow(
    mem.readUsize(cb, OFF_HEAP_PTR),
    cap * HEAP_ENTRY_SIZE,
    next * HEAP_ENTRY_SIZE,
  );
  if (p === 0) return;
  mem.writeUsize(cb, OFF_HEAP_PTR, p);
  mem.writeUsize(cb, OFF_HEAP_CAP, next);
}
// Whether the new entry is the next to run.
function heapPush(cb: number, id: number, gen: number, deadline: number, seq: number): boolean {
  const len = mem.readUsize(cb, OFF_HEAP_LEN);
  heapReserve(cb, len + 1);
  const hp = mem.readUsize(cb, OFF_HEAP_PTR);
  let i = len;
  mem.writeUsize(hp, i * HEAP_ENTRY_SIZE + 0, id);
  mem.writeUsize(hp, i * HEAP_ENTRY_SIZE + 8, gen);
  mem.writeUsize(hp, i * HEAP_ENTRY_SIZE + 16, deadline);
  mem.writeUsize(hp, i * HEAP_ENTRY_SIZE + 24, seq);
  mem.writeUsize(cb, OFF_HEAP_LEN, len + 1);
  while (i > 0) {
    const parent = (i - 1) / 2;
    if (heapLess(hp, i, parent) === 0) break;
    heapSwap(hp, i, parent);
    i = parent;
  }
  return i === 0;
}
function heapSink(hp: number, len: number, from: number): void {
  let i = from;
  for (;;) {
    const l = i * 2 + 1;
    const r = l + 1;
    let best = i;
    if (l < len && heapLess(hp, l, best) === 1) best = l;
    if (r < len && heapLess(hp, r, best) === 1) best = r;
    if (best === i) return;
    heapSwap(hp, i, best);
    i = best;
  }
}
function heapPop(cb: number, outBuf: number): void {
  const hp = mem.readUsize(cb, OFF_HEAP_PTR);
  mem.copy(outBuf, hp, HEAP_ENTRY_SIZE);
  let len = mem.readUsize(cb, OFF_HEAP_LEN) - 1;
  mem.writeUsize(cb, OFF_HEAP_LEN, len);
  if (len > 0) {
    mem.copy(hp, hp + len * HEAP_ENTRY_SIZE, HEAP_ENTRY_SIZE);
    heapSink(hp, len, 0);
  }
}
// An entry no longer counts. When most of them do not, they go: a timer of 24 days that was cancelled, or one put off at every key, would stay
// there until its time.
function heapForget(cb: number): void {
  const stale = mem.readUsize(cb, OFF_HEAP_STALE) + 1;
  const len = mem.readUsize(cb, OFF_HEAP_LEN);
  mem.writeUsize(cb, OFF_HEAP_STALE, stale);
  if (stale < 64 || stale * 2 < len) return;
  const hp = mem.readUsize(cb, OFF_HEAP_PTR);
  let kept = 0;
  let at = 0;
  while (at < len) {
    const entry = hp + at * HEAP_ENTRY_SIZE;
    if (entryIsStale(cb, entry) === 0) {
      if (kept !== at) mem.copy(hp + kept * HEAP_ENTRY_SIZE, entry, HEAP_ENTRY_SIZE);
      kept = kept + 1;
    }
    at = at + 1;
  }
  mem.writeUsize(cb, OFF_HEAP_LEN, kept);
  mem.writeUsize(cb, OFF_HEAP_STALE, 0);
  let parent = kept / 2;
  while (parent > 0) {
    parent = parent - 1;
    heapSink(hp, kept, parent);
  }
}

// --- Ready ring ---
function readyCount(cb: number): number {
  return mem.readUsize(cb, OFF_READY_LEN) - mem.readUsize(cb, OFF_READY_HEAD);
}
// The LIVE entries after HEAD go to the start. One by one: the two places overlap, and mem.copy is memcpy.
function readyCompact(cb: number, head: number, live: number): void {
  const rp = mem.readUsize(cb, OFF_READY_PTR);
  let at = 0;
  while (at < live) {
    mem.writeUsize(rp, at * READY_ENTRY_SIZE, mem.readUsize(rp, (head + at) * READY_ENTRY_SIZE));
    at = at + 1;
  }
  mem.writeUsize(cb, OFF_READY_LEN, live);
  mem.writeUsize(cb, OFF_READY_HEAD, 0);
}
function readyReserve(cb: number, len: number): number {
  const cap = mem.readUsize(cb, OFF_READY_CAP);
  if (len <= cap) return 1;
  const head = mem.readUsize(cb, OFF_READY_HEAD);
  const live = mem.readUsize(cb, OFF_READY_LEN) - head;
  if (head > 0 && live + 1 <= cap) {
    readyCompact(cb, head, live);
    return 1;
  }
  let next = cap === 0 ? 64 : cap;
  while (next < len) next = next * 2;
  const p = pageGrow(
    mem.readUsize(cb, OFF_READY_PTR),
    cap * READY_ENTRY_SIZE,
    next * READY_ENTRY_SIZE,
  );
  if (p === 0) return 0;
  mem.writeUsize(cb, OFF_READY_PTR, p);
  mem.writeUsize(cb, OFF_READY_CAP, next);
  return 1;
}
export function readyPush(cb: number, id: number): void {
  if (readyReserve(cb, mem.readUsize(cb, OFF_READY_LEN) + 1) === 0) return;
  // readyReserve may have compacted the ring (LEN = live, HEAD = 0): the slot is
  // the length after it. The one read before was past the capacity, and the
  // next growth (which copies `cap` entries) dropped the timer.
  const len = mem.readUsize(cb, OFF_READY_LEN);
  const rp = mem.readUsize(cb, OFF_READY_PTR);
  mem.writeUsize(rp, len * READY_ENTRY_SIZE, id);
  mem.writeUsize(cb, OFF_READY_LEN, len + 1);
}

// --- Clock ---
// Deadlines and "now" are tracked in MICROSECONDS of absolute realtime, ample
// resolution for timers. The condvar timespec takes separate sec/nsec fields.
function nowUs(cb: number): number {
  clock_gettime(CLOCK_REALTIME, cb + OFF_TS_MONO);
  const sec = mem.readUsize(cb + OFF_TS_MONO, 0);
  const nsec = mem.readUsize(cb + OFF_TS_MONO, 8);
  return sec * US_PER_SEC + nsec / 1000;
}
function writeDeadlineTimespec(cb: number, deadlineUs: number): number {
  const sec = deadlineUs / US_PER_SEC;
  const usRem = deadlineUs - sec * US_PER_SEC;
  mem.writeUsize(cb + OFF_TS_WAIT, 0, sec);
  mem.writeUsize(cb + OFF_TS_WAIT, 8, usRem * 1000);
  return cb + OFF_TS_WAIT;
}
// `ms` is a whole number of milliseconds from 0 to 2^31 - 1 (runtime/index.ts).
function delayToUs(ms: number, repeat: number): number {
  return (repeat !== 0 && ms === 0 ? 1 : ms) * 1000;
}

// --- Values at the border: integer (n << 3) | 1, true 0x1a, false 0x12 ---
function timerUntag(value: number): number {
  return value >> 3;
}
function timerTag(word: number): number {
  return (word << 3) | 1;
}
const TIMER_TRUE = 0x1a;
const TIMER_FALSE = 0x12;

// --- Internal locked helpers ---
// Whether the timer of a heap entry went away, was put off or already ran.
function entryIsStale(cb: number, entry: number): number {
  const t = findLocked(cb, mem.readUsize(entry, 0));
  if (t === 0 || mem.readU32(t, 44) === 0) return 1;
  return mem.readUsize(t, 32) === mem.readUsize(entry, 8) ? 0 : 1;
}
function scheduleLocked(cb: number, t: number, now: number): void {
  const deadline = now + mem.readUsize(t, 8);
  mem.writeUsize(t, 24, deadline);
  const g = mem.readUsize(t, 32) + 1;
  mem.writeUsize(t, 32, g);
  const seq = mem.readUsize(cb, OFF_SEQUENCE);
  mem.writeUsize(cb, OFF_SEQUENCE, seq + 1);
  // The timer thread waits for the next one: any other changes nothing for it, and waking it takes more than all the rest.
  if (heapPush(cb, mem.readUsize(t, 0), g, deadline, seq)) broadcast(cb);
}
function fireLocked(cb: number, t: number, now: number): void {
    readyPush(cb, mem.readUsize(t, 0));
  if (mem.readU32(t, 40) !== 0) {
    const deadline = now + mem.readUsize(t, 16);
    mem.writeUsize(t, 24, deadline);
    const g = mem.readUsize(t, 32) + 1;
    mem.writeUsize(t, 32, g);
    const seq = mem.readUsize(cb, OFF_SEQUENCE);
    mem.writeUsize(cb, OFF_SEQUENCE, seq + 1);
    heapPush(cb, mem.readUsize(t, 0), g, deadline, seq);
  } else {
    mem.writeU32(t, 44, 0);
    mem.writeUsize(cb, OFF_ACTIVE_COUNT, mem.readUsize(cb, OFF_ACTIVE_COUNT) - 1);
  }
  broadcast(cb);
}
function startThreadLocked(cb: number): void {
  if (mem.readU32(cb, OFF_THREAD_START) !== 0) return;
  mem.writeU32(cb, OFF_SHUTDOWN, 0);
  if (pthread_create(cb + OFF_THREAD, 0, foreign.addressOf(ntsc_timer_thread_main), cb) === 0) {
    mem.writeU32(cb, OFF_THREAD_START, 1);
  }
}

// --- 8 value-ABI entry points (exact symbol names) ---
@abi("value")
function ntsc_timer_reserve_runtime(delayValue: number, repeatValue: number): number {
  const repeat = timerUntag(repeatValue) !== 0 ? 1 : 0;
  const delayUs = delayToUs(timerUntag(delayValue), repeat);
  const cb = ensureInit();
  lockCB(cb);
  const id = mem.readUsize(cb, OFF_NEXT_ID);
  mem.writeUsize(cb, OFF_NEXT_ID, id + 1);
  const t = addLocked(cb, id);
  if (t === 0) {
    unlockCB(cb);
    return timerTag(0);
  }
  mem.writeUsize(t, 8, delayUs);
  mem.writeUsize(t, 16, repeat !== 0 && delayUs === 0 ? 1000 : delayUs);
  mem.writeU32(t, 40, repeat);
  unlockCB(cb);
  return timerTag(id);
}

@abi("value")
function ntsc_timer_arm_runtime(idValue: number): number {
  const id = timerUntag(idValue);
  const cb = ensureInit();
  lockCB(cb);
  const t = findLocked(cb, id);
  if (t === 0 || mem.readU32(t, 44) !== 0) {
    unlockCB(cb);
    return TIMER_FALSE;
  }
  startThreadLocked(cb);
  mem.writeU32(t, 44, 1);
  mem.writeUsize(cb, OFF_ACTIVE_COUNT, mem.readUsize(cb, OFF_ACTIVE_COUNT) + 1);
  scheduleLocked(cb, t, nowUs(cb));
  unlockCB(cb);
  return TIMER_TRUE;
}

@abi("value")
function ntsc_timer_cancel_runtime(idValue: number): number {
  const id = timerUntag(idValue);
  const cb = ensureInit();
  lockCB(cb);
  const t = findLocked(cb, id);
  if (t === 0) {
    unlockCB(cb);
    return TIMER_FALSE;
  }
  const armed = mem.readU32(t, 44);
  removeLocked(cb, t);
  if (armed !== 0) {
    const left = mem.readUsize(cb, OFF_ACTIVE_COUNT) - 1;
    mem.writeUsize(cb, OFF_ACTIVE_COUNT, left);
    heapForget(cb);
    // Who waits for a timer or for none has none. The timer thread finds out by itself.
    if (left === 0) broadcast(cb);
  }
  unlockCB(cb);
  return TIMER_TRUE;
}

@abi("value")
function ntsc_timer_refresh_runtime(idValue: number): number {
  const id = timerUntag(idValue);
  const cb = ensureInit();
  lockCB(cb);
  const t = findLocked(cb, id);
  if (t === 0 || mem.readU32(t, 44) === 0) {
    unlockCB(cb);
    return TIMER_FALSE;
  }
  scheduleLocked(cb, t, nowUs(cb));
  heapForget(cb);
  unlockCB(cb);
  return TIMER_TRUE;
}

@abi("value")
function ntsc_timer_pop_ready_runtime(): number {
  const cb = ensureInit();
  lockCB(cb);
  let head = mem.readUsize(cb, OFF_READY_HEAD);
  let len = mem.readUsize(cb, OFF_READY_LEN);
  while (head < len) {
    const rp = mem.readUsize(cb, OFF_READY_PTR);
    const id = mem.readUsize(rp, head * READY_ENTRY_SIZE);
    head = head + 1;
    mem.writeUsize(cb, OFF_READY_HEAD, head);
    if (head > 1024 && head * 2 > len) {
      len = len - head;
      readyCompact(cb, head, len);
      head = 0;
    }
    const t = findLocked(cb, id);
    if (t === 0) continue;
    if (mem.readU32(t, 40) === 0) removeLocked(cb, t);
    unlockCB(cb);
    return timerTag(id);
  }
  mem.writeUsize(cb, OFF_READY_HEAD, 0);
  mem.writeUsize(cb, OFF_READY_LEN, 0);
  unlockCB(cb);
  return timerTag(0);
}

@abi("value")
function ntsc_timer_wait_ready_or_empty_runtime(): number {
  const cb = ensureInit();
  lockCB(cb);
  startThreadLocked(cb);
  while (mem.readU32(cb, OFF_SHUTDOWN) === 0) {
    const rc = readyCount(cb);
    if (rc > 0) {
      unlockCB(cb);
      return timerTag(rc);
    }
    if (mem.readUsize(cb, OFF_ACTIVE_COUNT) === 0) {
      unlockCB(cb);
      return timerTag(0);
    }
    pthread_cond_wait(cb + OFF_COND, cb + OFF_MUTEX);
  }
  unlockCB(cb);
  return timerTag(-1);
}

/**
 * Timers still to run: the armed ones plus the ones the timer thread already
 * fired into the ready ring and the loop has not popped yet. Firing moves a
 * one-shot timer from the first group to the second under the lock; counting
 * only the armed ones let the loop see 0 in between (the ready ring emptied by
 * the last pop, the fire, then this read) and exit with a callback pending.
 */
@abi("value")
function ntsc_timer_active_count_runtime(): number {
  const cb = ensureInit();
  lockCB(cb);
  const count = mem.readUsize(cb, OFF_ACTIVE_COUNT) + readyCount(cb);
  unlockCB(cb);
  return timerTag(count);
}

/** Milliseconds, modulo 2^30: for the difference between two readings. */
@abi("value")
function ntsc_timer_clock_runtime(): number {
  const cb = ensureInit();
  lockCB(cb);
  const ms = nowUs(cb) / 1000;
  unlockCB(cb);
  return timerTag(ms & 0x3fffffff);
}

@abi("value")
function ntsc_timer_shutdown_runtime(): void {
  const cb = ensureInit();
  lockCB(cb);
  const should = mem.readU32(cb, OFF_THREAD_START);
  mem.writeU32(cb, OFF_SHUTDOWN, 1);
  broadcast(cb);
  unlockCB(cb);
  if (should !== 0) {
    // pthread_join takes the pthread_t VALUE stored by pthread_create, not the address of its slot.
    // macOS validates the handle and returns ESRCH (the join silently never happened); Linux/musl
    // dereferences it and dies with SIGSEGV (si_addr=NULL) right after the shutdown broadcast.
    pthread_join(mem.readUsize(cb, OFF_THREAD), 0);
    lockCB(cb);
    mem.writeU32(cb, OFF_THREAD_START, 0);
    unlockCB(cb);
  }
}

// --- 2 C-ABI host-wake functions (called on a host waiter thread) ---
// macOS dlsyms these from the C renderer; the Android generated host exposes
// them through raw abi.c Java_* JNI entries. Host waiter threads must stay
// on the raw ABI end to end: a Value made on a second thread races the render
// thread's allocator/GC.
function ntsc_timer_wait_ready_host(): i32 {
  const cb = ensureInit();
  pthread_mutex_lock(cb + OFF_MUTEX);
  startThreadLocked(cb);
  while (mem.readU32(cb, OFF_SHUTDOWN) === 0) {
    const rc = mem.readUsize(cb, OFF_READY_LEN) - mem.readUsize(cb, OFF_READY_HEAD);
    if (rc > 0) {
      pthread_mutex_unlock(cb + OFF_MUTEX);
      return rc;
    }
    pthread_cond_wait(cb + OFF_COND, cb + OFF_MUTEX);
  }
  pthread_mutex_unlock(cb + OFF_MUTEX);
  return -1;
}
abi.c(ntsc_timer_wait_ready_host);

function ntsc_timer_shutdown_waiters(): void {
  const cb = ensureInit();
  pthread_mutex_lock(cb + OFF_MUTEX);
  mem.writeU32(cb, OFF_SHUTDOWN, 1);
  pthread_cond_broadcast(cb + OFF_COND);
  pthread_mutex_unlock(cb + OFF_MUTEX);
}
abi.c(ntsc_timer_shutdown_waiters);

// --- C-ABI pthread worker: void* ntsc_timer_thread_main(void* cb) ---
function ntsc_timer_thread_main(arg: ptr<"void">): ptr<"void"> {
  const cb = mem.addr(arg);
  const scratch = cb + OFF_POP_SCRATCH;
  pthread_mutex_lock(cb + OFF_MUTEX);
  while (mem.readU32(cb, OFF_SHUTDOWN) === 0) {
    // Drop stale roots.
    while (mem.readUsize(cb, OFF_HEAP_LEN) > 0) {
      if (entryIsStale(cb, mem.readUsize(cb, OFF_HEAP_PTR)) === 0) break;
      heapPop(cb, scratch);
      mem.writeUsize(cb, OFF_HEAP_STALE, mem.readUsize(cb, OFF_HEAP_STALE) - 1);
    }
    if (mem.readUsize(cb, OFF_HEAP_LEN) === 0) {
      pthread_cond_wait(cb + OFF_COND, cb + OFF_MUTEX);
      continue;
    }
    const hp = mem.readUsize(cb, OFF_HEAP_PTR);
    const topDeadline = mem.readUsize(hp, 16);
    const now = nowUs(cb);
    if (topDeadline > now) {
      const ts = writeDeadlineTimespec(cb, topDeadline);
      pthread_cond_timedwait(cb + OFF_COND, cb + OFF_MUTEX, ts);
      continue;
    }
    heapPop(cb, scratch);
    const t = findLocked(cb, mem.readUsize(scratch, 0));
    if (t !== 0) fireLocked(cb, t, now);
  }
  pthread_mutex_unlock(cb + OFF_MUTEX);
  return 0;
}
abi.c(ntsc_timer_thread_main);
