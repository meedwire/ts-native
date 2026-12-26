/**
 * What the functions of `bridge.ts` share: values that Swift lends in memory, and values that go out in memory of their
 * own, which Swift gives back with `free`. A length of -1 is no value.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { isize, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";

const lentC = foreign.lib("c");
const lentRoom = lentC.fn<(bytes: usize) => ptr>("malloc");
const lentCopy = lentC.fn<(into: ptr, text: utf8, bytes: usize) => ptr>("memcpy");
const lentText = lentC.fn<(at: ptr, what: utf8) => utf8>("strstr");

/** What the text ends with is a zero that its length does not count. */
export function lentTextIn(at: ptr, length: isize): string {
  let read: string = lentText(at, "");
  // What is read as C ends at each zero of the text.
  while (read.byteLength < length) read += "\u0000" + lentText(mem.addr(at) + read.byteLength + 1, "");
  return read;
}
export function lentBytesIn(at: ptr, length: isize): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) bytes[i] = mem.readU8(at, i);
  return bytes;
}
export function lentNumbersIn(at: ptr, length: isize): number[] {
  const list: number[] = [];
  for (let i = 0; i < length; i += 1) list.push(mem.readF64(at, i * 8));
  return list;
}
/** Each text comes after its length, in 4 bytes. */
export function lentTextsIn(at: ptr, length: isize): string[] {
  const list: string[] = [], start = mem.addr(at);
  let from = 0;
  for (let i = 0; i < length; i += 1) {
    const size = mem.readU32(at, from);
    list.push(lentTextIn(start + from + 4, size));
    from += size + 5;
  }
  return list;
}

/** The place of the answer has an address and a length. */
function lentOut(answer: ptr, at: ptr, length: number): void {
  mem.writePtr(answer, 0, at);
  mem.writeI32(answer, 8, length);
}
export function lentNothingOut(answer: ptr): void { mem.writeI32(answer, 8, -1); }
export function lentTextOut(answer: ptr, text: string): void {
  const at = lentRoom(text.byteLength + 1);
  lentCopy(at, text, text.byteLength);
  lentOut(answer, at, text.byteLength);
}
export function lentBytesOut(answer: ptr, bytes: Uint8Array): void {
  const at = lentRoom(bytes.length + 1);
  for (let i = 0; i < bytes.length; i += 1) mem.writeU8(at, i, bytes[i] ?? 0);
  lentOut(answer, at, bytes.length);
}
export function lentNumbersOut(answer: ptr, list: readonly number[]): void {
  const at = lentRoom(list.length * 8 + 8);
  for (let i = 0; i < list.length; i += 1) mem.writeF64(at, i * 8, list[i] ?? 0);
  lentOut(answer, at, list.length);
}
export function lentTextsOut(answer: ptr, list: readonly string[]): void {
  let size = 1;
  for (const text of list) size += text.byteLength + 4;
  const at = lentRoom(size), start = mem.addr(at);
  let from = 0;
  for (const text of list) {
    mem.writeU32(at, from, text.byteLength);
    lentCopy(start + from + 4, text, text.byteLength);
    from += text.byteLength + 4;
  }
  lentOut(answer, at, list.length);
}
/** An error goes in the second half of the place, and the first says nothing. */
export function lentErrorOut(answer: ptr, message: string): void {
  lentNothingOut(answer);
  lentTextOut(mem.addr(answer) + 16, message);
}
