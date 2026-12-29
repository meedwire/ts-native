// What is inside an Android app file (`.apk`, a zip): where each file is and how it was summed. A version that came with the installer stays there, never
// copied out: a difference is applied over the file in its place. No `native:` here: the command that publishes runs in Bun.
import { LIBRARY } from "./library.ts";

export interface Packed {
  readonly path: string;
  /** CRC-32 of what it is, and how many bytes. */
  readonly sum: number;
  readonly size: number;
  /** As it is, not compressed: it can be read in its place. */
  readonly stored: boolean;
  /** Bytes it takes here, and where what introduces it begins (`startOf`). */
  readonly taken: number;
  readonly header: number;
}
export type ReadAt = (at: number, length: number) => Uint8Array;

/** What the build says of the Android side of the app. */
export const HOST_NOTE = "assets/ts-native-host.txt";
const END = 0x06054b50, ENTRY = 0x02014b50, END_BYTES = 22, ENTRY_BYTES = 46, HEADER_BYTES = 30;

const u16 = (bytes: Uint8Array, at: number): number => (bytes[at] ?? 0) + (bytes[at + 1] ?? 0) * 256;
const u32 = (bytes: Uint8Array, at: number): number => u16(bytes, at) + u16(bytes, at + 2) * 65536;

/** Empty when it is not one of these. The tools of Android write no comment after the end. */
export function packedIn(size: number, read: ReadAt): Packed[] {
  if (size < END_BYTES) return [];
  const end = read(size - END_BYTES, END_BYTES);
  if (u32(end, 0) !== END) return [];
  const list = read(u32(end, 16), u32(end, 12)), found: Packed[] = [];
  for (let at = 0; at + ENTRY_BYTES <= list.length && u32(list, at) === ENTRY;) {
    const length = u16(list, at + 28);
    let path = "";
    for (let i = 0; i < length; i++) path += String.fromCharCode(list[at + ENTRY_BYTES + i] ?? 0);
    found.push({ path, sum: u32(list, at + 16), size: u32(list, at + 24), stored: u16(list, at + 10) === 0, taken: u32(list, at + 20), header: u32(list, at + 42) });
    at += ENTRY_BYTES + length + u16(list, at + 30) + u16(list, at + 32);
  }
  return found;
}
/** Where the bytes of a file begin. */
export function startOf(one: Packed, read: ReadAt): number {
  const header = read(one.header, HEADER_BYTES);
  return one.header + HEADER_BYTES + u16(header, 26) + u16(header, 28);
}

/** The path in the folder of a version; empty when an update does not bring it. */
export function versionPath(path: string): string {
  if (path.startsWith("lib/") && path.endsWith("/" + LIBRARY)) return LIBRARY;
  return path.startsWith("assets/assets/") && !path.endsWith("/") ? path.slice(7) : "";
}
/** Names what an update does not bring and a version needs as it was: the Java classes of the app, its permissions and its addresses. */
export function hostOf(all: readonly Packed[]): string {
  const sums = all.filter(({ path }) => path === HOST_NOTE || (path.startsWith("classes") && path.endsWith(".dex"))).map(({ path, sum }) => path + ":" + sum).sort();
  let mark = 0;
  for (const letter of new Uint8Array([...sums.join(",")].map((one) => one.charCodeAt(0)))) mark = (Math.imul(mark, 31) + letter) >>> 0;
  return mark.toString(16);
}
