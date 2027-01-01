/** JSON.stringify over plain values: what JSON.parse returns and what the program builds. */
import {
  __ntsc_array_push_native,
  __ntsc_json_object_keys_api,
  __ntsc_json_plain_get_index_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_json_value_kind_api,
  __ntsc_number_to_string_native,
  __ntsc_string_byte_at_native,
  __ntsc_string_data_address_native,
  __ntsc_string_from_bytes_native,
  __ntsc_string_byte_length_native,
  __ntsc_string_length_native,
  __ntsc_string_seal_native,
  __ntsc_string_slice_native,
} from "native:ts";
import type { f64 } from "native:ffi";
import { mem } from "native:mem";

const __NTSC_JSON_VALUE_KIND_UNDEFINED = 0;
const __NTSC_JSON_VALUE_KIND_NULL = 1;
const __NTSC_JSON_VALUE_KIND_BOOLEAN = 2;
const __NTSC_JSON_VALUE_KIND_INT = 3;
const __NTSC_JSON_VALUE_KIND_STRING = 4;
const __NTSC_JSON_VALUE_KIND_NUMBER = 5;
const __NTSC_JSON_VALUE_KIND_OBJECT = 6;
const __NTSC_JSON_VALUE_KIND_ARRAY = 7;
const __NTSC_JSON_VALUE_KIND_FUNCTION = 8;
const __NTSC_JSON_VALUE_KIND_ERROR = 9;

const __NTSC_JSON_CONTEXT_TOP = 0;
const __NTSC_JSON_CONTEXT_ARRAY = 1;
const __NTSC_JSON_CONTEXT_OBJECT = 2;

/** The objects that are being written, the innermost first: finding one again is a circle. */
type __NtscJsonOpen = { value: unknown; outer: __NtscJsonOpen | null };

function __ntsc_json_enter(value: unknown, outer: __NtscJsonOpen | null): __NtscJsonOpen {
  let one = outer;
  while (one !== null) {
    if (one.value === value) throw new TypeError("Converting circular structure to JSON");
    one = one.outer;
  }
  return { value, outer };
}

function __ntsc_json_digits(value: number, width: number): string {
  let out = __ntsc_number_to_string_native(value);
  while (__ntsc_string_byte_length_native(out) < width) out = "0" + out;
  return out;
}

/** `toISOString` of `ms`. The calendar is Howard Hinnant's; `native:date` has the rest of a date, which a program that writes JSON does not carry. */
function __ntsc_json_date(ms: number): string {
  const inDay = ((ms % 86400000) + 86400000) % 86400000;
  const shifted = (ms - inDay) / 86400000 + 719468;
  const dayOfEra = ((shifted % 146097) + 146097) % 146097;
  const yearOfEra = __ntsc_json_whole((dayOfEra - __ntsc_json_whole(dayOfEra / 1460) + __ntsc_json_whole(dayOfEra / 36524) - __ntsc_json_whole(dayOfEra / 146096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + __ntsc_json_whole(yearOfEra / 4) - __ntsc_json_whole(yearOfEra / 100));
  const march = __ntsc_json_whole((5 * dayOfYear + 2) / 153);
  const month = march < 10 ? march + 3 : march - 9;
  const year = (shifted - dayOfEra) / 146097 * 400 + yearOfEra + (month <= 2 ? 1 : 0);
  const yearText = year < 0 ? "-" + __ntsc_json_digits(-year, 6) : year > 9999 ? "+" + __ntsc_json_digits(year, 6) : __ntsc_json_digits(year, 4);
  const seconds = __ntsc_json_whole(inDay / 1000);
  return yearText + "-" + __ntsc_json_digits(month, 2) + "-" + __ntsc_json_digits(dayOfYear - __ntsc_json_whole((153 * march + 2) / 5) + 1, 2)
    + "T" + __ntsc_json_digits(__ntsc_json_whole(seconds / 3600), 2) + ":" + __ntsc_json_digits(__ntsc_json_whole(seconds / 60) % 60, 2)
    + ":" + __ntsc_json_digits(seconds % 60, 2) + "." + __ntsc_json_digits(inDay % 1000, 3) + "Z";
}

/** Of a positive number. */
function __ntsc_json_whole(value: number): number {
  return value - (value % 1);
}

/** What stands for `value` before the replacer sees it: the text of a date, or the answer of its own `toJSON`. */
function __ntsc_json_own_form(key: string, value: unknown): unknown {
  if (__ntsc_json_plain_get_property_api(value, "__ntsc_date_kind") === 1) {
    if (__ntsc_json_plain_get_property_api(value, "__ntsc_date_valid") !== true) return null;
    return __ntsc_json_date(__ntsc_json_plain_get_property_api(value, "__ntsc_date_ms") as number);
  }
  if (__ntsc_json_value_kind_api((value as { toJSON: unknown }).toJSON) !== __NTSC_JSON_VALUE_KIND_FUNCTION) return value;
  return (value as { toJSON: (key: string) => unknown }).toJSON(key);
}

function __ntsc_json_string_array_contains(values: string[], key: string): boolean {
  let i = 0;
  while (i < values.length) {
    if (values[i] === key) return true;
    i = i + 1;
  }
  return false;
}

/**
 * Keys the compiler keeps in a class instance for itself: `__class` (what
 * `instanceof` follows) and `__super`. They are not the object's properties.
 */
function __ntsc_json_is_internal_key(key: string): boolean {
  return key === "__class" || key === "__super";
}

function __ntsc_json_collect_object_keys(value: unknown): string[] {
  const keys = __ntsc_json_object_keys_api(value);
  const out: string[] = [];
  let i = 0;
  while (i < keys.length) {
    const key = keys[i] as string;
    if (!__ntsc_json_is_internal_key(key)) __ntsc_array_push_native(out, key);
    i = i + 1;
  }
  return out;
}

/** A `Map` and a `Set` are empty objects for JSON: what they have here is of the runtime. */
function __ntsc_json_is_collection(keys: string[]): boolean {
  return keys.length > 0 && (keys[0] === "__ntsc_map_kind" || keys[0] === "__ntsc_set_kind");
}

/** Bytes, which JavaScript writes as an object of indexes, are refused: here they would show an address. */
function __ntsc_json_is_runtime_key(key: string): boolean {
  return __ntsc_string_byte_at_native(key, 0) === 95 && __ntsc_string_byte_length_native(key) > 7 && __ntsc_string_slice_native(key, 0, 7) === "__ntsc_";
}

function __ntsc_json_replacer_item_to_key(value: unknown): string | null {
  const kind = __ntsc_json_value_kind_api(value);
  if (kind === __NTSC_JSON_VALUE_KIND_STRING) return value as string;
  if (kind === __NTSC_JSON_VALUE_KIND_INT || kind === __NTSC_JSON_VALUE_KIND_NUMBER) {
    return __ntsc_number_to_string_native(value as number);
  }
  return null;
}

function __ntsc_json_collect_property_list(replacer: unknown): string[] | null {
  if (__ntsc_json_value_kind_api(replacer) !== __NTSC_JSON_VALUE_KIND_ARRAY) return null;
  const out: string[] = [];
  const length = (replacer as unknown[]).length;
  let i = 0;
  while (i < length) {
    const key = __ntsc_json_replacer_item_to_key(__ntsc_json_plain_get_index_api(replacer, i));
    if (key !== null && !__ntsc_json_string_array_contains(out, key)) {
      __ntsc_array_push_native(out, key);
    }
    i = i + 1;
  }
  return out;
}

function __ntsc_json_clamp_space(space: unknown): string {
  const kind = __ntsc_json_value_kind_api(space);
  if (kind === __NTSC_JSON_VALUE_KIND_UNDEFINED || kind === __NTSC_JSON_VALUE_KIND_NULL) {
    return "";
  }
  if (kind === __NTSC_JSON_VALUE_KIND_INT || kind === __NTSC_JSON_VALUE_KIND_NUMBER) {
    let count = space as number;
    if (count < 0) count = 0;
    if (count > 10) count = 10;
    let out = "";
    let i = 0;
    while (i < count) {
      out = out + " ";
      i = i + 1;
    }
    return out;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_STRING) {
    const text = space as string;
    if (__ntsc_string_length_native(text) <= 10) return text;
    // Ten characters, which are more bytes when the text is not ASCII.
    let end = 10;
    while (__ntsc_string_length_native(__ntsc_string_slice_native(text, 0, end)) < 10 || (__ntsc_string_byte_at_native(text, end) & 192) === 128) end = end + 1;
    return __ntsc_string_slice_native(text, 0, end);
  }
  return "";
}

// Native strings store bytes. Preserve complete UTF-8 scalars; treating their
// individual bytes as Latin-1 code units creates mojibake in external JSON readers.
// Invalid standalone bytes retain the historical \u00XX fallback.
function __ntsc_json_utf8_sequence_length(value: string, index: number, length: number): number {
  const first = __ntsc_string_byte_at_native(value, index);
  if (first < 194 || first > 244 || index + 1 >= length) return 0;
  const second = __ntsc_string_byte_at_native(value, index + 1);
  if (second < 128 || second > 191) return 0;
  if (first <= 223) return 2;
  if (index + 2 >= length) return 0;
  const third = __ntsc_string_byte_at_native(value, index + 2);
  if (third < 128 || third > 191) return 0;
  if (first === 224 && second < 160) return 0;
  if (first === 237 && second > 159) return 0;
  if (first <= 239) return 3;
  if (first === 240 && second < 144) return 0;
  if (first === 244 && second > 143) return 0;
  if (index + 3 >= length) return 0;
  const fourth = __ntsc_string_byte_at_native(value, index + 3);
  if (fourth < 128 || fourth > 191) return 0;
  return 4;
}

/** The JSON that is being written: one text with room to grow. Joining piece by piece copied all of it again at each piece. */
type __NtscJsonOut = { room: string; bytes: number; size: number; at: number };

function __ntsc_json_out(size: number): __NtscJsonOut {
  const room: string = __ntsc_string_from_bytes_native(0, size);
  return { room, bytes: __ntsc_string_data_address_native(room), size, at: 0 };
}

/** Makes room for `more` bytes. The text doubles, so what is copied to grow is never more than what was written. */
function __ntsc_json_reserve(out: __NtscJsonOut, more: number): void {
  const needed = out.at + more;
  if (needed <= out.size) return;
  const size = needed > out.size * 2 ? needed : out.size * 2;
  const room: string = __ntsc_string_from_bytes_native(0, size), bytes = __ntsc_string_data_address_native(room);
  mem.copy(bytes, out.bytes, out.at);
  out.room = room;
  out.bytes = bytes;
  out.size = size;
}

function __ntsc_json_put_byte(out: __NtscJsonOut, byte: number): void {
  __ntsc_json_reserve(out, 1);
  mem.writeU8(out.bytes, out.at, byte);
  out.at = out.at + 1;
}

function __ntsc_json_put(out: __NtscJsonOut, text: string): void {
  const length = __ntsc_string_byte_length_native(text);
  if (length === 0) return;
  __ntsc_json_reserve(out, length);
  mem.copy(out.bytes + out.at, __ntsc_string_data_address_native(text), length);
  out.at = out.at + length;
}

function __ntsc_json_written(out: __NtscJsonOut): string {
  return __ntsc_string_seal_native(__ntsc_string_slice_native(out.room, 0, out.at));
}

function __ntsc_json_hex_digit(value: f64): number {
  return value < 10 ? 48 + value : 87 + value;
}

/** The letter of an escape of two characters; 0 for a byte that has none. */
function __ntsc_json_escape_letter(code: f64): number {
  if (code === 34 || code === 92) return code;
  if (code === 8) return 98;
  if (code === 12) return 102;
  if (code === 10) return 110;
  if (code === 13) return 114;
  if (code === 9) return 116;
  return 0;
}

function __ntsc_json_put_unicode_escape(out: __NtscJsonOut, unit: number): void {
  __ntsc_json_reserve(out, 6);
  const bytes = out.bytes, at = out.at;
  mem.writeU8(bytes, at, 92);
  mem.writeU8(bytes, at + 1, 117);
  mem.writeU8(bytes, at + 2, __ntsc_json_hex_digit((unit >> 12) & 15));
  mem.writeU8(bytes, at + 3, __ntsc_json_hex_digit((unit >> 8) & 15));
  mem.writeU8(bytes, at + 4, __ntsc_json_hex_digit((unit >> 4) & 15));
  mem.writeU8(bytes, at + 5, __ntsc_json_hex_digit(unit & 15));
  out.at = at + 6;
}

/** What is between two escapes goes as it is, in one copy. */
function __ntsc_json_put_run(out: __NtscJsonOut, value: string, from: number, to: number): void {
  if (to <= from) return;
  __ntsc_json_reserve(out, to - from);
  mem.copy(out.bytes + out.at, __ntsc_string_data_address_native(value) + from, to - from);
  out.at = out.at + to - from;
}

function __ntsc_json_put_quoted(out: __NtscJsonOut, value: string): void {
  const length = __ntsc_string_byte_length_native(value);
  __ntsc_json_reserve(out, length + 2);
  __ntsc_json_put_byte(out, 34);
  let from = 0;
  let i = 0;
  while (i < length) {
    const code = __ntsc_string_byte_at_native(value, i);
    if (code >= 35 && code !== 92 && code < 128 || code === 32 || code === 33) {
      i = i + 1;
      continue;
    }
    if (code >= 128) {
      const width = __ntsc_json_utf8_sequence_length(value, i, length);
      if (width > 0) {
        i = i + width;
        continue;
      }
      const second = code === 237 && i + 2 < length ? __ntsc_string_byte_at_native(value, i + 1) : 0;
      if (second >= 160 && second <= 191) {
        // Half of a surrogate pair: \ud83d.
        __ntsc_json_put_run(out, value, from, i);
        __ntsc_json_put_unicode_escape(out, 0xd000 | ((second & 63) << 6) | (__ntsc_string_byte_at_native(value, i + 2) & 63));
        i = i + 3;
        from = i;
        continue;
      }
    }
    __ntsc_json_put_run(out, value, from, i);
    const letter = __ntsc_json_escape_letter(code);
    if (letter === 0) __ntsc_json_put_unicode_escape(out, code);
    else {
      __ntsc_json_put_byte(out, 92);
      __ntsc_json_put_byte(out, letter);
    }
    i = i + 1;
    from = i;
  }
  __ntsc_json_put_run(out, value, from, length);
  __ntsc_json_put_byte(out, 34);
}

export function __ntsc_json_quote_string_api(value: string): string {
  const out = __ntsc_json_out(__ntsc_string_byte_length_native(value) + 2);
  __ntsc_json_put_quoted(out, value);
  return __ntsc_json_written(out);
}

function __ntsc_json_stringify_indent(gap: string, indent: string): string {
  if (gap === "") return "";
  return indent + gap;
}

function __ntsc_json_stringify_apply_replacer(
  key: string,
  value: unknown,
  replacerFn: ((key: string, value: unknown) => unknown) | null,
): unknown {
  if (replacerFn === null) return value;
  return replacerFn(key, value);
}

/** Writes `value`; false when there is nothing to write, which only a property may be: its object takes the name back. */
function __ntsc_json_stringify_value(
  out: __NtscJsonOut,
  key: string,
  value: unknown,
  replacerFn: ((key: string, value: unknown) => unknown) | null,
  propertyList: string[] | null,
  gap: string,
  indent: string,
  context: number,
  outer: __NtscJsonOpen | null,
): boolean {
  const own = __ntsc_json_value_kind_api(value) === __NTSC_JSON_VALUE_KIND_OBJECT ? __ntsc_json_own_form(key, value) : value;
  const current = __ntsc_json_stringify_apply_replacer(key, own, replacerFn);
  const kind = __ntsc_json_value_kind_api(current);

  if (kind === __NTSC_JSON_VALUE_KIND_STRING) {
    __ntsc_json_put_quoted(out, current as string);
    return true;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_INT || kind === __NTSC_JSON_VALUE_KIND_NUMBER) {
    __ntsc_json_put(out, __ntsc_number_to_string_native(current as number));
    return true;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_NULL) {
    __ntsc_json_put(out, "null");
    return true;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_BOOLEAN) {
    __ntsc_json_put(out, current === true ? "true" : "false");
    return true;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_ERROR) {
    __ntsc_json_put(out, "{}");
    return true;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_ARRAY) {
    const nextIndent = __ntsc_json_stringify_indent(gap, indent);
    const length = (current as unknown[]).length;
    if (length === 0) {
      __ntsc_json_put(out, "[]");
      return true;
    }
    const open = __ntsc_json_enter(current, outer);
    __ntsc_json_put_byte(out, 91);
    let i = 0;
    while (i < length) {
      if (i > 0) __ntsc_json_put_byte(out, 44);
      __ntsc_json_put_line(out, gap, nextIndent);
      __ntsc_json_stringify_value(
        out,
        __ntsc_number_to_string_native(i),
        __ntsc_json_plain_get_index_api(current, i),
        replacerFn,
        propertyList,
        gap,
        nextIndent,
        __NTSC_JSON_CONTEXT_ARRAY,
        open,
      );
      i = i + 1;
    }
    __ntsc_json_put_line(out, gap, indent);
    __ntsc_json_put_byte(out, 93);
    return true;
  }
  if (kind === __NTSC_JSON_VALUE_KIND_OBJECT) {
    const nextIndent = __ntsc_json_stringify_indent(gap, indent);
    const keys = propertyList ?? __ntsc_json_collect_object_keys(current);
    if (__ntsc_json_is_collection(keys)) {
      __ntsc_json_put(out, "{}");
      return true;
    }
    const open = __ntsc_json_enter(current, outer);
    __ntsc_json_put_byte(out, 123);
    let wrote = false;
    let i = 0;
    while (i < keys.length) {
      const prop = keys[i] as string;
      const before = out.at;
      if (wrote) __ntsc_json_put_byte(out, 44);
      __ntsc_json_put_line(out, gap, nextIndent);
      __ntsc_json_put_quoted(out, prop);
      __ntsc_json_put(out, gap === "" ? ":" : ": ");
      const there = __ntsc_json_stringify_value(
        out,
        prop,
        __ntsc_json_plain_get_property_api(current, prop),
        replacerFn,
        propertyList,
        gap,
        nextIndent,
        __NTSC_JSON_CONTEXT_OBJECT,
        open,
      );
      if (there) {
        if (__ntsc_json_is_runtime_key(prop)) __ntsc_json_stringify_fail_api();
        wrote = true;
      } else {
        out.at = before;
      }
      i = i + 1;
    }
    if (wrote) __ntsc_json_put_line(out, gap, indent);
    __ntsc_json_put_byte(out, 125);
    return true;
  }

  // NaN and the infinities, which are not numbers of the heap nor integers.
  if (typeof current === "number") {
    __ntsc_json_put(out, "null");
    return true;
  }

  // Undefined, a function and what JSON has no form for.
  if (context === __NTSC_JSON_CONTEXT_OBJECT) return false;
  if (context === __NTSC_JSON_CONTEXT_TOP) __ntsc_json_stringify_fail_api();
  __ntsc_json_put(out, "null");
  return true;
}

function __ntsc_json_put_line(out: __NtscJsonOut, gap: string, indent: string): void {
  if (gap === "") return;
  __ntsc_json_put_byte(out, 10);
  __ntsc_json_put(out, indent);
}

/** Where a small object fits without growing. */
const __NTSC_JSON_FIRST_ROOM = 128;

export function __ntsc_json_stringify_extended_api(
  value: unknown,
  replacer?: unknown,
  space?: unknown,
): unknown {
  let replacerFn: ((key: string, value: unknown) => unknown) | null = null;
  let propertyList: string[] | null = null;
  if (__ntsc_json_value_kind_api(replacer) === __NTSC_JSON_VALUE_KIND_FUNCTION) {
    replacerFn = replacer as (key: string, value: unknown) => unknown;
  } else {
    propertyList = __ntsc_json_collect_property_list(replacer);
  }
  const out = __ntsc_json_out(__NTSC_JSON_FIRST_ROOM);
  __ntsc_json_stringify_value(
    out,
    "",
    value,
    replacerFn,
    propertyList,
    __ntsc_json_clamp_space(space),
    "",
    __NTSC_JSON_CONTEXT_TOP,
    null,
  );
  return __ntsc_json_written(out);
}

export function __ntsc_json_stringify_api(value: unknown): unknown {
  const out = __ntsc_json_out(__NTSC_JSON_FIRST_ROOM);
  __ntsc_json_stringify_value(
    out,
    "",
    value,
    null,
    null,
    "",
    "",
    __NTSC_JSON_CONTEXT_TOP,
    null,
  );
  return __ntsc_json_written(out);
}

export function __ntsc_json_stringify_fail_api(): string {
  throw new Error("native:json stringify unsupported value");
}
