# native:mem

Raw pointer load/store lane for systems programming — the primitive the
self-hosted runtime (timers, GC, text, renderer) uses to touch C-managed memory
without heap allocation.

## Surface

```ts
import { mem } from "native:mem";
import { foreign, type usize, type ptr } from "native:ffi";

const libc = foreign.lib("c");
const malloc = libc.fn<(n: usize) => ptr<"void">>("malloc");

const p = malloc(64);
mem.writeU32(p, 0, 0x11223344);
const x = mem.readU32(p, 0); // 0x11223344
```

Intrinsics: `readU8/I8/U16/I16/U32/I32/F64/Usize`, `writeU8/I8/U16/I16/U32/I32/F64/Usize`,
`copy(dst, src, len)` (memcpy), `fill(p, byte, len)` (memset). `off` defaults to 0.
`bytes(view)` is the address of the first byte of a typed array, a `DataView` or an `ArrayBuffer`, to copy it whole:
`mem.copy(room, mem.bytes(view), view.length)`. The collector may take the memory once nothing uses the view.

## Contract

- **Unsafe by design**: no bounds checks. The caller owns the memory (obtained via
  `native:ffi` `malloc`/`mmap` or passed in). Reads/writes past the region are UB.
- **Allocation-free**: each access lowers inline to a sized load/store (no C
  runtime symbol). Integer reads box to a tagged-int Value, which is an immediate
  (no heap). This holds for values up to 61 signed bits — enough for pointers
  (≤48-bit), sizes and monotonic-ns timestamps. `readUsize` of a value above 2^61
  is lossy until the raw `usize` lane lands (A1.2).
- **Base representation**: a `mem` base pointer may be a tagged-int address (what
  `malloc`/`mmap` return), a boxed foreign handle (a word of more than 61 bits), or
  a raw reference — all are marshaled to the raw address by the emitter.
- **Operand evaluation**: `copy`/`fill` evaluate their three operands once, from
  left to right. Each raw operand is kept in a scratch slot until all operands
  are ready, including when an operand calls another intrinsic. This adds three
  scratch words per operation and no heap allocation. `mem_nested_operands`
  verifies order and resulting bytes on ARM64/x86_64 Darwin.

## Implementation

- Type surface: `packages/ts-native-types/index.d.ts` (`declare module "native:mem"`).
- Intrinsic symbols: `packages/ts-native-compiler/src/features/ts/catalog.ts`
  (`NATIVE_TS_MEM_INTRINSICS`).
- Member rewrite `mem.readU32(...)` → `__ntsc_mem_read_u32_native(...)`:
  `packages/ts-native-compiler/src/features/mem/resolve-pass.ts`.
- Inline lowering to sized loads/stores:
  `packages/ts-native-compiler/src/llvm/emitter/expr.ts` (`emitMemIntrinsic`), backed by
  `loadFromRegSized`/`storeToRegSized` in `packages/ts-native-asm`.

`mem.wordBytes()` is the pointer/usize width of the compilation target (8 on
ARM64/x86_64, 4 on ARMv7), emitted as a constant: systems code lays out C structs
per target with it (`struct addrinfo`, `struct timespec`). `readUsize` reads one
native word; `writeUsize` fills an 8-byte slot on every target (on ARMv7 the word
plus a zeroed high word, the layout the self-hosted runtime shares across targets).
Write a pointer-sized C field with `writeU32` where `wordBytes()` is 4: `writeUsize`
would zero the next 4 bytes.

`mem.readPtr`/`mem.writePtr` move one whole pointer. `readUsize`/`writeUsize` are for numbers: a number holds 61 bits,
and a `ptr` given to `writeUsize` would write the address of its box.
