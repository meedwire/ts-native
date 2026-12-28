/**
 * The TLS core (`runtime/core`) does no I/O, so a `bun test` can run it without compiling: this gives Bun the `native:*` modules it
 * imports. Import it before the core. The memory is one block with a real allocator, so a test also sees what the core leaks or frees twice
 * (`liveAllocations`). The kernels of `native:crypto` are reported absent: the core then runs its own TypeScript ones, which no fixture
 * exercises on a capable CPU.
 */
import { plugin } from "bun";
import { createHash, getRandomValues, type Hash } from "node:crypto";

const HEAP_BYTES = 256 * 1024 * 1024;
const heap = new DataView(new ArrayBuffer(HEAP_BYTES));
const octets = new Uint8Array(heap.buffer);
const sizes = new Map<number, number>();
const free = new Map<number, number[]>();
let top = 64;

function allocate(length: number): number {
  let size = 32;
  while (size < length) size *= 2;
  let at = free.get(size)?.pop();
  if (at === undefined) {
    at = top;
    top += size;
    if (top > HEAP_BYTES) throw new Error("tls-core test: out of raw memory");
  }
  sizes.set(at, size);
  // What malloc gives is not zero: a core that reads before it writes fails here.
  octets.fill(0xa5, at, at + size);
  return at;
}
function release(at: number): void {
  if (at === 0) return;
  const size = sizes.get(at);
  if (size === undefined) throw new Error(`tls-core test: address ${at} freed twice`);
  sizes.delete(at);
  const row = free.get(size);
  if (row === undefined) free.set(size, [at]); else row.push(at);
}

/** How many blocks the core holds now. */
export function liveAllocations(): number { return sizes.size; }

const mem = {
  readU8: (at: number, offset = 0) => heap.getUint8(at + offset),
  readU16: (at: number, offset = 0) => heap.getUint16(at + offset, true),
  readU32: (at: number, offset = 0) => heap.getUint32(at + offset, true),
  readI32: (at: number, offset = 0) => heap.getInt32(at + offset, true),
  writeU8: (at: number, offset: number, value: number) => heap.setUint8(at + offset, value),
  writeU16: (at: number, offset: number, value: number) => heap.setUint16(at + offset, value, true),
  writeU32: (at: number, offset: number, value: number) => heap.setUint32(at + offset, value, true),
  copy: (to: number, from: number, length: number) => { octets.copyWithin(to, from, from + length); },
  fill: (at: number, value: number, length: number) => { octets.fill(value, at, at + length); },
  addr: (at: number) => at,
};

const system: Record<string, (...values: number[]) => number> = {
  malloc: (length) => allocate(length!),
  free: (at) => { release(at!); return 0; },
  getenv: () => 0,
  getentropy: (at, length) => { getRandomValues(octets.subarray(at!, at! + length!)); return 0; },
};
type RawFunction = (...values: number[]) => number | void;
const raw: RawFunction[] = [];
const foreign = {
  lib: () => ({
    fn: (name: string) => {
      const found = system[name];
      if (found === undefined) throw new Error(`tls-core test: no system function ${name}`);
      return found;
    },
  }),
  addressOf: (called: RawFunction) => raw.push(called) - 1,
  indirect: () => (address: number, ...values: number[]) => raw[address]!(...values),
};
/** Byte strings by the address of their bytes. The collector owns them in a program, so they are not among `liveAllocations`. */
const strings = new Map<string, number>();
const core = {
  __ntsc_string_data_address_native: (text: string): number => {
    const at = strings.get(text);
    if (at === undefined) throw new Error("tls-core test: a string that did not come from memory");
    return at;
  },
};
/**
 * The digests of native:crypto compress on 64-bit machine words, which JavaScript's integers are not: here they are Node's. The compiled
 * ones are checked by the fixtures of native:crypto and of TLS.
 */
class Digest {
  readonly size: number;
  private readonly hash: Hash;
  constructor(name: string) {
    this.hash = createHash(name);
    this.size = name === "sha256" ? 32 : name === "sha384" ? 48 : 64;
  }
  update(address: number, length: number): void { this.hash.update(octets.slice(address, address + length)); }
  digest(): string {
    const at = allocate(this.size), text = `bytes at ${at}`;
    sizes.delete(at);
    octets.set(this.hash.digest(), at);
    strings.set(text, at);
    return text;
  }
}
const abi = { c: () => {} };
const crypto = { hasAes: () => false, hasSha256: () => false };

const utf8 = new TextEncoder();
const text = new TextDecoder("utf-8", { ignoreBOM: true });
Object.defineProperties(String.prototype, {
  byteLength: { configurable: true, get(this: string) { return utf8.encode(String(this)).length; } },
  byteAt: { configurable: true, value(this: string, index: number) { return utf8.encode(String(this))[index] ?? NaN; } },
  byteSlice: { configurable: true, value(this: string, start?: number, end?: number) { return text.decode(utf8.encode(String(this)).subarray(start, end)); } },
  byteIndexOf: { configurable: true, value(this: string, search: string, position = 0) { return Buffer.from(String(this)).indexOf(search, position); } },
});

plugin({
  name: "tls-core-native-modules",
  setup(build) {
    const modules = {
      "native:mem": { mem },
      "native:ffi": { foreign, abi },
      "native:crypto": { crypto },
      "native:ts": core,
      "native:string": { stringFromByte: (byte: number) => String.fromCharCode(byte) },
    };
    for (const [name, exports] of Object.entries(modules)) build.module(name, () => ({ exports, loader: "object" }));
    build.onLoad({ filter: /\/crypto\/runtime\/digests\.ts$/ }, () => ({ exports: { __ntsc_crypto_Digest: Digest }, loader: "object" }));
    // The compiler picks the file of the target system; here it is the one with getentropy.
    build.onResolve({ filter: /^\.\/random\.platform$/ }, (args) => ({ path: args.importer.replace(/random\.ts$/, "random.posix.ts") }));
  },
});
