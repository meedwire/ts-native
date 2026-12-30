// One record of the file, written and read back with its check. Numbers are little-endian; the table of the fields is in `../README.md`.
import { crc32 } from "./crc.ts";

export const REMOVED = 0, TEXT = 1, NUMBER = 2, FLAG = 3, BYTES = 4, OBJECT = 5, CLEAR = 6;
/** "NKV", version 1, and four bytes kept for later. */
const HEADER: readonly number[] = [0x4e, 0x4b, 0x56, 1, 0, 0, 0, 0];
export const HEADER_SIZE = 8;
/** The bytes of a record that are not the key nor the value. */
export const HEAD_SIZE = 12;
export const LONGEST_KEY = 65535;

export function writeHeader(into: Uint8Array): void {
  for (let i = 0; i < HEADER_SIZE; i++) into[i] = HEADER[i] ?? 0;
}

export function hasHeader(file: Uint8Array): boolean {
  if (file.length < HEADER_SIZE) return false;
  for (let i = 0; i < HEADER_SIZE; i++) if (file[i] !== HEADER[i]) return false;
  return true;
}

function write32(into: Uint8Array, at: number, value: number): void {
  into[at] = value & 255;
  into[at + 1] = (value >>> 8) & 255;
  into[at + 2] = (value >>> 16) & 255;
  into[at + 3] = (value >>> 24) & 255;
}

function read32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16) | ((bytes[at + 3] ?? 0) << 24)) >>> 0;
}

/** Writes a record at `at` of `into`, which has room for it, and says where it ends. */
export function writeRecord(into: Uint8Array, at: number, kind: number, key: Uint8Array, value: Uint8Array): number {
  const end = at + HEAD_SIZE + key.length + value.length;
  write32(into, at + 4, value.length);
  into[at + 8] = key.length & 255;
  into[at + 9] = key.length >>> 8;
  into[at + 10] = kind;
  into[at + 11] = 0;
  into.set(key, at + HEAD_SIZE);
  into.set(value, at + HEAD_SIZE + key.length);
  write32(into, at, crc32(into, at + 4, end));
  return end;
}

/** A key and a value of the sizes that the kind takes. */
function fits(kind: number, key: number, value: number): boolean {
  if (kind === CLEAR) return key === 0 && value === 0;
  if (kind > CLEAR || key === 0) return false;
  if (kind === REMOVED) return value === 0;
  if (kind === NUMBER) return value === 8;
  return kind !== FLAG || value === 1;
}

// The fields of the record at `at`. Its key starts at `at + HEAD_SIZE`, and its value right after the key.
export function kindAt(file: Uint8Array, at: number): number { return file[at + 10] ?? 0; }
export function keySizeAt(file: Uint8Array, at: number): number { return (file[at + 8] ?? 0) | ((file[at + 9] ?? 0) << 8); }

/**
 * Where the record at `at` ends, or -1 when what is there is not a whole record that passes its check. It makes no object and no view: opening calls
 * it for each record, and each of those costs microseconds in a phone.
 */
export function recordEnd(file: Uint8Array, at: number): number {
  if (at + HEAD_SIZE > file.length) return -1;
  const size = read32(file, at + 4), keySize = keySizeAt(file, at), end = at + HEAD_SIZE + keySize + size;
  if (end > file.length || !fits(kindAt(file, at), keySize, size) || crc32(file, at + 4, end) !== read32(file, at)) return -1;
  return end;
}
