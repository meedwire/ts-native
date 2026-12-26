/**
 * Typed arrays of ECMAScript as a runtime compiled in: ArrayBuffer, the nine
 * numeric typed arrays (Int8, Uint8, Uint8Clamped, Int16, Uint16, Int32,
 * Uint32, Float32, Float64) and DataView. Storage is the memory of
 * a byte string the buffer holds, so the collector frees it with the buffer; a view keeps its buffer, byte offset and length. Element access `a[i]` of a
 * value whose type is a typed array is lowered to `__ntsc_typed_get/set/
 * update/incdec` (parser/lower.ts), which read and write the bytes with the
 * element type's conversion (ToUint8, ToInt16, clamping, f32 rounding...).
 *
 * The globals of the standard library (`Uint8Array`, `ArrayBuffer`, ...) are
 * lowered to the classes here; top-level names carry the __ntsc_ prefix.
 *
 * Not yet: BigInt64Array/BigUint64Array, resizable buffers, SharedArrayBuffer,
 * iterator objects (`entries`/`keys`/`values` return arrays).
 */
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_array_push_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";

const __ntsc_typed_libc = foreign.lib("c");
const __ntsc_typed_calloc = __ntsc_typed_libc.fn<(count: usize, size: usize) => ptr>("calloc");
/** 8 bytes de rascunho do DataView para ler/gravar float fora da ordem do host (um so; o runtime e single-thread). */
const __ntsc_dataview_scratch = mem.addr(__ntsc_typed_calloc(8, 1));

// Element kinds.
const __NTSC_TYPED_INT8 = 0;
const __NTSC_TYPED_UINT8 = 1;
const __NTSC_TYPED_UINT8_CLAMPED = 2;
const __NTSC_TYPED_INT16 = 3;
const __NTSC_TYPED_UINT16 = 4;
const __NTSC_TYPED_INT32 = 5;
const __NTSC_TYPED_UINT32 = 6;
const __NTSC_TYPED_FLOAT32 = 7;
const __NTSC_TYPED_FLOAT64 = 8;

function __ntsc_typed_element_size(kind: number): number {
  if (kind <= __NTSC_TYPED_UINT8_CLAMPED) return 1;
  if (kind <= __NTSC_TYPED_UINT16) return 2;
  if (kind <= __NTSC_TYPED_FLOAT32) return 4;
  return 8;
}

/** ToNumber for the values a typed array receives. */
function __ntsc_typed_to_number(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null) return 0;
  if (value === undefined) return NaN;
  if (typeof value === "string") {
    const text = value.trim();
    if (text.length === 0) return 0;
    const parsed = Number(text);
    return parsed;
  }
  return NaN;
}

/** ToIntegerOrInfinity then modulo 2^bits, as an unsigned integer. */
function __ntsc_typed_modulo(value: number, modulus: number): number {
  if (value !== value || value === Infinity || value === -Infinity) return 0;
  const truncated = value < 0 ? -Math.floor(-value) : Math.floor(value);
  let rest = truncated % modulus;
  if (rest < 0) rest += modulus;
  return rest;
}

/** The byte value of Uint8ClampedArray: clamp to 0..255, round half to even. */
function __ntsc_typed_clamp(value: number): number {
  if (!(value > 0)) return 0;
  if (value >= 255) return 255;
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

function __ntsc_typed_read(kind: number, address: number, offset: number): number {
  if (kind === __NTSC_TYPED_UINT8 || kind === __NTSC_TYPED_UINT8_CLAMPED) return mem.readU8(address, offset);
  if (kind === __NTSC_TYPED_INT8) return mem.readI8(address, offset);
  if (kind === __NTSC_TYPED_UINT16) return mem.readU16(address, offset);
  if (kind === __NTSC_TYPED_INT16) return mem.readI16(address, offset);
  if (kind === __NTSC_TYPED_UINT32) return mem.readU32(address, offset);
  if (kind === __NTSC_TYPED_INT32) return mem.readI32(address, offset);
  if (kind === __NTSC_TYPED_FLOAT32) return mem.readF32(address, offset);
  return mem.readF64(address, offset);
}

function __ntsc_typed_write(kind: number, address: number, offset: number, value: number): void {
  if (kind === __NTSC_TYPED_UINT8 || kind === __NTSC_TYPED_INT8) {
    mem.writeU8(address, offset, __ntsc_typed_modulo(value, 256));
  } else if (kind === __NTSC_TYPED_UINT8_CLAMPED) {
    mem.writeU8(address, offset, __ntsc_typed_clamp(value));
  } else if (kind === __NTSC_TYPED_UINT16 || kind === __NTSC_TYPED_INT16) {
    mem.writeU16(address, offset, __ntsc_typed_modulo(value, 65536));
  } else if (kind === __NTSC_TYPED_UINT32 || kind === __NTSC_TYPED_INT32) {
    mem.writeU32(address, offset, __ntsc_typed_modulo(value, 4294967296));
  } else if (kind === __NTSC_TYPED_FLOAT32) {
    mem.writeF32(address, offset, value);
  } else {
    mem.writeF64(address, offset, value);
  }
}

// --- ArrayBuffer ------------------------------------------------------------------

class __ntsc_ArrayBuffer {
  byteLength: number;
  __ntsc_address: number;
  /** The bytes themselves, whose place in memory never changes. Not a string to read: what is in it is written over. */
  __ntsc_memory: string;

  constructor(length?: number) {
    const size = length === undefined ? 0 : __ntsc_typed_index_argument(length, "Invalid array buffer length");
    this.byteLength = size;
    this.__ntsc_memory = __ntsc_string_from_bytes_native(0, size);
    this.__ntsc_address = __ntsc_string_data_address_native(this.__ntsc_memory);
    if (size > 0) mem.fill(this.__ntsc_address, 0, size);
  }

  static isView(value: unknown): boolean {
    return value instanceof __ntsc_TypedArray || value instanceof __ntsc_DataView;
  }

  slice(begin?: number, end?: number): __ntsc_ArrayBuffer {
    const start = __ntsc_typed_relative(begin, 0, this.byteLength);
    const stop = __ntsc_typed_relative(end, this.byteLength, this.byteLength);
    const length = stop > start ? stop - start : 0;
    const copy = new __ntsc_ArrayBuffer(length);
    if (length > 0) mem.copy(copy.__ntsc_address, this.__ntsc_address + start, length);
    return copy;
  }
}

/** ToIndex: a non-negative integer, else RangeError. */
function __ntsc_typed_index_argument(value: number, message: string): number {
  const number = value !== value ? 0 : value;
  const integer = number < 0 ? -Math.floor(-number) : Math.floor(number);
  if (integer < 0 || integer > 9007199254740991) throw new RangeError(message);
  return integer;
}

/** A relative index (negative from the end) clamped to 0..length, as slice/subarray/fill use. */
function __ntsc_typed_relative(value: number | undefined, fallback: number, length: number): number {
  if (value === undefined) return fallback;
  const number = value !== value ? 0 : value;
  if (number === -Infinity) return 0;
  if (number === Infinity) return length;
  const integer = number < 0 ? -Math.floor(-number) : Math.floor(number);
  if (integer < 0) return integer + length < 0 ? 0 : integer + length;
  return integer > length ? length : integer;
}

// --- typed arrays ---------------------------------------------------------------------

type __NtscTypedSource = number | __ntsc_ArrayBuffer | __ntsc_TypedArray | number[] | ArrayLike<number> | undefined;

class __ntsc_TypedArray {
  buffer: __ntsc_ArrayBuffer;
  byteOffset: number;
  byteLength: number;
  length: number;
  BYTES_PER_ELEMENT: number;
  __ntsc_kind: number;
  __ntsc_address: number;

  constructor(kind: number, source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    const size = __ntsc_typed_element_size(kind);
    this.__ntsc_kind = kind;
    this.BYTES_PER_ELEMENT = size;
    if (source instanceof __ntsc_ArrayBuffer) {
      // A view of an existing buffer.
      const offset = byteOffset === undefined ? 0 : __ntsc_typed_index_argument(byteOffset, "Start offset is outside the bounds of the buffer");
      if (offset % size !== 0) throw new RangeError("start offset of " + __ntsc_typed_kind_name(kind) + " should be a multiple of " + size);
      if (offset > source.byteLength) throw new RangeError("Start offset " + offset + " is outside the bounds of the buffer");
      let count = 0;
      if (length === undefined) {
        if ((source.byteLength - offset) % size !== 0) {
          throw new RangeError("byte length of " + __ntsc_typed_kind_name(kind) + " should be a multiple of " + size);
        }
        count = (source.byteLength - offset) / size;
      } else {
        count = __ntsc_typed_index_argument(length, "Invalid typed array length: " + length);
        if (offset + count * size > source.byteLength) throw new RangeError("Invalid typed array length: " + count);
      }
      this.buffer = source;
      this.byteOffset = offset;
      this.length = count;
      this.byteLength = count * size;
      this.__ntsc_address = source.__ntsc_address + offset;
      return;
    }
    let count = 0;
    if (typeof source === "number") count = __ntsc_typed_index_argument(source, "Invalid typed array length: " + source);
    else if (source !== undefined && source !== null) count = (source as ArrayLike<number>).length;
    this.buffer = new __ntsc_ArrayBuffer(count * size);
    this.byteOffset = 0;
    this.length = count;
    this.byteLength = count * size;
    this.__ntsc_address = this.buffer.__ntsc_address;
    if (source !== undefined && source !== null && typeof source !== "number") {
      if (source instanceof __ntsc_TypedArray) {
        let index = 0;
        while (index < count) {
          __ntsc_typed_write(kind, this.__ntsc_address, index * size, __ntsc_typed_read(source.__ntsc_kind, source.__ntsc_address, index * source.BYTES_PER_ELEMENT));
          index += 1;
        }
      } else {
        const items = source as ArrayLike<number>;
        let index = 0;
        while (index < count) {
          __ntsc_typed_write(kind, this.__ntsc_address, index * size, __ntsc_typed_to_number(items[index]));
          index += 1;
        }
      }
    }
  }

  __ntsc_get(index: number): number {
    return __ntsc_typed_read(this.__ntsc_kind, this.__ntsc_address, index * this.BYTES_PER_ELEMENT);
  }

  __ntsc_set(index: number, value: number): void {
    __ntsc_typed_write(this.__ntsc_kind, this.__ntsc_address, index * this.BYTES_PER_ELEMENT, value);
  }

  /** A new array of the same kind (subclasses such as Buffer keep their class through __ntsc_like). */
  __ntsc_like(length: number): __ntsc_TypedArray {
    return __ntsc_typed_create(this.__ntsc_kind, length);
  }

  at(index: number): number | undefined {
    const relative = index < 0 ? index + this.length : index;
    const integer = relative < 0 ? -Math.floor(-relative) : Math.floor(relative);
    if (integer < 0 || integer >= this.length) return undefined;
    return this.__ntsc_get(integer);
  }

  fill(value: number, start?: number, end?: number): this {
    const from = __ntsc_typed_relative(start, 0, this.length);
    const to = __ntsc_typed_relative(end, this.length, this.length);
    const number = __ntsc_typed_to_number(value);
    let index = from;
    while (index < to) {
      this.__ntsc_set(index, number);
      index += 1;
    }
    return this;
  }

  set(source: ArrayLike<number> | __ntsc_TypedArray, offset?: number): void {
    const start = offset === undefined ? 0 : __ntsc_typed_index_argument(offset, "offset is out of bounds");
    const count = source.length;
    if (start + count > this.length) throw new RangeError("offset is out of bounds");
    if (source instanceof __ntsc_TypedArray) {
      if (source.__ntsc_kind === this.__ntsc_kind) {
        // memmove semantics: overlapping views of one buffer copy correctly.
        __ntsc_typed_move(this.__ntsc_address + start * this.BYTES_PER_ELEMENT, source.__ntsc_address, count * this.BYTES_PER_ELEMENT);
        return;
      }
      const values: number[] = [];
      let read = 0;
      while (read < count) {
        __ntsc_array_push_native(values, source.__ntsc_get(read));
        read += 1;
      }
      let write = 0;
      while (write < count) {
        this.__ntsc_set(start + write, values[write]!);
        write += 1;
      }
      return;
    }
    let index = 0;
    while (index < count) {
      this.__ntsc_set(start + index, __ntsc_typed_to_number(source[index]));
      index += 1;
    }
  }

  subarray(begin?: number, end?: number): __ntsc_TypedArray {
    const from = __ntsc_typed_relative(begin, 0, this.length);
    const to = __ntsc_typed_relative(end, this.length, this.length);
    const count = to > from ? to - from : 0;
    return this.__ntsc_view(this.byteOffset + from * this.BYTES_PER_ELEMENT, count);
  }

  /** A view of this buffer of the same class (Buffer overrides it). */
  __ntsc_view(byteOffset: number, length: number): __ntsc_TypedArray {
    return __ntsc_typed_create_view(this.__ntsc_kind, this.buffer, byteOffset, length);
  }

  slice(begin?: number, end?: number): __ntsc_TypedArray {
    const from = __ntsc_typed_relative(begin, 0, this.length);
    const to = __ntsc_typed_relative(end, this.length, this.length);
    const count = to > from ? to - from : 0;
    const copy = this.__ntsc_like(count);
    if (count > 0) mem.copy(copy.__ntsc_address, this.__ntsc_address + from * this.BYTES_PER_ELEMENT, count * this.BYTES_PER_ELEMENT);
    return copy;
  }

  copyWithin(target: number, start: number, end?: number): this {
    const to = __ntsc_typed_relative(target, 0, this.length);
    const from = __ntsc_typed_relative(start, 0, this.length);
    const final = __ntsc_typed_relative(end, this.length, this.length);
    let count = final - from;
    if (count > this.length - to) count = this.length - to;
    if (count > 0) {
      __ntsc_typed_move(this.__ntsc_address + to * this.BYTES_PER_ELEMENT, this.__ntsc_address + from * this.BYTES_PER_ELEMENT, count * this.BYTES_PER_ELEMENT);
    }
    return this;
  }

  indexOf(search: number, fromIndex?: number): number {
    let index = fromIndex === undefined ? 0 : __ntsc_typed_relative(fromIndex, 0, this.length);
    while (index < this.length) {
      if (this.__ntsc_get(index) === search) return index;
      index += 1;
    }
    return -1;
  }

  lastIndexOf(search: number, fromIndex?: number): number {
    let index = fromIndex === undefined ? this.length - 1 : (fromIndex < 0 ? fromIndex + this.length : (fromIndex >= this.length ? this.length - 1 : Math.floor(fromIndex)));
    while (index >= 0) {
      if (this.__ntsc_get(index) === search) return index;
      index -= 1;
    }
    return -1;
  }

  includes(search: number, fromIndex?: number): boolean {
    let index = fromIndex === undefined ? 0 : __ntsc_typed_relative(fromIndex, 0, this.length);
    while (index < this.length) {
      const value = this.__ntsc_get(index);
      if (value === search || (value !== value && search !== search)) return true;
      index += 1;
    }
    return false;
  }

  join(separator?: string): string {
    const glue = separator === undefined ? "," : separator;
    let out = "";
    let index = 0;
    while (index < this.length) {
      if (index > 0) out = out + glue;
      out = out + this.__ntsc_get(index);
      index += 1;
    }
    return out;
  }

  toString(): string {
    return this.join(",");
  }

  reverse(): this {
    let low = 0;
    let high = this.length - 1;
    while (low < high) {
      const value = this.__ntsc_get(low);
      this.__ntsc_set(low, this.__ntsc_get(high));
      this.__ntsc_set(high, value);
      low += 1;
      high -= 1;
    }
    return this;
  }

  forEach(callback: (value: number, index: number, array: __ntsc_TypedArray) => void): void {
    let index = 0;
    while (index < this.length) {
      callback(this.__ntsc_get(index), index, this);
      index += 1;
    }
  }

  map(callback: (value: number, index: number, array: __ntsc_TypedArray) => number): __ntsc_TypedArray {
    const out = this.__ntsc_like(this.length);
    let index = 0;
    while (index < this.length) {
      out.__ntsc_set(index, __ntsc_typed_to_number(callback(this.__ntsc_get(index), index, this)));
      index += 1;
    }
    return out;
  }

  filter(callback: (value: number, index: number, array: __ntsc_TypedArray) => boolean): __ntsc_TypedArray {
    const kept: number[] = [];
    let index = 0;
    while (index < this.length) {
      const value = this.__ntsc_get(index);
      if (callback(value, index, this)) __ntsc_array_push_native(kept, value);
      index += 1;
    }
    const out = this.__ntsc_like(kept.length);
    let write = 0;
    while (write < kept.length) {
      out.__ntsc_set(write, kept[write]!);
      write += 1;
    }
    return out;
  }

  reduce(callback: (accumulator: number, value: number, index: number, array: __ntsc_TypedArray) => number, initial?: number): number {
    let index = 0;
    let accumulator = 0;
    if (initial === undefined) {
      if (this.length === 0) throw new TypeError("Reduce of empty array with no initial value");
      accumulator = this.__ntsc_get(0);
      index = 1;
    } else {
      accumulator = initial;
    }
    while (index < this.length) {
      accumulator = callback(accumulator, this.__ntsc_get(index), index, this);
      index += 1;
    }
    return accumulator;
  }

  every(callback: (value: number, index: number, array: __ntsc_TypedArray) => boolean): boolean {
    let index = 0;
    while (index < this.length) {
      if (!callback(this.__ntsc_get(index), index, this)) return false;
      index += 1;
    }
    return true;
  }

  some(callback: (value: number, index: number, array: __ntsc_TypedArray) => boolean): boolean {
    let index = 0;
    while (index < this.length) {
      if (callback(this.__ntsc_get(index), index, this)) return true;
      index += 1;
    }
    return false;
  }

  find(callback: (value: number, index: number, array: __ntsc_TypedArray) => boolean): number | undefined {
    let index = 0;
    while (index < this.length) {
      const value = this.__ntsc_get(index);
      if (callback(value, index, this)) return value;
      index += 1;
    }
    return undefined;
  }

  findIndex(callback: (value: number, index: number, array: __ntsc_TypedArray) => boolean): number {
    let index = 0;
    while (index < this.length) {
      if (callback(this.__ntsc_get(index), index, this)) return index;
      index += 1;
    }
    return -1;
  }

  /** Numeric order (NaN last), stable, or the comparator's. */
  sort(compare?: (a: number, b: number) => number): this {
    const values: number[] = [];
    let index = 0;
    while (index < this.length) {
      __ntsc_array_push_native(values, this.__ntsc_get(index));
      index += 1;
    }
    let i = 1;
    while (i < values.length) {
      const value = values[i]!;
      let at = i - 1;
      while (at >= 0 && __ntsc_typed_after(values[at]!, value, compare)) {
        values[at + 1] = values[at]!;
        at -= 1;
      }
      values[at + 1] = value;
      i += 1;
    }
    let write = 0;
    while (write < values.length) {
      this.__ntsc_set(write, values[write]!);
      write += 1;
    }
    return this;
  }

  keys(): number[] {
    const out: number[] = [];
    let index = 0;
    while (index < this.length) {
      __ntsc_array_push_native(out, index);
      index += 1;
    }
    return out;
  }

  values(): number[] {
    const out: number[] = [];
    let index = 0;
    while (index < this.length) {
      __ntsc_array_push_native(out, this.__ntsc_get(index));
      index += 1;
    }
    return out;
  }
}

function __ntsc_typed_after(left: number, right: number, compare: ((a: number, b: number) => number) | undefined): boolean {
  if (compare !== undefined) return compare(left, right) > 0;
  if (left !== left) return right === right;
  if (right !== right) return false;
  if (left === 0 && right === 0) return 1 / left > 0 && 1 / right < 0;
  return left > right;
}

/** memmove: copies backwards when the destination overlaps after the source. */
function __ntsc_typed_move(destination: number, source: number, bytes: number): void {
  if (destination === source || bytes <= 0) return;
  if (destination < source || destination >= source + bytes) {
    mem.copy(destination, source, bytes);
    return;
  }
  let index = bytes - 1;
  while (index >= 0) {
    mem.writeU8(destination, index, mem.readU8(source, index));
    index -= 1;
  }
}

function __ntsc_typed_kind_name(kind: number): string {
  if (kind === __NTSC_TYPED_INT8) return "Int8Array";
  if (kind === __NTSC_TYPED_UINT8) return "Uint8Array";
  if (kind === __NTSC_TYPED_UINT8_CLAMPED) return "Uint8ClampedArray";
  if (kind === __NTSC_TYPED_INT16) return "Int16Array";
  if (kind === __NTSC_TYPED_UINT16) return "Uint16Array";
  if (kind === __NTSC_TYPED_INT32) return "Int32Array";
  if (kind === __NTSC_TYPED_UINT32) return "Uint32Array";
  if (kind === __NTSC_TYPED_FLOAT32) return "Float32Array";
  return "Float64Array";
}

class __ntsc_Int8Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 1;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_INT8, source, byteOffset, length);
  }
}
class __ntsc_Uint8Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 1;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_UINT8, source, byteOffset, length);
  }
  static from(source: ArrayLike<number> | __ntsc_TypedArray, map?: (value: number, index: number) => number): __ntsc_Uint8Array {
    const out = new __ntsc_Uint8Array(source.length);
    __ntsc_typed_fill_from(out, source, map);
    return out;
  }
  static of(...items: number[]): __ntsc_Uint8Array {
    return new __ntsc_Uint8Array(items);
  }
}
class __ntsc_Uint8ClampedArray extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 1;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_UINT8_CLAMPED, source, byteOffset, length);
  }
}
class __ntsc_Int16Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 2;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_INT16, source, byteOffset, length);
  }
}
class __ntsc_Uint16Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 2;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_UINT16, source, byteOffset, length);
  }
}
class __ntsc_Int32Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 4;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_INT32, source, byteOffset, length);
  }
}
class __ntsc_Uint32Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 4;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_UINT32, source, byteOffset, length);
  }
}
class __ntsc_Float32Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 4;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_FLOAT32, source, byteOffset, length);
  }
}
class __ntsc_Float64Array extends __ntsc_TypedArray {
  static BYTES_PER_ELEMENT = 8;
  constructor(source?: __NtscTypedSource, byteOffset?: number, length?: number) {
    super(__NTSC_TYPED_FLOAT64, source, byteOffset, length);
  }
}

function __ntsc_typed_fill_from(out: __ntsc_TypedArray, source: ArrayLike<number> | __ntsc_TypedArray, map: ((value: number, index: number) => number) | undefined): void {
  let index = 0;
  while (index < out.length) {
    const value = source instanceof __ntsc_TypedArray ? source.__ntsc_get(index) : __ntsc_typed_to_number(source[index]);
    out.__ntsc_set(index, map === undefined ? value : __ntsc_typed_to_number(map(value, index)));
    index += 1;
  }
}

function __ntsc_typed_create(kind: number, length: number): __ntsc_TypedArray {
  if (kind === __NTSC_TYPED_INT8) return new __ntsc_Int8Array(length);
  if (kind === __NTSC_TYPED_UINT8) return new __ntsc_Uint8Array(length);
  if (kind === __NTSC_TYPED_UINT8_CLAMPED) return new __ntsc_Uint8ClampedArray(length);
  if (kind === __NTSC_TYPED_INT16) return new __ntsc_Int16Array(length);
  if (kind === __NTSC_TYPED_UINT16) return new __ntsc_Uint16Array(length);
  if (kind === __NTSC_TYPED_INT32) return new __ntsc_Int32Array(length);
  if (kind === __NTSC_TYPED_UINT32) return new __ntsc_Uint32Array(length);
  if (kind === __NTSC_TYPED_FLOAT32) return new __ntsc_Float32Array(length);
  return new __ntsc_Float64Array(length);
}

function __ntsc_typed_create_view(kind: number, buffer: __ntsc_ArrayBuffer, byteOffset: number, length: number): __ntsc_TypedArray {
  if (kind === __NTSC_TYPED_INT8) return new __ntsc_Int8Array(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_UINT8) return new __ntsc_Uint8Array(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_UINT8_CLAMPED) return new __ntsc_Uint8ClampedArray(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_INT16) return new __ntsc_Int16Array(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_UINT16) return new __ntsc_Uint16Array(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_INT32) return new __ntsc_Int32Array(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_UINT32) return new __ntsc_Uint32Array(buffer, byteOffset, length);
  if (kind === __NTSC_TYPED_FLOAT32) return new __ntsc_Float32Array(buffer, byteOffset, length);
  return new __ntsc_Float64Array(buffer, byteOffset, length);
}

// --- DataView ----------------------------------------------------------------------

class __ntsc_DataView {
  buffer: __ntsc_ArrayBuffer;
  byteOffset: number;
  byteLength: number;
  __ntsc_address: number;

  constructor(buffer: __ntsc_ArrayBuffer, byteOffset?: number, byteLength?: number) {
    const offset = byteOffset === undefined ? 0 : __ntsc_typed_index_argument(byteOffset, "Start offset is outside the bounds of the buffer");
    if (offset > buffer.byteLength) throw new RangeError("Start offset " + offset + " is outside the bounds of the buffer");
    const length = byteLength === undefined ? buffer.byteLength - offset : __ntsc_typed_index_argument(byteLength, "Invalid DataView length");
    if (offset + length > buffer.byteLength) throw new RangeError("Invalid DataView length " + length);
    this.buffer = buffer;
    this.byteOffset = offset;
    this.byteLength = length;
    this.__ntsc_address = buffer.__ntsc_address + offset;
  }

  __ntsc_check(offset: number, size: number): number {
    const index = __ntsc_typed_index_argument(offset, "Offset is outside the bounds of the DataView");
    if (index + size > this.byteLength) throw new RangeError("Offset is outside the bounds of the DataView");
    return index;
  }

  /** Unsigned big-or-little-endian integer of `size` bytes. */
  __ntsc_read_unsigned(offset: number, size: number, littleEndian: boolean | undefined): number {
    const at = this.__ntsc_check(offset, size);
    let value = 0;
    let index = 0;
    while (index < size) {
      const byte = mem.readU8(this.__ntsc_address, at + (littleEndian === true ? size - 1 - index : index));
      value = value * 256 + byte;
      index += 1;
    }
    return value;
  }

  __ntsc_write_unsigned(offset: number, size: number, value: number, littleEndian: boolean | undefined): void {
    const at = this.__ntsc_check(offset, size);
    let rest = value;
    let index = size - 1;
    while (index >= 0) {
      const byte = rest % 256;
      mem.writeU8(this.__ntsc_address, at + (littleEndian === true ? size - 1 - index : index), byte);
      rest = (rest - byte) / 256;
      index -= 1;
    }
  }

  getUint8(offset: number): number {
    return this.__ntsc_read_unsigned(offset, 1, false);
  }
  getInt8(offset: number): number {
    const value = this.getUint8(offset);
    return value >= 128 ? value - 256 : value;
  }
  getUint16(offset: number, littleEndian?: boolean): number {
    return this.__ntsc_read_unsigned(offset, 2, littleEndian);
  }
  getInt16(offset: number, littleEndian?: boolean): number {
    const value = this.getUint16(offset, littleEndian);
    return value >= 32768 ? value - 65536 : value;
  }
  getUint32(offset: number, littleEndian?: boolean): number {
    return this.__ntsc_read_unsigned(offset, 4, littleEndian);
  }
  getInt32(offset: number, littleEndian?: boolean): number {
    const value = this.getUint32(offset, littleEndian);
    return value >= 2147483648 ? value - 4294967296 : value;
  }
  getFloat32(offset: number, littleEndian?: boolean): number {
    const at = this.__ntsc_check(offset, 4);
    // Little-endian e o do host: leitura direta (sem box nem rascunho) quando o endereco esta alinhado em 4.
    if (littleEndian === true && (this.__ntsc_address + at) % 4 === 0) return mem.readF32(this.__ntsc_address, at);
    let index = 0;
    while (index < 4) {
      mem.writeU8(__ntsc_dataview_scratch, index, mem.readU8(this.__ntsc_address, at + (littleEndian === true ? index : 3 - index)));
      index += 1;
    }
    return mem.readF32(__ntsc_dataview_scratch, 0);
  }
  getFloat64(offset: number, littleEndian?: boolean): number {
    const at = this.__ntsc_check(offset, 8);
    if (littleEndian === true && (this.__ntsc_address + at) % 4 === 0) return mem.readF64(this.__ntsc_address, at);
    let index = 0;
    while (index < 8) {
      mem.writeU8(__ntsc_dataview_scratch, index, mem.readU8(this.__ntsc_address, at + (littleEndian === true ? index : 7 - index)));
      index += 1;
    }
    return mem.readF64(__ntsc_dataview_scratch, 0);
  }
  setUint8(offset: number, value: number): void {
    this.__ntsc_write_unsigned(offset, 1, __ntsc_typed_modulo(__ntsc_typed_to_number(value), 256), false);
  }
  setInt8(offset: number, value: number): void {
    this.setUint8(offset, value);
  }
  setUint16(offset: number, value: number, littleEndian?: boolean): void {
    this.__ntsc_write_unsigned(offset, 2, __ntsc_typed_modulo(__ntsc_typed_to_number(value), 65536), littleEndian);
  }
  setInt16(offset: number, value: number, littleEndian?: boolean): void {
    this.setUint16(offset, value, littleEndian);
  }
  setUint32(offset: number, value: number, littleEndian?: boolean): void {
    this.__ntsc_write_unsigned(offset, 4, __ntsc_typed_modulo(__ntsc_typed_to_number(value), 4294967296), littleEndian);
  }
  setInt32(offset: number, value: number, littleEndian?: boolean): void {
    this.setUint32(offset, value, littleEndian);
  }
  setFloat32(offset: number, value: number, littleEndian?: boolean): void {
    const at = this.__ntsc_check(offset, 4);
    const number = __ntsc_typed_to_number(value);
    if (littleEndian === true && (this.__ntsc_address + at) % 4 === 0) {
      mem.writeF32(this.__ntsc_address, at, number);
      return;
    }
    mem.writeF32(__ntsc_dataview_scratch, 0, number);
    let index = 0;
    while (index < 4) {
      mem.writeU8(this.__ntsc_address, at + (littleEndian === true ? index : 3 - index), mem.readU8(__ntsc_dataview_scratch, index));
      index += 1;
    }
  }
  setFloat64(offset: number, value: number, littleEndian?: boolean): void {
    const at = this.__ntsc_check(offset, 8);
    const number = __ntsc_typed_to_number(value);
    if (littleEndian === true && (this.__ntsc_address + at) % 4 === 0) {
      mem.writeF64(this.__ntsc_address, at, number);
      return;
    }
    mem.writeF64(__ntsc_dataview_scratch, 0, number);
    let index = 0;
    while (index < 8) {
      mem.writeU8(this.__ntsc_address, at + (littleEndian === true ? index : 7 - index), mem.readU8(__ntsc_dataview_scratch, index));
      index += 1;
    }
  }
}

// --- element access (the lowering's targets) ----------------------------------------

/** What a list walked by a spread, a pattern or Array.from iterates: the elements of a typed array, or the array itself. */
export function __ntsc_typed_values(list: __ntsc_TypedArray | number[] | null | undefined): number[] | null | undefined {
  return list instanceof __ntsc_TypedArray ? list.values() : list;
}

/** `for...of` over a value that may be a typed array (`parser/live-loop.ts`). */
export function __ntsc_typed_is(value: unknown): boolean {
  return value instanceof __ntsc_TypedArray;
}

export function __ntsc_typed_more(array: __ntsc_TypedArray, index: number): boolean {
  return index < array.length;
}

/** `a[i]`: the element, or undefined for an index outside the array (or not an integer). */
export function __ntsc_typed_get(array: __ntsc_TypedArray, index: number): number | undefined {
  if (typeof index !== "number" || !(index >= 0 && index < array.length) || Math.floor(index) !== index) return undefined;
  return __ntsc_typed_read(array.__ntsc_kind, array.__ntsc_address, index * array.BYTES_PER_ELEMENT);
}

/** `a[i] = v`: stores the converted value when i is an index of the array; the result is v. */
export function __ntsc_typed_set(array: __ntsc_TypedArray, index: number, value: unknown): unknown {
  const number = __ntsc_typed_to_number(value);
  if (typeof index === "number" && index >= 0 && index < array.length && Math.floor(index) === index) {
    __ntsc_typed_write(array.__ntsc_kind, array.__ntsc_address, index * array.BYTES_PER_ELEMENT, number);
  }
  return value;
}

/** `a[i] op= v` (op: + - * / % & | ^ << >> >>> as 0..10): the new value. */
export function __ntsc_typed_update(array: __ntsc_TypedArray, index: number, op: number, operand: number): number {
  const current = __ntsc_typed_get(array, index);
  const left = current === undefined ? NaN : current;
  let result = 0;
  if (op === 0) result = left + operand;
  else if (op === 1) result = left - operand;
  else if (op === 2) result = left * operand;
  else if (op === 3) result = left / operand;
  else if (op === 4) result = left % operand;
  else if (op === 5) result = left & operand;
  else if (op === 6) result = left | operand;
  else if (op === 7) result = left ^ operand;
  else if (op === 8) result = left << operand;
  else if (op === 9) result = left >> operand;
  else result = left >>> operand;
  __ntsc_typed_set(array, index, result);
  return result;
}

/** `a[i]++` / `++a[i]` / `--`: the old value (postfix) or the new one (prefix). */
export function __ntsc_typed_incdec(array: __ntsc_TypedArray, index: number, delta: number, prefix: boolean): number {
  const current = __ntsc_typed_get(array, index);
  const old = current === undefined ? NaN : current;
  const updated = old + delta;
  __ntsc_typed_set(array, index, updated);
  return prefix ? updated : old;
}

// --- element access of Float64Array / Float32Array (lane de double do emitter) ------------
//
// O lowering usa estas variantes quando o tipo estatico do array e `Float64Array`/`Float32Array` (so
// eles; uniao com outro tipo fica nas funcoes genericas acima). O corpo TS e o caminho completo e
// vale para qualquer alvo (ARMv7 so executa este). Onde ha lane de double (arm64/x86_64),
// `number-lane.ts` NAO chama estas funcoes: chama `__ntsc_typed_element_address` e le/grava o
// double direto num registrador FP, sem box (KNOWN_ISSUES §312).

/** Endereco do elemento `index` do array, ou 0 quando `index` nao e um indice dele (fora, negativo, fracionario, NaN). */
export function __ntsc_typed_element_address(array: __ntsc_TypedArray, index: number): number {
  if (typeof index !== "number" || !(index >= 0 && index < array.length) || Math.floor(index) !== index) return 0;
  return array.__ntsc_address + index * array.BYTES_PER_ELEMENT;
}

/** `a[i]` de Float64Array: o elemento, ou undefined fora do array. */
export function __ntsc_typed_get_f64(array: __ntsc_TypedArray, index: number): number | undefined {
  const address = __ntsc_typed_element_address(array, index);
  return address === 0 ? undefined : mem.readF64(address, 0);
}

/** `a[i]` de Float32Array: o elemento, ou undefined fora do array. */
export function __ntsc_typed_get_f32(array: __ntsc_TypedArray, index: number): number | undefined {
  const address = __ntsc_typed_element_address(array, index);
  return address === 0 ? undefined : mem.readF32(address, 0);
}

/** `a[i] = v` de Float64Array: grava quando i e indice do array; o valor da expressao e v, sem conversao. */
export function __ntsc_typed_set_f64(array: __ntsc_TypedArray, index: number, value: unknown): unknown {
  const number = __ntsc_typed_to_number(value);
  const address = __ntsc_typed_element_address(array, index);
  if (address !== 0) mem.writeF64(address, 0, number);
  return value;
}

/** `a[i] = v` de Float32Array: grava (arredondado a float) quando i e indice do array; o valor da expressao e v. */
export function __ntsc_typed_set_f32(array: __ntsc_TypedArray, index: number, value: unknown): unknown {
  const number = __ntsc_typed_to_number(value);
  const address = __ntsc_typed_element_address(array, index);
  if (address !== 0) mem.writeF32(address, 0, number);
  return value;
}

/** `a[i] op= v` de Float64Array para `op` em 0..3 (+ - * /): o resultado; fora do array e NaN e nada e gravado. */
export function __ntsc_typed_update_f64(array: __ntsc_TypedArray, index: number, op: number, operand: number): number {
  const address = __ntsc_typed_element_address(array, index);
  if (address === 0) return NaN;
  const left = mem.readF64(address, 0);
  let result = 0;
  if (op === 0) result = left + operand;
  else if (op === 1) result = left - operand;
  else if (op === 2) result = left * operand;
  else result = left / operand;
  mem.writeF64(address, 0, result);
  return result;
}

/** `a[i] op= v` de Float32Array para `op` em 0..3 (+ - * /): o resultado (antes do arredondamento a float). */
export function __ntsc_typed_update_f32(array: __ntsc_TypedArray, index: number, op: number, operand: number): number {
  const address = __ntsc_typed_element_address(array, index);
  if (address === 0) return NaN;
  const left = mem.readF32(address, 0);
  let result = 0;
  if (op === 0) result = left + operand;
  else if (op === 1) result = left - operand;
  else if (op === 2) result = left * operand;
  else result = left / operand;
  mem.writeF32(address, 0, result);
  return result;
}

/** `a[i]++` / `--` de Float64Array: o valor antigo (posfixo) ou o novo (prefixo); fora do array e NaN. */
export function __ntsc_typed_incdec_f64(array: __ntsc_TypedArray, index: number, delta: number, prefix: boolean): number {
  const address = __ntsc_typed_element_address(array, index);
  if (address === 0) return NaN;
  const old = mem.readF64(address, 0);
  const updated = old + delta;
  mem.writeF64(address, 0, updated);
  return prefix ? updated : old;
}

/** `a[i]++` / `--` de Float32Array: o valor antigo (posfixo) ou o novo antes do arredondamento (prefixo). */
export function __ntsc_typed_incdec_f32(array: __ntsc_TypedArray, index: number, delta: number, prefix: boolean): number {
  const address = __ntsc_typed_element_address(array, index);
  if (address === 0) return NaN;
  const old = mem.readF32(address, 0);
  const updated = old + delta;
  mem.writeF32(address, 0, updated);
  return prefix ? updated : old;
}

export {
  __ntsc_ArrayBuffer,
  __ntsc_DataView,
  __ntsc_Float32Array,
  __ntsc_Float64Array,
  __ntsc_Int16Array,
  __ntsc_Int32Array,
  __ntsc_Int8Array,
  __ntsc_TypedArray,
  __ntsc_Uint16Array,
  __ntsc_Uint32Array,
  __ntsc_Uint8Array,
  __ntsc_Uint8ClampedArray,
};
