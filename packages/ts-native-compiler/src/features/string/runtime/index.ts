/**
 * A string is stored as UTF-8 with two counts: `length`, in UTF-16 units, and byteLength. The two are the same exactly
 * when the text is ASCII; then a position is the byte, and every method below takes that path first. In any other text
 * the position is looked for from the cursor, which remembers the last place found.
 *
 * Half of a surrogate pair, which only a cut in the middle of a character makes, is stored as three bytes (ED A0..BF xx,
 * as in WTF-8). `+` joins two halves in the four bytes of the character, so a text always has one spelling and strings
 * compare by their bytes.
 */
import { mem } from "native:mem";

function __ntsc_string_is_nan(value: number): boolean {
  return value !== value;
}

function __ntsc_string_clamp_range(value: number, upper: number): number {
  if (__ntsc_string_is_nan(value)) return 0;
  if (value < 0) return 0;
  if (value > upper) return upper;
  return value;
}

/** ToIntegerOrInfinity for slice positions; zero is canonical positive zero. */
function __ntsc_string_slice_integer(value: number): number {
  if (__ntsc_string_is_nan(value)) return 0;
  const integer = value < 0 ? Math.ceil(value) : Math.floor(value);
  return integer === 0 ? 0 : integer;
}

function __ntsc_string_slice_index(
  value: number | undefined,
  length: number,
  fallback: number,
): number {
  let index = __ntsc_string_slice_integer(value === undefined ? fallback : value);
  if (index < 0) index = length + index;
  if (index < 0) return 0;
  if (index > length) return length;
  return index;
}

/** `search` is at byte `from` of `value`. UTF-8 synchronizes itself: a match never starts inside a character of a well-formed text. */
function __ntsc_string_has_prefix_at(
  value: string,
  search: string,
  from: number,
): boolean {
  const searchLength = __ntsc_string_byte_length_native(search);
  let i = 0;
  while (i < searchLength) {
    if (
      __ntsc_string_byte_at_native(value, from + i) !==
        __ntsc_string_byte_at_native(search, i)
    ) {
      return false;
    }
    i = i + 1;
  }
  return true;
}

/** The first byte from `from` (0..byteLength) where `search`, not empty, starts, or -1. */
function __ntsc_string_find(value: string, search: string, from: number): number {
  const limit = __ntsc_string_byte_length_native(value) - __ntsc_string_byte_length_native(search), first = __ntsc_string_byte_at_native(search, 0);
  let i = from;
  while (i <= limit) {
    if (__ntsc_string_byte_at_native(value, i) === first && __ntsc_string_has_prefix_at(value, search, i)) return i;
    i = i + 1;
  }
  return -1;
}

/** The last byte up to `from` where `search`, not empty, starts, or -1. */
function __ntsc_string_find_last(value: string, search: string, from: number): number {
  const limit = __ntsc_string_byte_length_native(value) - __ntsc_string_byte_length_native(search);
  let i = from > limit ? limit : from;
  while (i >= 0) {
    if (__ntsc_string_has_prefix_at(value, search, i)) return i;
    i = i - 1;
  }
  return -1;
}

// The last place found in a text that is not ASCII: the byte where a character starts, and its unit. A loop over the
// positions goes on from here, and not from the start of the text. The text is kept so that no other takes its address.
let __ntsc_string_cursor_text = "";
let __ntsc_string_cursor_byte = 0;
let __ntsc_string_cursor_unit = 0;

/** Moves the cursor to the last character that starts at or before unit `unit` and at or before byte `byte`. */
function __ntsc_string_seek(value: string, unit: number, byte: number): void {
  const size = __ntsc_string_byte_length_native(value), units = __ntsc_string_length_native(value);
  let at = 0, seen = 0;
  if (__ntsc_string_data_address_native(value) === __ntsc_string_data_address_native(__ntsc_string_cursor_text)) {
    // From the cursor, unless the start is nearer.
    if (__ntsc_string_cursor_unit <= unit * 2 && __ntsc_string_cursor_byte <= byte * 2) {
      at = __ntsc_string_cursor_byte;
      seen = __ntsc_string_cursor_unit;
    }
  } else {
    __ntsc_string_cursor_text = value;
  }
  if (units - unit < unit - seen && size - byte < byte - at) {
    at = size;
    seen = units;
  }
  while (seen > unit || at > byte) {
    at = at - 1;
    let lead = __ntsc_string_byte_at_native(value, at);
    while (lead < 0xc0 && lead >= 0x80 && at > 0) {
      at = at - 1;
      lead = __ntsc_string_byte_at_native(value, at);
    }
    seen = seen - (lead < 0xf0 ? 1 : 2);
  }
  while (seen < unit && at < byte) {
    const lead = __ntsc_string_byte_at_native(value, at);
    if (lead < 0x80) {
      at = at + 1;
      seen = seen + 1;
    } else if (lead < 0xf0) {
      at = at + (lead < 0xe0 ? 2 : 3);
      seen = seen + 1;
    } else {
      if (seen + 2 > unit) break;
      at = at + 4;
      seen = seen + 2;
    }
  }
  __ntsc_string_cursor_byte = at;
  __ntsc_string_cursor_unit = seen;
}

/** The code point of the character at byte `at`: half of a pair is its own. */
function __ntsc_string_point(value: string, at: number): number {
  const lead = __ntsc_string_byte_at_native(value, at);
  if (lead < 0x80) return lead;
  const second = __ntsc_string_byte_at_native(value, at + 1) & 63;
  if (lead < 0xe0) return ((lead & 31) << 6) | second;
  const third = __ntsc_string_byte_at_native(value, at + 2) & 63;
  if (lead < 0xf0) return ((lead & 15) << 12) | (second << 6) | third;
  return ((lead & 7) << 18) | (second << 12) | (third << 6) | (__ntsc_string_byte_at_native(value, at + 3) & 63);
}

/** charCodeAt in a text that is not ASCII. */
function __ntsc_string_unit(value: string, index: number): number {
  if (!(index >= 0 && index < __ntsc_string_length_native(value)) || Math.floor(index) !== index) return NaN;
  __ntsc_string_seek(value, index, __ntsc_string_byte_length_native(value));
  const point = __ntsc_string_point(value, __ntsc_string_cursor_byte);
  if (point < 0x10000) return point;
  return __ntsc_string_cursor_unit === index ? 0xd7c0 + (point >> 10) : 0xdc00 + (point & 1023);
}

/** The text of one code point; of half of a surrogate pair too, which `+` joins to the other half. */
export function __ntsc_string_from_point(code: number): string {
  if (code < 0x80) return __ntsc_string_from_code_unit_native(code);
  if (code < 0x800) {
    const out = __ntsc_string_slice_native("\u00e9", 0, 2), bytes = __ntsc_string_data_address_native(out);
    mem.writeU8(bytes, 0, 0xc0 | (code >> 6));
    mem.writeU8(bytes, 1, 0x80 | (code & 63));
    return out;
  }
  if (code < 0x10000) {
    // A copy of a half is marked as text that may hold one: that is what `+` and the outputs look at.
    const out = __ntsc_string_slice_native(code >= 0xd800 && code <= 0xdfff ? "\ud800" : "\u4e2d", 0, 3);
    const bytes = __ntsc_string_data_address_native(out);
    mem.writeU8(bytes, 0, 0xe0 | (code >> 12));
    mem.writeU8(bytes, 1, 0x80 | ((code >> 6) & 63));
    mem.writeU8(bytes, 2, 0x80 | (code & 63));
    return out;
  }
  const out = __ntsc_string_slice_native("\u{1f642}", 0, 4), bytes = __ntsc_string_data_address_native(out);
  mem.writeU8(bytes, 0, 0xf0 | (code >> 18));
  mem.writeU8(bytes, 1, 0x80 | ((code >> 12) & 63));
  mem.writeU8(bytes, 2, 0x80 | ((code >> 6) & 63));
  mem.writeU8(bytes, 3, 0x80 | (code & 63));
  return out;
}

/** The units `from` to `to` (0 <= from < to <= length) of a text that is not ASCII. */
function __ntsc_string_unit_slice(value: string, from: number, to: number): string {
  const size = __ntsc_string_byte_length_native(value);
  __ntsc_string_seek(value, from, size);
  let start = __ntsc_string_cursor_byte;
  let head = "";
  if (__ntsc_string_cursor_unit < from) {
    head = __ntsc_string_from_point(0xdc00 + (__ntsc_string_point(value, start) & 1023));
    start = start + 4;
  }
  __ntsc_string_seek(value, to, size);
  const end = __ntsc_string_cursor_byte;
  const cut = __ntsc_string_cursor_unit < to;
  const middle = end > start ? __ntsc_string_slice_native(value, start, end) : "";
  if (!cut) return head + middle;
  return head + middle + __ntsc_string_from_point(0xd7c0 + (__ntsc_string_point(value, end) >> 10));
}

/**
 * A text to look for that starts with a low half or ends with a high one can be found in the middle of a character of
 * four bytes, where its own bytes are not: it is looked for unit by unit.
 */
function __ntsc_string_splits_pair(search: string): boolean {
  const size = __ntsc_string_byte_length_native(search);
  if (size === __ntsc_string_length_native(search)) return false;
  if (__ntsc_string_byte_at_native(search, 0) === 0xed && __ntsc_string_byte_at_native(search, 1) >= 0xb0) return true;
  if (size < 3 || __ntsc_string_byte_at_native(search, size - 3) !== 0xed) return false;
  const second = __ntsc_string_byte_at_native(search, size - 2);
  return second >= 0xa0 && second < 0xb0;
}

/** indexOf by units, for a `search` that splits a pair. */
function __ntsc_string_unit_find(value: string, search: string, from: number, step: number): number {
  const length = __ntsc_string_length_native(search), limit = __ntsc_string_length_native(value) - length;
  let i = step < 0 && from > limit ? limit : from;
  while (i >= 0 && i <= limit) {
    if (__ntsc_string_slice_api(value, i, i + length) === search) return i;
    i = i + step;
  }
  return -1;
}

/**
 * A string method or `.length` read on undefined/null (a value the types said was
 * a string): Node's TypeError. The data of a non-string was read as a string's
 * before, and the process crashed (SIGSEGV, KNOWN_ISSUES §229).
 */
function __ntsc_string_nullish_receiver(value: unknown, name: string): never {
  throw new TypeError("Cannot read properties of " + (value === null ? "null" : "undefined") + " (reading '" + name + "')");
}

export function __ntsc_string_length_api(value: string): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "length");
  return __ntsc_string_length_native(value);
}

export function __ntsc_string_char_code_at_api(
  value: string,
  index?: number,
): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "charCodeAt");
  if (__ntsc_string_byte_length_native(value) === __ntsc_string_length_native(value)) {
    return __ntsc_string_byte_at_native(value, index === undefined ? 0 : index);
  }
  return __ntsc_string_unit(value, index === undefined ? 0 : index);
}

export function __ntsc_string_byte_length_api(value: string): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "byteLength");
  return __ntsc_string_byte_length_native(value);
}

export function __ntsc_string_byte_at_api(
  value: string,
  index?: number,
): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "byteAt");
  return __ntsc_string_byte_at_native(value, index === undefined ? 0 : index);
}

/**
 * The byte lane of slice, indexOf and lastIndexOf: positions are UTF-8 bytes. A runtime that keeps raw bytes in a string (an HTTP body, a
 * TLS record) or scans text by its ASCII delimiters asks for this one, and never mixes it with positions of the other.
 */
export function __ntsc_string_byte_slice_api(
  value: string,
  start?: number,
  end?: number,
): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "byteSlice");
  const length = __ntsc_string_byte_length_native(value);
  const from = __ntsc_string_slice_index(start, length, 0);
  const to = __ntsc_string_slice_index(end, length, length);
  if (to <= from) return "";
  if (from === 0 && to === length) return value;
  if (to - from === 1) return __ntsc_string_from_code_unit_native(__ntsc_string_byte_at_native(value, from));
  return __ntsc_string_slice_native(value, from, to);
}

export function __ntsc_string_byte_index_of_api(
  value: string,
  search: string,
  position?: number,
): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "byteIndexOf");
  const from = __ntsc_string_clamp_range(position === undefined ? 0 : position, __ntsc_string_byte_length_native(value));
  return __ntsc_string_byte_length_native(search) === 0 ? from : __ntsc_string_find(value, search, from);
}

export function __ntsc_string_byte_last_index_of_api(
  value: string,
  search: string,
  position?: number,
): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "byteLastIndexOf");
  const length = __ntsc_string_byte_length_native(value);
  const from = __ntsc_string_clamp_range(position === undefined ? length : position, length);
  return __ntsc_string_byte_length_native(search) === 0 ? from : __ntsc_string_find_last(value, search, from);
}

export function __ntsc_string_char_at_api(
  value: string,
  index?: number,
): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "charAt");
  if (__ntsc_string_byte_length_native(value) === __ntsc_string_length_native(value)) {
    const byte = __ntsc_string_byte_at_native(value, index === undefined ? 0 : index);
    // ASCII sai da tabela estatica de internacao do emissor (zero alocacao). Ver getOrCreateSingleByteTable em llvm/emitter/expr.ts.
    return __ntsc_string_is_nan(byte) ? "" : __ntsc_string_from_code_unit_native(byte);
  }
  const code = __ntsc_string_unit(value, index === undefined ? 0 : index);
  return __ntsc_string_is_nan(code) ? "" : __ntsc_string_from_point(code);
}

export function __ntsc_string_slice_api(
  value: string,
  start?: number,
  end?: number,
): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "slice");
  const length = __ntsc_string_length_native(value);
  const from = __ntsc_string_slice_index(start, length, 0);
  const to = __ntsc_string_slice_index(end, length, length);
  if (to <= from) return "";
  // Fatia completa devolve a PROPRIA string: imutavel, identidade inobservavel.
  // E o caso comum do trim (quase nada tem espaco em volta).
  if (from === 0 && to === length) return value;
  if (__ntsc_string_byte_length_native(value) !== length) return __ntsc_string_unit_slice(value, from, to);
  if (to - from === 1) return __ntsc_string_from_code_unit_native(__ntsc_string_byte_at_native(value, from));
  // Era um laco `out = out + charAt(i)`: 2 alocacoes por caractere mais uma
  // COPIA INTEIRA de `out` por passo — O(n^2). O slice nativo e 1 buffer +
  // 1 objeto + memcpy, e ja e o que o JSON.stringify usa.
  return __ntsc_string_slice_native(value, from, to);
}

export function __ntsc_string_substring_api(
  value: string,
  start?: number,
  end?: number,
): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "substring");
  const length = __ntsc_string_length_native(value);
  let from = __ntsc_string_clamp_range(start === undefined ? 0 : start, length);
  let to = __ntsc_string_clamp_range(end === undefined ? length : end, length);
  if (from > to) {
    const swap = from;
    from = to;
    to = swap;
  }
  return __ntsc_string_slice_api(value, from, to);
}

export function __ntsc_string_index_of_api(
  value: string,
  search: string,
  position?: number,
): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "indexOf");
  const length = __ntsc_string_length_native(value);
  const searchLength = __ntsc_string_length_native(search);
  const from = __ntsc_string_clamp_range(
    position === undefined ? 0 : position,
    length,
  );
  if (searchLength === 0) return from;
  if (__ntsc_string_byte_length_native(value) === length) return __ntsc_string_find(value, search, from);
  if (__ntsc_string_splits_pair(search)) return __ntsc_string_unit_find(value, search, from, 1);
  const size = __ntsc_string_byte_length_native(value);
  __ntsc_string_seek(value, from, size);
  const found = __ntsc_string_find(value, search, __ntsc_string_cursor_unit < from ? __ntsc_string_cursor_byte + 4 : __ntsc_string_cursor_byte);
  if (found < 0) return -1;
  __ntsc_string_seek(value, length, found);
  return __ntsc_string_cursor_unit;
}

export function __ntsc_string_last_index_of_api(
  value: string,
  search: string,
  position?: number,
): number {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "lastIndexOf");
  const length = __ntsc_string_length_native(value);
  const searchLength = __ntsc_string_length_native(search);
  const clamped = __ntsc_string_clamp_range(
    position === undefined ? length : position,
    length,
  );
  if (searchLength === 0) return clamped;
  if (__ntsc_string_byte_length_native(value) === length) return __ntsc_string_find_last(value, search, clamped);
  if (__ntsc_string_splits_pair(search)) return __ntsc_string_unit_find(value, search, Math.floor(clamped), -1);
  __ntsc_string_seek(value, clamped, __ntsc_string_byte_length_native(value));
  const found = __ntsc_string_find_last(value, search, __ntsc_string_cursor_byte);
  if (found < 0) return -1;
  __ntsc_string_seek(value, length, found);
  return __ntsc_string_cursor_unit;
}

export function __ntsc_string_starts_with_api(
  value: string,
  search: string,
  position?: number,
): boolean {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "startsWith");
  const length = __ntsc_string_length_native(value);
  const from = __ntsc_string_clamp_range(
    position === undefined ? 0 : position,
    length,
  );
  if (__ntsc_string_byte_length_native(value) === length) return __ntsc_string_has_prefix_at(value, search, from);
  if (__ntsc_string_splits_pair(search)) {
    return __ntsc_string_slice_api(value, from, from + __ntsc_string_length_native(search)) === search;
  }
  __ntsc_string_seek(value, from, __ntsc_string_byte_length_native(value));
  return __ntsc_string_has_prefix_at(value, search, __ntsc_string_cursor_unit < from ? __ntsc_string_cursor_byte + 4 : __ntsc_string_cursor_byte);
}

export function __ntsc_string_ends_with_api(
  value: string,
  search: string,
  endPosition?: number,
): boolean {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "endsWith");
  const length = __ntsc_string_length_native(value);
  const searchLength = __ntsc_string_length_native(search);
  const end = __ntsc_string_clamp_range(
    endPosition === undefined ? length : endPosition,
    length,
  );
  const start = end - searchLength;
  if (start < 0) return false;
  if (__ntsc_string_byte_length_native(value) === length) return __ntsc_string_has_prefix_at(value, search, start);
  if (__ntsc_string_splits_pair(search)) return __ntsc_string_slice_api(value, start, end) === search;
  if (searchLength === 0) return true;
  __ntsc_string_seek(value, end, __ntsc_string_byte_length_native(value));
  const at = __ntsc_string_cursor_byte - __ntsc_string_byte_length_native(search);
  return __ntsc_string_cursor_unit === end && at >= 0 && __ntsc_string_has_prefix_at(value, search, at);
}

export function __ntsc_string_includes_api(
  value: string,
  search: string,
  position?: number,
): boolean {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "includes");
  return __ntsc_string_index_of_api(value, search, position) >= 0;
}

/* The other case of a letter past ASCII: Latin, Greek, Cyrillic, Armenian and Vietnamese, whose two cases take the same bytes in UTF-8. */
/* What JavaScript writes with more letters (U+0149, U+0390), the final sigma and the rarer letters stay as they are.                    */
function __ntsc_string_other_case(c: number, upper: boolean): number {
  // Pairs one after the other, the capital first: on even numbers, or on odd ones.
  if ((c >= 0x100 && c <= 0x137 && c !== 0x130 && c !== 0x131) || (c >= 0x14a && c <= 0x177) || (c >= 0x1a0 && c <= 0x1a5) || (c >= 0x1de && c <= 0x1ef) ||
    (c >= 0x1f8 && c <= 0x21f) || (c >= 0x222 && c <= 0x233) || (c >= 0x246 && c <= 0x24f) || (c >= 0x3d8 && c <= 0x3ef) || (c >= 0x460 && c <= 0x481) ||
    (c >= 0x48a && c <= 0x4bf) || (c >= 0x4d0 && c <= 0x52f) || (c >= 0x1e00 && c <= 0x1e95) || (c >= 0x1ea0 && c <= 0x1eff)) {
    if (upper) return c % 2 === 1 ? c - 1 : c;
    return c % 2 === 0 ? c + 1 : c;
  }
  if ((c >= 0x139 && c <= 0x148) || (c >= 0x179 && c <= 0x17e) || c === 0x1af || c === 0x1b0 || (c >= 0x1cd && c <= 0x1dc) || (c >= 0x4c1 && c <= 0x4ce)) {
    if (upper) return c % 2 === 0 ? c - 1 : c;
    return c % 2 === 1 ? c + 1 : c;
  }
  if (upper) {
    if ((c >= 0xe0 && c <= 0xfe && c !== 0xf7) || (c >= 0x3b1 && c <= 0x3cb && c !== 0x3c2) || (c >= 0x430 && c <= 0x44f)) return c - 32;
    if (c >= 0x450 && c <= 0x45f) return c - 80;
    if (c >= 0x561 && c <= 0x586) return c - 48;
    if (c >= 0x3ad && c <= 0x3af) return c - 37;
    if (c === 0xff) return 0x178;
    if (c === 0x3ac) return 0x386;
    if (c === 0x3c2) return 0x3a3;
    if (c === 0x3cc) return 0x38c;
    if (c === 0x3cd || c === 0x3ce) return c - 63;
    if (c === 0x4cf) return 0x4c0;
    return c;
  }
  if ((c >= 0xc0 && c <= 0xde && c !== 0xd7) || (c >= 0x391 && c <= 0x3ab && c !== 0x3a2) || (c >= 0x410 && c <= 0x42f)) return c + 32;
  if (c >= 0x400 && c <= 0x40f) return c + 80;
  if (c >= 0x531 && c <= 0x556) return c + 48;
  if (c >= 0x388 && c <= 0x38a) return c + 37;
  if (c === 0x178) return 0xff;
  if (c === 0x386) return 0x3ac;
  if (c === 0x38c) return 0x3cc;
  if (c === 0x38e || c === 0x38f) return c + 63;
  if (c === 0x4c0) return 0x4cf;
  return c;
}

function __ntsc_string_map_case(value: string, upper: boolean): string {
  const length = __ntsc_string_byte_length_native(value), first = upper ? 97 : 65, last = first + 25, shift = upper ? -32 : 32;
  let i = 0, longer = false;
  while (i < length) {
    const code = __ntsc_string_byte_at_native(value, i);
    if ((code >= first && code <= last) || code >= 0xc3) break;
    i = i + 1;
  }
  if (i >= length) return value;
  // One copy, and only the letters that change are written in it: nobody else has it yet. Joining letter by letter copied the text once per
  // letter (128 KB took over a second).
  const out = __ntsc_string_slice_native(value, 0, length), bytes = __ntsc_string_data_address_native(out);
  while (i < length) {
    const code = __ntsc_string_byte_at_native(value, i);
    if (code >= first && code <= last) mem.writeU8(bytes, i, code + shift);
    else if (code >= 0xc3 && code <= 0xd6 && i + 1 < length) {
      const at = (code - 0xc0) * 64 + __ntsc_string_byte_at_native(value, i + 1) - 128, to = __ntsc_string_other_case(at, upper);
      // ß is written SS: as many bytes, and one more character.
      if (upper && at === 0xdf) { mem.writeU8(bytes, i, 83); mem.writeU8(bytes, i + 1, 83); longer = true; }
      else if (to !== at) { mem.writeU8(bytes, i, 0xc0 + Math.floor(to / 64)); mem.writeU8(bytes, i + 1, 128 + to % 64); }
      i = i + 1;
    } else if (code === 0xe1 && i + 2 < length) {
      const at = 0x1000 + (__ntsc_string_byte_at_native(value, i + 1) - 128) * 64 + __ntsc_string_byte_at_native(value, i + 2) - 128;
      const to = __ntsc_string_other_case(at, upper);
      if (to !== at) { mem.writeU8(bytes, i + 1, 128 + Math.floor((to - 0x1000) / 64)); mem.writeU8(bytes, i + 2, 128 + to % 64); }
      i = i + 2;
    }
    i = i + 1;
  }
  return longer ? __ntsc_string_seal_native(out) : out;
}

export function __ntsc_string_to_lower_case_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "toLowerCase");
  return __ntsc_string_map_case(value, false);
}

export function __ntsc_string_to_upper_case_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "toUpperCase");
  return __ntsc_string_map_case(value, true);
}

/** The bytes of the JavaScript WhiteSpace or LineTerminator at byte `at`, or 0. */
function __ntsc_string_space_at(value: string, at: number): number {
  const lead = __ntsc_string_byte_at_native(value, at);
  if (lead === 32 || (lead >= 9 && lead <= 13)) return 1;
  // U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F, U+3000 and U+FEFF.
  if (lead === 0xc2) return __ntsc_string_byte_at_native(value, at + 1) === 0xa0 ? 2 : 0;
  if (lead !== 0xe1 && lead !== 0xe2 && lead !== 0xe3 && lead !== 0xef) return 0;
  const middle = __ntsc_string_byte_at_native(value, at + 1), last = __ntsc_string_byte_at_native(value, at + 2);
  if (lead === 0xe1) return middle === 0x9a && last === 0x80 ? 3 : 0;
  if (lead === 0xe3) return middle === 0x80 && last === 0x80 ? 3 : 0;
  if (lead === 0xef) return middle === 0xbb && last === 0xbf ? 3 : 0;
  if (middle === 0x81) return last === 0x9f ? 3 : 0;
  return middle === 0x80 && ((last >= 0x80 && last <= 0x8a) || last === 0xa8 || last === 0xa9 || last === 0xaf) ? 3 : 0;
}

/** The bytes of the white space that ends at byte `end`, or 0. */
function __ntsc_string_space_before(value: string, end: number): number {
  if (__ntsc_string_byte_at_native(value, end - 1) < 0x80) return __ntsc_string_space_at(value, end - 1);
  if (__ntsc_string_space_at(value, end - 2) === 2) return 2;
  return __ntsc_string_space_at(value, end - 3) === 3 ? 3 : 0;
}

function __ntsc_string_trim_range(value: string, start: boolean, end: boolean): string {
  const length = __ntsc_string_byte_length_native(value);
  let from = 0;
  let to = length;
  if (start) {
    let size = __ntsc_string_space_at(value, 0);
    while (size > 0) {
      from = from + size;
      size = __ntsc_string_space_at(value, from);
    }
  }
  if (end && from < to) {
    let size = __ntsc_string_space_before(value, to);
    while (size > 0) {
      to = to - size;
      size = to > from ? __ntsc_string_space_before(value, to) : 0;
    }
  }
  if (from === 0 && to === length) return value;
  return __ntsc_string_slice_native(value, from, to);
}

export function __ntsc_string_trim_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "trim");
  return __ntsc_string_trim_range(value, true, true);
}

export function __ntsc_string_trim_start_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "trimStart");
  return __ntsc_string_trim_range(value, true, false);
}

export function __ntsc_string_trim_end_api(value: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "trimEnd");
  return __ntsc_string_trim_range(value, false, true);
}

export function __ntsc_string_split_api(value: string, separator?: string, limit?: number): string[] {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "split");
  const out: string[] = [];
  const max = limit === undefined ? 4294967295 : limit;
  if (max <= 0) return out;
  if (separator === undefined) {
    __ntsc_array_push_native(out, value);
    return out;
  }
  const length = __ntsc_string_byte_length_native(value);
  const separatorLength = __ntsc_string_byte_length_native(separator);
  if (separatorLength === 0) {
    let i = 0;
    const units = __ntsc_string_length_native(value);
    while (i < units && out.length < max) {
      __ntsc_array_push_native(out, __ntsc_string_char_at_api(value, i));
      i = i + 1;
    }
    return out;
  }
  let start = 0;
  if (__ntsc_string_splits_pair(separator)) {
    const units = __ntsc_string_length_native(separator);
    while (out.length < max) {
      const found = __ntsc_string_index_of_api(value, separator, start);
      __ntsc_array_push_native(out, __ntsc_string_slice_api(value, start, found < 0 ? undefined : found));
      if (found < 0) return out;
      start = found + units;
    }
    return out;
  }
  while (out.length < max) {
    const found = __ntsc_string_find(value, separator, start);
    if (found < 0) {
      __ntsc_array_push_native(out, __ntsc_string_slice_native(value, start, length));
      return out;
    }
    __ntsc_array_push_native(out, __ntsc_string_slice_native(value, start, found));
    start = found + separatorLength;
  }
  return out;
}

/**
 * String.prototype.repeat by doubling (KNOWN_ISSUES §137): O(log count)
 * concatenations and about 4x the result in bytes, instead of one concatenation
 * per copy (quadratic: "a".repeat(1e7) took gigabytes). The count is truncated
 * as ToIntegerOrInfinity.
 */
export function __ntsc_string_repeat_api(value: string, count: number): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "repeat");
  if (count < 0 || count === Infinity) throw new RangeError("Invalid count value: " + count);
  let remaining = count !== count ? 0 : Math.floor(count);
  let result = "";
  let piece = value;
  while (remaining > 0) {
    if (remaining % 2 === 1) result = result + piece;
    remaining = Math.floor(remaining / 2);
    if (remaining > 0) piece = piece + piece;
  }
  return result;
}

function __ntsc_string_padding(value: string, target: number, fill: string): string {
  const length = __ntsc_string_length_native(value);
  const fillLength = __ntsc_string_length_native(fill);
  if (target <= length || fillLength === 0) return "";
  const needed = target - length;
  const pad = __ntsc_string_repeat_api(fill, Math.floor((needed + fillLength - 1) / fillLength));
  return __ntsc_string_slice_api(pad, 0, needed);
}

export function __ntsc_string_pad_start_api(value: string, target: number, fill?: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "padStart");
  return __ntsc_string_padding(value, target, fill === undefined ? " " : fill) + value;
}

export function __ntsc_string_pad_end_api(value: string, target: number, fill?: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "padEnd");
  return value + __ntsc_string_padding(value, target, fill === undefined ? " " : fill);
}

/** String patterns (ts-native has no RegExp): the first occurrence. */
export function __ntsc_string_replace_api(value: string, search: string, replacement: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "replace");
  if (__ntsc_string_splits_pair(search)) {
    const at = __ntsc_string_index_of_api(value, search, 0);
    if (at < 0) return value;
    return __ntsc_string_slice_api(value, 0, at) + replacement + __ntsc_string_slice_api(value, at + __ntsc_string_length_native(search));
  }
  const found = __ntsc_string_byte_index_of_api(value, search, 0);
  if (found < 0) return value;
  const length = __ntsc_string_byte_length_native(value);
  return __ntsc_string_slice_native(value, 0, found) + replacement +
    __ntsc_string_slice_native(value, found + __ntsc_string_byte_length_native(search), length);
}

export function __ntsc_string_replace_all_api(value: string, search: string, replacement: string): string {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "replaceAll");
  const length = __ntsc_string_byte_length_native(value);
  const searchLength = __ntsc_string_byte_length_native(search);
  if (searchLength === 0) {
    const units = __ntsc_string_length_native(value);
    let spaced = replacement;
    let i = 0;
    while (i < units) {
      spaced = spaced + __ntsc_string_char_at_api(value, i) + replacement;
      i = i + 1;
    }
    return spaced;
  }
  let out = "";
  let start = 0;
  if (__ntsc_string_splits_pair(search)) {
    const units = __ntsc_string_length_native(search);
    while (true) {
      const at = __ntsc_string_index_of_api(value, search, start);
      if (at < 0) return out + __ntsc_string_slice_api(value, start);
      out = out + __ntsc_string_slice_api(value, start, at) + replacement;
      start = at + units;
    }
  }
  while (true) {
    const found = __ntsc_string_find(value, search, start);
    if (found < 0) return out + __ntsc_string_slice_native(value, start, length);
    out = out + __ntsc_string_slice_native(value, start, found) + replacement;
    start = found + searchLength;
  }
}

export function __ntsc_string_at_api(value: string, index: number): string | undefined {
  if ((value as unknown) === undefined || (value as unknown) === null) __ntsc_string_nullish_receiver(value, "at");
  const length = __ntsc_string_length_native(value);
  const position = index < 0 ? length + index : index;
  if (position < 0 || position >= length) return undefined;
  return __ntsc_string_char_at_api(value, position);
}

/* -------------------------------------------------------------------------- */
/* Public surface of native:string                                             */
/*                                                                             */
/* Method syntax (`text.charAt(i)`) is rewritten by the resolve pass, which     */
/* only reaches source the user program owns. A feature runtime — native:date's */
/* parser and formatter, for one — has no rewritten form to fall back on, and   */
/* an external feature is not allowed to reach for the intrinsics directly, so  */
/* it calls these instead.                                                      */
/* -------------------------------------------------------------------------- */

export function stringLength(value: string): number {
  return __ntsc_string_length_native(value);
}

export function stringCharCodeAt(value: string, index: number): number {
  return __ntsc_string_char_code_at_api(value, index);
}

export function stringSlice(value: string, start: number, end: number): string {
  return __ntsc_string_slice_api(value, start, end);
}

export function stringFromCharCode(code: number): string {
  return __ntsc_string_from_point(code);
}

/** A string of one byte, for the runtimes that build bytes one by one: UTF-8 decoders and binary protocols. */
export function stringFromByte(byte: number): string {
  return __ntsc_string_from_code_unit_native(byte);
}

/* -------------------------------------------------------------------------- */
/* UTF-8 well-formedness, the one copy the runtimes share (Buffer#toString,     */
/* decodeURIComponent, querystring.unescape).                                   */
/* -------------------------------------------------------------------------- */

/** The length of the well-formed UTF-8 sequence at byte `index` of `text`, or 0. */
export function __ntsc_string_utf8_sequence(text: string, index: number): number {
  const end = __ntsc_string_byte_length_native(text);
  if (index >= end) return 0;
  const byte = __ntsc_string_byte_at_native(text, index);
  if (byte < 0x80) return 1;
  let size = 0;
  let lower = 0x80;
  let upper = 0xbf;
  if (byte >= 0xc2 && byte <= 0xdf) size = 2;
  else if (byte >= 0xe0 && byte <= 0xef) {
    size = 3;
    if (byte === 0xe0) lower = 0xa0;
    if (byte === 0xed) upper = 0x9f;
  } else if (byte >= 0xf0 && byte <= 0xf4) {
    size = 4;
    if (byte === 0xf0) lower = 0x90;
    if (byte === 0xf4) upper = 0x8f;
  } else {
    return 0;
  }
  if (index + size > end) return 0;
  let at = 1;
  while (at < size) {
    const next = __ntsc_string_byte_at_native(text, index + at);
    const low = at === 1 ? lower : 0x80;
    const high = at === 1 ? upper : 0xbf;
    if (next < low || next > high) return 0;
    at += 1;
  }
  return size;
}

/**
 * `text` itself when its bytes are well-formed UTF-8; otherwise a copy where
 * each maximal invalid subpart is one U+FFFD (the WHATWG decoder, as Node's
 * Buffer#toString).
 */
export function __ntsc_string_well_formed_utf8(value: string): string {
  const text = __ntsc_string_out_native(value);
  const end = __ntsc_string_byte_length_native(text);
  let index = 0;
  while (index < end) {
    const size = __ntsc_string_utf8_sequence(text, index);
    if (size === 0) break;
    index += size;
  }
  if (index >= end) return text;
  const replacement = __ntsc_string_from_code_unit_native(0xef) + __ntsc_string_from_code_unit_native(0xbf) +
    __ntsc_string_from_code_unit_native(0xbd);
  let out = __ntsc_string_slice_native(text, 0, index);
  while (index < end) {
    if (__ntsc_string_utf8_sequence(text, index) > 0) {
      const start = index;
      while (index < end) {
        const size = __ntsc_string_utf8_sequence(text, index);
        if (size === 0) break;
        index += size;
      }
      out = out + __ntsc_string_slice_native(text, start, index);
      continue;
    }
    // Maximal subpart: a lead byte and the continuation bytes that could still follow it.
    const byte = __ntsc_string_byte_at_native(text, index);
    const expected = byte >= 0xf0 && byte <= 0xf4 ? 4 : byte >= 0xe0 && byte <= 0xef ? 3 : byte >= 0xc2 && byte <= 0xdf ? 2 : 1;
    let skip = 1;
    while (skip < expected && index + skip < end) {
      const next = __ntsc_string_byte_at_native(text, index + skip);
      const low = skip === 1 && byte === 0xe0 ? 0xa0 : skip === 1 && byte === 0xf0 ? 0x90 : 0x80;
      const high = skip === 1 && byte === 0xed ? 0x9f : skip === 1 && byte === 0xf4 ? 0x8f : 0xbf;
      if (next < low || next > high) break;
      skip += 1;
    }
    out = out + replacement;
    index += skip;
  }
  return out;
}

import {
  __ntsc_array_push_native,
  __ntsc_string_byte_at_native,
  __ntsc_string_byte_length_native,
  __ntsc_string_data_address_native,
  __ntsc_string_from_code_unit_native,
  __ntsc_string_length_native,
  __ntsc_string_out_native,
  __ntsc_string_seal_native,
  __ntsc_string_slice_native,
} from "native:ts";
