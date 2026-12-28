/** The rooms of `canonical-raw.ts`: where its tables are, and where a text is decomposed. */
import { foreign, type i32, type ptr } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";
import "./canonical-raw.ts";
import { __NTSC_UNICODE_CANONICAL, __NTSC_UNICODE_CLASSES } from "./unicode-canonical.ts";

const __ntsc_unicode_c = foreign.lib("c");
const __ntsc_unicode_table_bytes = __ntsc_unicode_c.fn<(packed: ptr, most: i32) => i32>("ntsc_unicode_table_bytes");
const __ntsc_unicode_lay_out = __ntsc_unicode_c.fn<(packed: ptr, table: ptr, most: i32) => void>("ntsc_unicode_lay_out");
const __ntsc_unicode_lay_classes = __ntsc_unicode_c.fn<(packed: ptr, table: ptr) => void>("ntsc_unicode_lay_classes");
const __ntsc_unicode_lay = __ntsc_unicode_c.fn<(items: ptr, first: i32, start: ptr, end: ptr, limit: i32) => i32>("ntsc_unicode_lay");

/** `bytes` bytes to write in, which live as long as the text does. */
export function __ntsc_unicode_room(bytes: number): string {
  return __ntsc_string_from_bytes_native(0, bytes);
}

/** The table of `packed`, with room for `most` blocks. */
export function __ntsc_unicode_table(packed: string, most: number): string {
  const start = __ntsc_string_data_address_native(packed), room = __ntsc_unicode_room(__ntsc_unicode_table_bytes(start, most));
  __ntsc_unicode_lay_out(start, __ntsc_string_data_address_native(room), most);
  return room;
}

let __ntsc_unicode_canonical_room = "";

/** The address of the canonical table, which also has the combining classes. */
export function __ntsc_unicode_canonical(): number {
  if (__ntsc_unicode_canonical_room === "") {
    const room = __ntsc_unicode_table(__NTSC_UNICODE_CANONICAL, 200);
    __ntsc_unicode_lay_classes(__ntsc_string_data_address_native(__NTSC_UNICODE_CLASSES), __ntsc_string_data_address_native(room));
    __ntsc_unicode_canonical_room = room;
  }
  return __ntsc_string_data_address_native(__ntsc_unicode_canonical_room);
}

/**
 * Where texts are decomposed, after a head of 32 bytes: the addresses of the two tables, how many bytes were read, and a number of class 0. It is
 * used again by the next text, unless it had to grow past `__NTSC_UNICODE_KEEP` numbers.
 */
const __NTSC_UNICODE_KEEP = 1024;
let __ntsc_unicode_items_text = "";
let __ntsc_unicode_items_size = 0;

export function __ntsc_unicode_items(): number {
  return __ntsc_string_data_address_native(__ntsc_unicode_items_text) + 32;
}

/** Leaves behind a room that a long text made. */
export function __ntsc_unicode_items_done(): void {
  if (__ntsc_unicode_items_size <= __NTSC_UNICODE_KEEP) return;
  __ntsc_unicode_items_text = "";
  __ntsc_unicode_items_size = 0;
}

/** Makes room for `least` numbers, where the first `used` are kept, and gives how many there is room for. */
export function __ntsc_unicode_items_room(used: number, least: number): number {
  if (__ntsc_unicode_items_size >= least) return __ntsc_unicode_items_size;
  let size = __NTSC_UNICODE_KEEP;
  while (size < least) size = size * 2;
  const room = __ntsc_unicode_room(size * 4 + 32), start = __ntsc_string_data_address_native(room);
  mem.fill(start, 0, 32);
  if (used > 0) mem.copy(start + 32, __ntsc_unicode_items(), used * 4);
  __ntsc_unicode_items_text = room;
  __ntsc_unicode_items_size = size;
  return size;
}

/** The most that one code point becomes is 18, U+FDFA; `ntsc_unicode_lay` stops before a room with less than this. */
const __NTSC_UNICODE_MOST = 20;

/**
 * Writes the text without its first `skip` bytes in NFD, or in NFKD with the address of the `compat` table, after
 * the first `from` numbers of `__ntsc_unicode_items`, and gives where it ends. The room can be another one after this. The number before `from` is not a mark.
 */
export function __ntsc_unicode_decompose(value: string, skip: number, compat: number, from: number): number {
  const canonical = __ntsc_unicode_canonical(), start = __ntsc_string_data_address_native(value), end = start + __ntsc_string_byte_length_native(value);
  let at = start + skip, to = from;
  while (at < end) {
    // A number for each byte is enough for most texts.
    const limit = __ntsc_unicode_items_room(to, to + end - at + __NTSC_UNICODE_MOST), items = __ntsc_unicode_items();
    mem.writeUsize(items, -32, canonical);
    mem.writeUsize(items, -24, compat);
    to = __ntsc_unicode_lay(items, to, at, end, limit);
    at = at + mem.readU32(items, -16);
  }
  return to;
}
