/**
 * The WHATWG `URL` and `URLSearchParams` (special schemes, host lowercasing,
 * IPv4/IPv6 hosts, default ports, dot segments, percent-encoding sets). It is
 * the whole of native:url for a program that only needs these two, as the
 * network of features/web; Node's older API is in index.ts, over this file.
 * Strings are UTF-8 bytes (the ts-native string contract), so percent-encoding
 * works byte by byte.
 *
 * Not yet: IDNA/punycode for non-ASCII hosts (they are kept percent-decoded and
 * lowercased), setters of URL components (the fields are plain values computed
 * when the URL is parsed), `URL.canParse`/`URL.parse` statics' full option set.
 */
import { mem } from "native:mem";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import {
  __ntsc_array_push_native,
  __ntsc_json_object_keys_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_string_data_address_native,
  __ntsc_string_from_bytes_native,
  __ntsc_string_out_native,
  __ntsc_string_seal_native,
  __ntsc_string_slice_native,
} from "native:ts";
import { __ntsc_querystring_unescape_bytes } from "../../querystring/runtime/core.ts";

// --- errors ------------------------------------------------------------------

function __ntsc_url_set_code(target: Record<string, unknown>, code: string): void {
  target.code = code;
}

export function __ntsc_url_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_url_set_code(error as unknown as Record<string, unknown>, code);
  return error;
}

function __ntsc_url_invalid(input: string): TypeError {
  const error = __ntsc_url_type_error("ERR_INVALID_URL", "Invalid URL");
  (error as unknown as Record<string, unknown>).input = input;
  return error;
}

// --- characters and percent-encoding -------------------------------------------

const __NTSC_URL_HEX = "0123456789ABCDEF";

function __ntsc_url_hex_value(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

export function __ntsc_url_is_alpha(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

export function __ntsc_url_is_digit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/**
 * Percent-decoding, then "UTF-8 decode without BOM" of the WHATWG URL standard: an invalid escape stays as it is, `+` is a
 * space in a form, and bytes that are not UTF-8 are U+FFFD (one for each maximal subpart).
 */
function __ntsc_url_decode(text: string, form: boolean): string {
  return __ntsc_string_well_formed_utf8(__ntsc_querystring_unescape_bytes(text, form));
}

// Percent-encode sets of the URL standard, as a predicate per byte.
const __NTSC_URL_SET_C0 = 0;
const __NTSC_URL_SET_FRAGMENT = 1;
const __NTSC_URL_SET_QUERY = 2;
const __NTSC_URL_SET_SPECIAL_QUERY = 3;
const __NTSC_URL_SET_PATH = 4;
const __NTSC_URL_SET_USERINFO = 5;
const __NTSC_URL_SET_COMPONENT = 6;
const __NTSC_URL_SET_FORM = 7;
// Those of Node's older API (index.ts), which leave what is not ASCII as it is: what url.parse escapes, and what url.format does in a path and a search.
export const __NTSC_URL_SET_LEGACY = 8;
export const __NTSC_URL_SET_LEGACY_PATH = 9;
export const __NTSC_URL_SET_LEGACY_SEARCH = 10;

function __ntsc_url_in_set(code: number, set: number): boolean {
  if (set === __NTSC_URL_SET_LEGACY) {
    return code === 9 || code === 10 || code === 13 || code === 32 || code === 34 || code === 39 || code === 60 || code === 62 || code === 92 ||
      code === 94 || code === 96 || (code >= 123 && code <= 125);
  }
  if (set > __NTSC_URL_SET_LEGACY) return code === 35 || (code === 63 && set === __NTSC_URL_SET_LEGACY_PATH);
  if (code < 0x20 || code > 0x7e) return true;
  if (set === __NTSC_URL_SET_C0) return false;
  if (set === __NTSC_URL_SET_FORM) {
    return !(__ntsc_url_is_alpha(code) || __ntsc_url_is_digit(code) || code === 42 || code === 45 || code === 46 || code === 95);
  }
  // fragment: C0 + space " < > `
  const fragment = code === 32 || code === 34 || code === 60 || code === 62 || code === 96;
  if (set === __NTSC_URL_SET_FRAGMENT) return fragment;
  // query: C0 + space " # < >
  const query = code === 32 || code === 34 || code === 35 || code === 60 || code === 62;
  if (set === __NTSC_URL_SET_QUERY) return query;
  if (set === __NTSC_URL_SET_SPECIAL_QUERY) return query || code === 39;
  // path: query + ? ` { } (and ^ in Node's implementation)
  const path = query || code === 63 || code === 96 || code === 123 || code === 125 || code === 94;
  if (set === __NTSC_URL_SET_PATH) return path;
  // userinfo: path + / : ; = @ [ \ ] |
  const userinfo = path || code === 47 || code === 58 || code === 59 || code === 61 || code === 64 ||
    code === 91 || code === 92 || code === 93 || code === 124;
  if (set === __NTSC_URL_SET_USERINFO) return userinfo;
  // component: userinfo + $ % & + ,
  return userinfo || code === 36 || code === 37 || code === 38 || code === 43 || code === 44;
}

/** The bytes of the set as %XX, and in a form a space as `+`, written in a text of the size it will have. */
export function __ntsc_url_encode_set(given: string, set: number): string {
  const text: string = __ntsc_string_out_native(given);
  const length = text.byteLength, form = set === __NTSC_URL_SET_FORM;
  let size = length, spaces = 0;
  let index = 0;
  while (index < length) {
    const code = text.byteAt(index);
    if (form && code === 32) spaces += 1;
    else if (__ntsc_url_in_set(code, set)) size += 2;
    index += 1;
  }
  if (size === length && spaces === 0) return text;
  const out: string = __ntsc_string_from_bytes_native(0, size), bytes = __ntsc_string_data_address_native(out);
  let at = 0;
  index = 0;
  while (index < length) {
    const code = text.byteAt(index);
    if (form && code === 32) {
      mem.writeU8(bytes, at, 43);
    } else if (__ntsc_url_in_set(code, set)) {
      mem.writeU8(bytes, at, 37);
      mem.writeU8(bytes, at + 1, __NTSC_URL_HEX.byteAt(code >> 4));
      mem.writeU8(bytes, at + 2, __NTSC_URL_HEX.byteAt(code & 15));
      at += 2;
    } else {
      mem.writeU8(bytes, at, code);
    }
    at += 1;
    index += 1;
  }
  // The sets of the standard leave only ASCII.
  return set >= __NTSC_URL_SET_LEGACY ? __ntsc_string_seal_native(out) : out;
}

// --- querystring (the legacy API's `query` object and URLSearchParams) -----------

/** `a=1&b=2&a=3` as name/value lists (application/x-www-form-urlencoded parsing). */
function __ntsc_url_parse_pairs(text: string, names: string[], values: string[]): void {
  let start = 0;
  while (start <= text.byteLength) {
    let end = text.byteIndexOf("&", start);
    if (end < 0) end = text.byteLength;
    const part = text.byteSlice(start, end);
    if (part.byteLength > 0) {
      const equals = part.byteIndexOf("=");
      const name = equals < 0 ? part : part.byteSlice(0, equals);
      const value = equals < 0 ? "" : part.byteSlice(equals + 1);
      __ntsc_array_push_native(names, __ntsc_url_decode(name, true));
      __ntsc_array_push_native(values, __ntsc_url_decode(value, true));
    }
    start = end + 1;
  }
}

/** querystring.parse's result: a value, or an array of them for a repeated key. */
type __NtscUrlQuery = Record<string, string | string[]>;

// --- URLSearchParams -------------------------------------------------------------

export class __ntsc_url_URLSearchParams {
  __ntsc_names: string[];
  __ntsc_values: string[];
  __ntsc_url: __ntsc_url_URL | undefined;
  size: number;

  constructor(init?: string | Record<string, string> | string[][] | __ntsc_url_URLSearchParams) {
    this.__ntsc_names = [];
    this.__ntsc_values = [];
    this.__ntsc_url = undefined;
    this.size = 0;
    if (init === undefined || init === null) return;
    this.__ntsc_fill(init);
    this.size = this.__ntsc_names.length;
  }

  __ntsc_fill(init: string | Record<string, string> | string[][] | __ntsc_url_URLSearchParams): void {
    if (typeof init === "string") {
      __ntsc_url_parse_pairs(init.startsWith("?") ? init.byteSlice(1) : init, this.__ntsc_names, this.__ntsc_values);
      return;
    }
    if (init instanceof __ntsc_url_URLSearchParams) {
      let index = 0;
      while (index < init.__ntsc_names.length) {
        __ntsc_array_push_native(this.__ntsc_names, init.__ntsc_names[index]!);
        __ntsc_array_push_native(this.__ntsc_values, init.__ntsc_values[index]!);
        index += 1;
      }
      return;
    }
    if (Array.isArray(init)) {
      const pairs = init as string[][];
      let index = 0;
      while (index < pairs.length) {
        const pair = pairs[index]!;
        if (pair.length !== 2) {
          throw __ntsc_url_type_error("ERR_INVALID_TUPLE", "Each query pair must be an iterable [name, value] tuple");
        }
        __ntsc_array_push_native(this.__ntsc_names, "" + pair[0]);
        __ntsc_array_push_native(this.__ntsc_values, "" + pair[1]);
        index += 1;
      }
      return;
    }
    const keys = __ntsc_json_object_keys_api(init);
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      __ntsc_array_push_native(this.__ntsc_names, key);
      __ntsc_array_push_native(this.__ntsc_values, "" + __ntsc_json_plain_get_property_api<string>(init, key));
      index += 1;
    }
  }

  __ntsc_changed(): void {
    this.size = this.__ntsc_names.length;
    const url = this.__ntsc_url;
    if (url === undefined) return;
    const text = this.toString();
    url.search = text.byteLength > 0 ? "?" + text : "";
    url.__ntsc_rebuild();
  }

  append(name: string, value: string): void {
    __ntsc_array_push_native(this.__ntsc_names, "" + name);
    __ntsc_array_push_native(this.__ntsc_values, "" + value);
    this.__ntsc_changed();
  }

  delete(name: string, value?: string): void {
    const names: string[] = [];
    const values: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      const matches = this.__ntsc_names[index] === name && (value === undefined || this.__ntsc_values[index] === value);
      if (!matches) {
        __ntsc_array_push_native(names, this.__ntsc_names[index]!);
        __ntsc_array_push_native(values, this.__ntsc_values[index]!);
      }
      index += 1;
    }
    this.__ntsc_names = names;
    this.__ntsc_values = values;
    this.__ntsc_changed();
  }

  get(name: string): string | null {
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === name) return this.__ntsc_values[index]!;
      index += 1;
    }
    return null;
  }

  getAll(name: string): string[] {
    const out: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === name) __ntsc_array_push_native(out, this.__ntsc_values[index]!);
      index += 1;
    }
    return out;
  }

  has(name: string, value?: string): boolean {
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === name && (value === undefined || this.__ntsc_values[index] === value)) return true;
      index += 1;
    }
    return false;
  }

  set(name: string, value: string): void {
    const names: string[] = [];
    const values: string[] = [];
    let found = false;
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === name) {
        if (!found) {
          __ntsc_array_push_native(names, name);
          __ntsc_array_push_native(values, "" + value);
          found = true;
        }
      } else {
        __ntsc_array_push_native(names, this.__ntsc_names[index]!);
        __ntsc_array_push_native(values, this.__ntsc_values[index]!);
      }
      index += 1;
    }
    if (!found) {
      __ntsc_array_push_native(names, "" + name);
      __ntsc_array_push_native(values, "" + value);
    }
    this.__ntsc_names = names;
    this.__ntsc_values = values;
    this.__ntsc_changed();
  }

  /** Stable sort by name (insertion sort keeps equal names in order). */
  sort(): void {
    const names = this.__ntsc_names;
    const values = this.__ntsc_values;
    let index = 1;
    while (index < names.length) {
      const name = names[index]!;
      const value = values[index]!;
      let at = index - 1;
      while (at >= 0 && name < names[at]!) {
        names[at + 1] = names[at]!;
        values[at + 1] = values[at]!;
        at -= 1;
      }
      names[at + 1] = name;
      values[at + 1] = value;
      index += 1;
    }
    this.__ntsc_changed();
  }

  forEach(callback: (value: string, name: string, params: __ntsc_url_URLSearchParams) => void): void {
    let index = 0;
    while (index < this.__ntsc_names.length) {
      callback(this.__ntsc_values[index]!, this.__ntsc_names[index]!, this);
      index += 1;
    }
  }

  keys(): string[] {
    const out: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      __ntsc_array_push_native(out, this.__ntsc_names[index]!);
      index += 1;
    }
    return out;
  }

  values(): string[] {
    const out: string[] = [];
    let index = 0;
    while (index < this.__ntsc_values.length) {
      __ntsc_array_push_native(out, this.__ntsc_values[index]!);
      index += 1;
    }
    return out;
  }

  entries(): string[][] {
    const out: string[][] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      __ntsc_array_push_native(out, [this.__ntsc_names[index]!, this.__ntsc_values[index]!]);
      index += 1;
    }
    return out;
  }

  toString(): string {
    let out = "";
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (index > 0) out = out + "&";
      out = out + __ntsc_url_encode_set(this.__ntsc_names[index]!, __NTSC_URL_SET_FORM) + "=" + __ntsc_url_encode_set(this.__ntsc_values[index]!, __NTSC_URL_SET_FORM);
      index += 1;
    }
    return out;
  }
}

// --- WHATWG URL -------------------------------------------------------------------

function __ntsc_url_default_port(scheme: string): string {
  if (scheme === "http:" || scheme === "ws:") return "80";
  if (scheme === "https:" || scheme === "wss:") return "443";
  if (scheme === "ftp:") return "21";
  return "";
}

function __ntsc_url_is_special(scheme: string): boolean {
  return scheme === "http:" || scheme === "https:" || scheme === "ws:" || scheme === "wss:" ||
    scheme === "ftp:" || scheme === "file:";
}

/** C0 control or space, which the URL parser strips from both ends. */
function __ntsc_url_is_c0_space(code: number): boolean {
  return code <= 0x20;
}

function __ntsc_url_strip(given: string): string {
  const input: string = __ntsc_string_out_native(given);
  let start = 0;
  let end = input.byteLength;
  while (start < end && __ntsc_url_is_c0_space(input.byteAt(start))) start += 1;
  while (end > start && __ntsc_url_is_c0_space(input.byteAt(end - 1))) end -= 1;
  const text = input.byteSlice(start, end);
  // ASCII tab and newline are removed anywhere in the input.
  if (text.byteIndexOf("\t") < 0 && text.byteIndexOf("\n") < 0 && text.byteIndexOf("\r") < 0) return text;
  const out: string = __ntsc_string_slice_native(text, 0, text.byteLength), bytes = __ntsc_string_data_address_native(out);
  let at = 0;
  for (let index = 0; index < text.byteLength; index++) {
    const code = text.byteAt(index);
    if (code === 9 || code === 10 || code === 13) continue;
    mem.writeU8(bytes, at, code);
    at += 1;
  }
  return __ntsc_string_seal_native(__ntsc_string_slice_native(out, 0, at));
}

/** The scheme at the start (`http:`), lowercased, or "" when the input has none. */
function __ntsc_url_scheme(input: string): string {
  if (input.byteLength === 0 || !__ntsc_url_is_alpha(input.byteAt(0))) return "";
  let index = 1;
  while (index < input.byteLength) {
    const code = input.byteAt(index);
    if (code === 58) return input.byteSlice(0, index + 1).toLowerCase();
    if (!(__ntsc_url_is_alpha(code) || __ntsc_url_is_digit(code) || code === 43 || code === 45 || code === 46)) return "";
    index += 1;
  }
  return "";
}

/** One IPv4 part (decimal, 0x hex or 0 octal), or -1. */
function __ntsc_url_ipv4_number(part: string): number {
  if (part.byteLength === 0) return -1;
  let radix = 10;
  let digits = part;
  if (part.byteLength >= 2 && part.byteAt(0) === 48 && (part.byteAt(1) === 120 || part.byteAt(1) === 88)) {
    radix = 16;
    digits = part.byteSlice(2);
  } else if (part.byteLength >= 2 && part.byteAt(0) === 48) {
    radix = 8;
    digits = part.byteSlice(1);
  }
  if (digits.byteLength === 0) return 0;
  let value = 0;
  let index = 0;
  while (index < digits.byteLength) {
    const digit = __ntsc_url_hex_value(digits.byteAt(index));
    if (digit < 0 || digit >= radix) return -1;
    value = value * radix + digit;
    index += 1;
  }
  return value;
}

/** "127.1" → "127.0.0.1"; "" when the host is not an IPv4 address; "!" when it is an invalid one. */
function __ntsc_url_ipv4(host: string): string {
  const parts: string[] = [];
  let start = 0;
  while (start <= host.byteLength) {
    let end = host.byteIndexOf(".", start);
    if (end < 0) end = host.byteLength;
    __ntsc_array_push_native(parts, host.byteSlice(start, end));
    start = end + 1;
  }
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.length = parts.length - 1;
  const last = parts[parts.length - 1]!;
  // Only a host whose last part is a number is an IPv4 address.
  if (__ntsc_url_ipv4_number(last) < 0) return "";
  if (parts.length > 4) return "!";
  const numbers: number[] = [];
  let index = 0;
  while (index < parts.length) {
    const value = __ntsc_url_ipv4_number(parts[index]!);
    if (value < 0) return "!";
    __ntsc_array_push_native(numbers, value);
    index += 1;
  }
  index = 0;
  while (index < numbers.length - 1) {
    if (numbers[index]! > 255) return "!";
    index += 1;
  }
  const limit = 256 ** (5 - numbers.length);
  if (numbers[numbers.length - 1]! >= limit) return "!";
  let address = numbers[numbers.length - 1]!;
  index = 0;
  while (index < numbers.length - 1) {
    address = address + numbers[index]! * 256 ** (3 - index);
    index += 1;
  }
  let out = "";
  let shift = 3;
  while (shift >= 0) {
    const divisor = 256 ** shift;
    const byte = Math.floor(address / divisor) % 256;
    out = out + (shift === 3 ? "" : ".") + byte;
    shift -= 1;
  }
  return out;
}

function __ntsc_url_forbidden_host(code: number): boolean {
  return code === 0 || code === 9 || code === 10 || code === 13 || code === 32 || code === 35 || code === 47 ||
    code === 58 || code === 60 || code === 62 || code === 63 || code === 64 || code === 91 || code === 92 ||
    code === 93 || code === 94 || code === 124 || code === 37;
}

/** The serialized host of a special URL, or "!" when it is invalid. */
function __ntsc_url_parse_host(input: string, special: boolean): string {
  if (input.startsWith("[")) {
    if (!input.endsWith("]")) return "!";
    const inner = input.byteSlice(1, input.byteLength - 1).toLowerCase();
    let index = 0;
    while (index < inner.byteLength) {
      const code = inner.byteAt(index);
      if (!(__ntsc_url_hex_value(code) >= 0 || code === 58 || code === 46)) return "!";
      index += 1;
    }
    return "[" + inner + "]";
  }
  if (!special) return __ntsc_url_encode_set(input, __NTSC_URL_SET_C0);
  const domain = __ntsc_url_decode(input, false).toLowerCase();
  // U+FFFD, written or left by bytes that are not UTF-8, is not a character of a host.
  if (domain.byteLength === 0 || domain.byteIndexOf("\ufffd") >= 0) return "!";
  let index = 0;
  while (index < domain.byteLength) {
    const code = domain.byteAt(index);
    if (__ntsc_url_forbidden_host(code) || code < 0x20 || code === 0x7f) return "!";
    index += 1;
  }
  const ipv4 = __ntsc_url_ipv4(domain);
  if (ipv4 === "!") return "!";
  return ipv4.byteLength > 0 ? ipv4 : domain;
}

/** Path segments with "." and ".." resolved (`%2e` counts as a dot). */
function __ntsc_url_is_single_dot(segment: string): boolean {
  return segment === "." || segment.toLowerCase() === "%2e";
}

function __ntsc_url_is_double_dot(segment: string): boolean {
  const lower = segment.toLowerCase();
  return lower === ".." || lower === ".%2e" || lower === "%2e." || lower === "%2e%2e";
}

export function __ntsc_url_push_path(segments: string[], path: string, special: boolean): void {
  let start = 0;
  while (start <= path.byteLength) {
    let end = start;
    while (end < path.byteLength) {
      const code = path.byteAt(end);
      if (code === 47 || (special && code === 92)) break;
      end += 1;
    }
    const segment = path.byteSlice(start, end);
    const last = end >= path.byteLength;
    if (__ntsc_url_is_double_dot(segment)) {
      if (segments.length > 0) segments.length = segments.length - 1;
      if (last) __ntsc_array_push_native(segments, "");
    } else if (__ntsc_url_is_single_dot(segment)) {
      if (last) __ntsc_array_push_native(segments, "");
    } else {
      __ntsc_array_push_native(segments, __ntsc_url_encode_set(segment, __NTSC_URL_SET_PATH));
    }
    if (last) break;
    start = end + 1;
  }
}

export function __ntsc_url_join_path(segments: string[]): string {
  let out = "";
  let index = 0;
  while (index < segments.length) {
    out = out + "/" + segments[index]!;
    index += 1;
  }
  return out;
}

function __ntsc_url_split_segments(pathname: string): string[] {
  const segments: string[] = [];
  if (pathname.byteLength === 0) return segments;
  let start = 1;
  while (start <= pathname.byteLength) {
    let end = pathname.byteIndexOf("/", start);
    if (end < 0) end = pathname.byteLength;
    __ntsc_array_push_native(segments, pathname.byteSlice(start, end));
    start = end + 1;
  }
  return segments;
}

export class __ntsc_url_URL {
  href: string;
  origin: string;
  protocol: string;
  username: string;
  password: string;
  host: string;
  hostname: string;
  port: string;
  pathname: string;
  search: string;
  hash: string;
  searchParams: __ntsc_url_URLSearchParams;
  __ntsc_opaque: boolean;

  constructor(input: string, base?: string | __ntsc_url_URL) {
    this.href = "";
    this.origin = "null";
    this.protocol = "";
    this.username = "";
    this.password = "";
    this.host = "";
    this.hostname = "";
    this.port = "";
    this.pathname = "";
    this.search = "";
    this.hash = "";
    this.__ntsc_opaque = false;
    this.searchParams = new __ntsc_url_URLSearchParams();
    const text = __ntsc_url_strip("" + input);
    let baseUrl: __ntsc_url_URL | undefined = undefined;
    if (base !== undefined) baseUrl = base instanceof __ntsc_url_URL ? base : new __ntsc_url_URL("" + base);
    if (!this.__ntsc_parse(text, baseUrl)) throw __ntsc_url_invalid("" + input);
    this.searchParams = new __ntsc_url_URLSearchParams(this.search);
    this.searchParams.__ntsc_url = this;
    this.__ntsc_rebuild();
  }

  static canParse(input: string, base?: string): boolean {
    try {
      new __ntsc_url_URL(input, base);
      return true;
    } catch (_error) {
      return false;
    }
  }

  __ntsc_parse(input: string, base: __ntsc_url_URL | undefined): boolean {
    let rest = input;
    const scheme = __ntsc_url_scheme(rest);
    // Fragment and query are cut first; what remains is scheme, authority and path.
    const hashAt = rest.byteIndexOf("#");
    if (hashAt >= 0) {
      const fragment = rest.byteSlice(hashAt + 1);
      this.hash = fragment.byteLength > 0 ? "#" + __ntsc_url_encode_set(fragment, __NTSC_URL_SET_FRAGMENT) : "";
      rest = rest.byteSlice(0, hashAt);
    }
    const queryAt = rest.byteIndexOf("?");
    let query = "";
    let hasQuery = false;
    if (queryAt >= 0) {
      query = rest.byteSlice(queryAt + 1);
      hasQuery = true;
      rest = rest.byteSlice(0, queryAt);
    }
    if (scheme.byteLength > 0) {
      this.protocol = scheme;
      rest = rest.byteSlice(scheme.byteLength);
      const special = __ntsc_url_is_special(scheme);
      if (special && base !== undefined && base.protocol === scheme && !rest.startsWith("/") && !rest.startsWith("\\")) {
        // `http:foo` against an http: base is relative to it.
        return this.__ntsc_relative(rest, base, hasQuery, query);
      }
      if (special) {
        // Any number of slashes (or backslashes) start the authority.
        let slashes = 0;
        while (slashes < rest.byteLength && (rest.byteAt(slashes) === 47 || rest.byteAt(slashes) === 92)) slashes += 1;
        // file: has a host only after exactly "//" (`file:///p` has an empty one).
        if (scheme === "file:") return this.__ntsc_file(slashes >= 2 ? rest.byteSlice(2) : "/" + rest.byteSlice(slashes), hasQuery, query);
        rest = rest.byteSlice(slashes);
        return this.__ntsc_authority_and_path(rest, true, hasQuery, query);
      }
      if (rest.startsWith("//")) return this.__ntsc_authority_and_path(rest.byteSlice(2), false, hasQuery, query);
      if (rest.startsWith("/")) {
        const segments: string[] = [];
        __ntsc_url_push_path(segments, rest.byteSlice(1), false);
        this.pathname = __ntsc_url_join_path(segments);
      } else {
        // Opaque path (`mailto:x`, `javascript:...`).
        this.__ntsc_opaque = true;
        this.pathname = __ntsc_url_encode_set(rest, __NTSC_URL_SET_C0);
      }
      this.__ntsc_set_query(hasQuery, query);
      return true;
    }
    if (base === undefined) return false;
    return this.__ntsc_relative(rest, base, hasQuery, query);
  }

  __ntsc_set_query(hasQuery: boolean, query: string): void {
    if (!hasQuery || query.byteLength === 0) {
      this.search = "";
      return;
    }
    const set = __ntsc_url_is_special(this.protocol) ? __NTSC_URL_SET_SPECIAL_QUERY : __NTSC_URL_SET_QUERY;
    this.search = "?" + __ntsc_url_encode_set(query, set);
  }

  __ntsc_relative(rest: string, base: __ntsc_url_URL, hasQuery: boolean, query: string): boolean {
    if (base.__ntsc_opaque) {
      if (rest.byteLength > 0) return false;
      this.protocol = base.protocol;
      this.pathname = base.pathname;
      this.__ntsc_opaque = true;
      if (hasQuery) this.__ntsc_set_query(true, query);
      else this.search = base.search;
      return true;
    }
    this.protocol = base.protocol;
    const special = __ntsc_url_is_special(this.protocol);
    const startsWithSlash = rest.startsWith("/") || (special && rest.startsWith("\\"));
    if (startsWithSlash && rest.byteLength > 1 && (rest.byteAt(1) === 47 || (special && rest.byteAt(1) === 92))) {
      // Scheme-relative: `//host/path`.
      return this.__ntsc_authority_and_path(rest.byteSlice(2), special, hasQuery, query);
    }
    this.username = base.username;
    this.password = base.password;
    this.hostname = base.hostname;
    this.port = base.port;
    if (startsWithSlash) {
      const segments: string[] = [];
      __ntsc_url_push_path(segments, rest.byteSlice(1), special);
      this.pathname = __ntsc_url_join_path(segments);
      this.__ntsc_set_query(hasQuery, query);
      return true;
    }
    if (rest.byteLength === 0) {
      this.pathname = base.pathname;
      if (hasQuery) this.__ntsc_set_query(true, query);
      else this.search = base.search;
      return true;
    }
    // Relative path: the base path without its last segment, then the input.
    const segments = __ntsc_url_split_segments(base.pathname);
    if (segments.length > 0) segments.length = segments.length - 1;
    __ntsc_url_push_path(segments, rest, special);
    this.pathname = __ntsc_url_join_path(segments);
    this.__ntsc_set_query(hasQuery, query);
    return true;
  }

  __ntsc_file(rest: string, hasQuery: boolean, query: string): boolean {
    // file: URLs have an (often empty) host and an absolute path.
    let hostEnd = 0;
    while (hostEnd < rest.byteLength && rest.byteAt(hostEnd) !== 47 && rest.byteAt(hostEnd) !== 92) hostEnd += 1;
    const host = rest.byteSlice(0, hostEnd);
    if (host.byteLength > 0 && host !== "localhost") {
      const parsed = __ntsc_url_parse_host(host, true);
      if (parsed === "!") return false;
      this.hostname = parsed;
    }
    const segments: string[] = [];
    __ntsc_url_push_path(segments, rest.byteSlice(hostEnd + (hostEnd < rest.byteLength ? 1 : 0)), true);
    this.pathname = segments.length > 0 ? __ntsc_url_join_path(segments) : "/";
    this.__ntsc_set_query(hasQuery, query);
    return true;
  }

  __ntsc_authority_and_path(rest: string, special: boolean, hasQuery: boolean, query: string): boolean {
    let end = 0;
    while (end < rest.byteLength) {
      const code = rest.byteAt(end);
      if (code === 47 || (special && code === 92)) break;
      end += 1;
    }
    let authority = rest.byteSlice(0, end);
    const path = rest.byteSlice(end);
    const at = authority.byteLastIndexOf("@");
    if (at >= 0) {
      const userinfo = authority.byteSlice(0, at);
      authority = authority.byteSlice(at + 1);
      const colon = userinfo.byteIndexOf(":");
      this.username = __ntsc_url_encode_set(colon < 0 ? userinfo : userinfo.byteSlice(0, colon), __NTSC_URL_SET_USERINFO);
      this.password = colon < 0 ? "" : __ntsc_url_encode_set(userinfo.byteSlice(colon + 1), __NTSC_URL_SET_USERINFO);
    }
    // Port: the digits after the last ':' outside an IPv6 literal.
    let hostText = authority;
    const closing = authority.byteLastIndexOf("]");
    const colon = authority.byteLastIndexOf(":");
    if (colon > closing) {
      const portText = authority.byteSlice(colon + 1);
      hostText = authority.byteSlice(0, colon);
      let index = 0;
      while (index < portText.byteLength) {
        if (!__ntsc_url_is_digit(portText.byteAt(index))) return false;
        index += 1;
      }
      if (portText.byteLength > 0) {
        const value = Number(portText);
        if (value > 65535) return false;
        const normalized = "" + value;
        this.port = normalized === __ntsc_url_default_port(this.protocol) ? "" : normalized;
      }
    }
    if (hostText.byteLength === 0) {
      if (special) return false;
      this.hostname = "";
    } else {
      const parsed = __ntsc_url_parse_host(hostText, special);
      if (parsed === "!") return false;
      this.hostname = parsed;
    }
    const segments: string[] = [];
    if (path.byteLength > 0) __ntsc_url_push_path(segments, path.byteSlice(1), special);
    this.pathname = segments.length > 0 ? __ntsc_url_join_path(segments) : (special ? "/" : "");
    this.__ntsc_set_query(hasQuery, query);
    return true;
  }

  /** href, host and origin from the components. */
  __ntsc_rebuild(): void {
    this.host = this.port.byteLength > 0 ? this.hostname + ":" + this.port : this.hostname;
    const special = __ntsc_url_is_special(this.protocol);
    let href = this.protocol;
    const hasAuthority = special || this.hostname.byteLength > 0 || this.username.byteLength > 0;
    if (hasAuthority && !this.__ntsc_opaque) {
      href = href + "//";
      if (this.username.byteLength > 0 || this.password.byteLength > 0) {
        href = href + this.username + (this.password.byteLength > 0 ? ":" + this.password : "") + "@";
      }
      href = href + this.host;
    }
    href = href + this.pathname + this.search + this.hash;
    this.href = href;
    const tuple = this.protocol === "http:" || this.protocol === "https:" || this.protocol === "ws:" ||
      this.protocol === "wss:" || this.protocol === "ftp:";
    this.origin = tuple ? this.protocol + "//" + this.host : "null";
  }

  toString(): string {
    return this.href;
  }

  toJSON(): string {
    return this.href;
  }
}
