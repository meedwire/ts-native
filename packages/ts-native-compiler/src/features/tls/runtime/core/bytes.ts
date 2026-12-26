/** Owned octet storage; binary payloads never pass through C strings or native:buffer. */
import { foreign, type ptr, type usize } from "native:ffi";
import { mem } from "native:mem";
import { stringFromByte as bytesCodeUnit } from "native:string";

const byteAllocator = foreign.lib("c");
const allocateBytes = byteAllocator.fn<(length: usize) => ptr>("malloc");
const releaseBytes = byteAllocator.fn<(address: ptr) => void>("free");
export const MAX_BYTES = 1048576;
/** `erase` is for owned secret buffers; ordinary protocol/I/O buffers stay un-erased. */
export type BytesReleasePolicy = "ordinary" | "erase";

/**
 * Caller owns the allocation and must call close(), including on error paths.
 * The opt-in `erase` policy zeroes the full capacity before freeing on growth or close.
 * It does not erase borrowed inputs, unrelated copies, or guarantee constant-time execution.
 */
export class Bytes {
  data: ptr;
  length: number;
  capacity: number;
  growths: number;
  private readonly eraseOnRelease: boolean;

  constructor(capacity: number = 256, releasePolicy: BytesReleasePolicy = "ordinary") {
    if (capacity < 1 || capacity > MAX_BYTES || capacity % 1 !== 0) throw new Error("HTTP_BYTES_CAPACITY");
    if (releasePolicy !== "ordinary" && releasePolicy !== "erase") throw new Error("HTTP_BYTES_RELEASE_POLICY");
    const data = allocateBytes(capacity);
    if (data === 0) throw new Error("HTTP_OUT_OF_MEMORY");
    this.data = data;
    this.length = 0;
    this.capacity = capacity;
    this.growths = 0;
    this.eraseOnRelease = releasePolicy === "erase";
  }

  reserve(size: number): void {
    if (this.data === 0) throw new Error("HTTP_BYTES_CLOSED");
    if (size < 0 || size > MAX_BYTES || size % 1 !== 0) throw new Error("HTTP_BODY_LIMIT");
    if (size <= this.capacity) return;
    let capacity = this.capacity;
    while (capacity < size) capacity = capacity * 2;
    if (capacity > MAX_BYTES) capacity = MAX_BYTES;
    const next = allocateBytes(capacity);
    if (next === 0) throw new Error("HTTP_OUT_OF_MEMORY");
    mem.copy(next, this.data, this.length);
    if (this.eraseOnRelease) mem.fill(this.data, 0, this.capacity);
    releaseBytes(this.data);
    this.data = next;
    this.capacity = capacity;
    this.growths++;
  }

  at(index: number): number {
    if (this.data === 0) throw new Error("HTTP_BYTES_CLOSED");
    if (index < 0 || index >= this.length || index % 1 !== 0) throw new Error("HTTP_BYTES_RANGE");
    return mem.readU8(this.data, index);
  }

  push(value: number): void {
    if (value < 0 || value > 255 || value % 1 !== 0) throw new Error("HTTP_BYTES_VALUE");
    this.reserve(this.length + 1);
    mem.writeU8(this.data, this.length, value);
    this.length = this.length + 1;
  }

  append(source: Bytes, start: number = 0, length: number = -1): void {
    const count = length === -1 ? source.length - start : length;
    if (source.data === 0 || start < 0 || count < 0 || start % 1 !== 0 || count % 1 !== 0 || start + count > source.length) {
      throw new Error("HTTP_BYTES_RANGE");
    }
    this.reserve(this.length + count);
    // Self-append is also valid: reserve has already updated source.data.
    mem.copy(mem.addr(this.data) + this.length, mem.addr(source.data) + start, count);
    this.length = this.length + count;
  }

  ascii(start: number, end: number): string {
    if (start < 0 || end < start || end > this.length || start % 1 !== 0 || end % 1 !== 0) throw new Error("HTTP_BYTES_RANGE");
    return decodeByteRange(this, start, end);
  }

  close(): void {
    if (this.data !== 0) {
      if (this.eraseOnRelease) mem.fill(this.data, 0, this.capacity);
      releaseBytes(this.data);
    }
    this.data = 0;
    this.length = 0;
    this.capacity = 0;
  }
}

/** Bound concatenation copies: short leaves, then a balanced tree of joins. */
function decodeByteRange(bytes: Bytes, start: number, end: number): string {
  if (end - start <= 64) {
    let text = "";
    for (let i = start; i < end; i++) text = text + bytesCodeUnit(bytes.at(i));
    return text;
  }
  const middle = start + Math.floor((end - start) / 2);
  return decodeByteRange(bytes, start, middle) + decodeByteRange(bytes, middle, end);
}

export function bytesFromText(text: string): Bytes {
  const length = text.byteLength;
  const bytes = new Bytes(length === 0 ? 1 : length);
  for (let i = 0; i < length; i++) bytes.push(text.byteAt(i));
  return bytes;
}
