/** JSON.stringify over plain values: what JSON.parse returns and what the program builds. */
import {
  __ntsc_array_push_native,
  __ntsc_json_object_keys_api,
  __ntsc_json_plain_get_index_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_json_value_kind_api,
  __ntsc_number_to_string_native,
  __ntsc_string_byte_at_native,
  __ntsc_string_from_code_unit_native,
  __ntsc_string_byte_length_native,
  __ntsc_string_length_native,
  __ntsc_string_slice_native,
} from "native:ts";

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

const __ntsc_json_omit = { __ntsc_json_omit: true };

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

function __ntsc_json_hex_char(value: number): string {
  return __ntsc_string_from_code_unit_native(value < 10 ? 48 + value : 87 + value);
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

/** What replaces the byte `code` in a JSON text; "" when it goes as it is. */
function __ntsc_json_escape_of(code: number): string {
  if (code === 34) return "\\\"";
  if (code === 92) return "\\\\";
  if (code >= 32 && code < 128) return "";
  if (code === 8) return "\\b";
  if (code === 12) return "\\f";
  if (code === 10) return "\\n";
  if (code === 13) return "\\r";
  if (code === 9) return "\\t";
  return "\\u00" + __ntsc_json_hex_char((code >> 4) & 15) + __ntsc_json_hex_char(code & 15);
}

/** The text between two escapes is one slice: a string without any costs one copy. */
export function __ntsc_json_quote_string_api(value: string): string {
  const length = __ntsc_string_byte_length_native(value);
  let out = "\"";
  let from = 0;
  let i = 0;
  while (i < length) {
    const code = __ntsc_string_byte_at_native(value, i);
    if (code >= 128) {
      const width = __ntsc_json_utf8_sequence_length(value, i, length);
      if (width > 0) {
        i = i + width;
        continue;
      }
      const second = code === 237 && i + 2 < length ? __ntsc_string_byte_at_native(value, i + 1) : 0;
      if (second >= 160 && second <= 191) {
        // Half of a surrogate pair: \ud83d.
        const half = 0xd000 | ((second & 63) << 6) | (__ntsc_string_byte_at_native(value, i + 2) & 63);
        if (i > from) out = out + __ntsc_string_slice_native(value, from, i);
        out = out + "\\u" + __ntsc_json_hex_char((half >> 12) & 15) + __ntsc_json_hex_char((half >> 8) & 15) + __ntsc_json_hex_char((half >> 4) & 15) + __ntsc_json_hex_char(half & 15);
        i = i + 3;
        from = i;
        continue;
      }
    }
    if (code >= 35 && code !== 92 && code < 128) {
      i = i + 1;
      continue;
    }
    const escaped = __ntsc_json_escape_of(code);
    if (escaped !== "") {
      if (i > from) out = out + __ntsc_string_slice_native(value, from, i);
      out = out + escaped;
      from = i + 1;
    }
    i = i + 1;
  }
  if (from === 0) return "\"" + value + "\"";
  return out + __ntsc_string_slice_native(value, from, length) + "\"";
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

function __ntsc_json_stringify_value(
  key: string,
  value: unknown,
  replacerFn: ((key: string, value: unknown) => unknown) | null,
  propertyList: string[] | null,
  gap: string,
  indent: string,
  context: number,
  outer: __NtscJsonOpen | null,
): string | typeof __ntsc_json_omit {
  const own = __ntsc_json_value_kind_api(value) === __NTSC_JSON_VALUE_KIND_OBJECT ? __ntsc_json_own_form(key, value) : value;
  const current = __ntsc_json_stringify_apply_replacer(key, own, replacerFn);
  const kind = __ntsc_json_value_kind_api(current);

  if (kind === __NTSC_JSON_VALUE_KIND_UNDEFINED) {
    if (context === __NTSC_JSON_CONTEXT_OBJECT) return __ntsc_json_omit;
    if (context === __NTSC_JSON_CONTEXT_ARRAY) return "null";
    return __ntsc_json_stringify_fail_api();
  }
  if (kind === __NTSC_JSON_VALUE_KIND_NULL) return "null";
  if (kind === __NTSC_JSON_VALUE_KIND_BOOLEAN) return current === true ? "true" : "false";
  if (kind === __NTSC_JSON_VALUE_KIND_INT || kind === __NTSC_JSON_VALUE_KIND_NUMBER) {
    return __ntsc_number_to_string_native(current as number);
  }
  if (kind === __NTSC_JSON_VALUE_KIND_STRING) {
    return __ntsc_json_quote_string_api(current as string);
  }
  if (kind === __NTSC_JSON_VALUE_KIND_ERROR) return "{}";
  if (kind === __NTSC_JSON_VALUE_KIND_FUNCTION) {
    if (context === __NTSC_JSON_CONTEXT_OBJECT) return __ntsc_json_omit;
    if (context === __NTSC_JSON_CONTEXT_ARRAY) return "null";
    return __ntsc_json_stringify_fail_api();
  }
  if (kind === __NTSC_JSON_VALUE_KIND_ARRAY) {
    const nextIndent = __ntsc_json_stringify_indent(gap, indent);
    const length = (current as unknown[]).length;
    if (length === 0) return "[]";
    const open = __ntsc_json_enter(current, outer);
    let out = gap === "" ? "[" : "[\n";
    let i = 0;
    while (i < length) {
      const rendered = __ntsc_json_stringify_value(
        __ntsc_number_to_string_native(i),
        __ntsc_json_plain_get_index_api(current, i),
        replacerFn,
        propertyList,
        gap,
        nextIndent,
        __NTSC_JSON_CONTEXT_ARRAY,
        open,
      );
      if (i > 0) {
        out = out + (gap === "" ? "," : ",\n");
      }
      if (gap !== "") out = out + nextIndent;
      out = out + (rendered === __ntsc_json_omit ? "null" : rendered);
      i = i + 1;
    }
    if (gap === "") return out + "]";
    out = out + "\n";
    out = out + indent;
    return out + "]";
  }
  if (kind === __NTSC_JSON_VALUE_KIND_OBJECT) {
    const nextIndent = __ntsc_json_stringify_indent(gap, indent);
    const keys = propertyList ?? __ntsc_json_collect_object_keys(current);
    if (__ntsc_json_is_collection(keys)) return "{}";
    const open = __ntsc_json_enter(current, outer);
    let out = gap === "" ? "{" : "{\n";
    let wrote = false;
    let i = 0;
    while (i < keys.length) {
      const prop = keys[i] as string;
      const propValue = __ntsc_json_plain_get_property_api(current, prop);
      const rendered = __ntsc_json_stringify_value(
        prop,
        propValue,
        replacerFn,
        propertyList,
        gap,
        nextIndent,
        __NTSC_JSON_CONTEXT_OBJECT,
        open,
      );
      if (rendered !== __ntsc_json_omit) {
        if (__ntsc_json_is_runtime_key(prop)) return __ntsc_json_stringify_fail_api();
        const renderedText = rendered as string;
        if (wrote) {
          out = out + (gap === "" ? "," : ",\n");
        }
        if (gap !== "") out = out + nextIndent;
        const quotedProp = __ntsc_json_quote_string_api(prop);
        out = out + quotedProp;
        out = out + (gap === "" ? ":" : ": ");
        out = out + renderedText;
        wrote = true;
      }
      i = i + 1;
    }
    if (!wrote) return "{}";
    if (gap === "") return out + "}";
    out = out + "\n";
    out = out + indent;
    return out + "}";
  }

  if (context === __NTSC_JSON_CONTEXT_OBJECT) return __ntsc_json_omit;
  if (context === __NTSC_JSON_CONTEXT_ARRAY) return "null";
  return __ntsc_json_stringify_fail_api();
}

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
  const rendered = __ntsc_json_stringify_value(
    "",
    value,
    replacerFn,
    propertyList,
    __ntsc_json_clamp_space(space),
    "",
    __NTSC_JSON_CONTEXT_TOP,
    null,
  );
  return rendered === __ntsc_json_omit
    ? __ntsc_json_stringify_fail_api()
    : rendered as string;
}

export function __ntsc_json_stringify_api(value: unknown): unknown {
  const rendered = __ntsc_json_stringify_value(
    "",
    value,
    null,
    null,
    "",
    "",
    __NTSC_JSON_CONTEXT_TOP,
    null,
  );
  return rendered === __ntsc_json_omit
    ? __ntsc_json_stringify_fail_api()
    : rendered as string;
}

export function __ntsc_json_stringify_fail_api(): string {
  throw new Error("native:json stringify unsupported value");
}
