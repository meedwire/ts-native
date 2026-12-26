/**
 * Shared pieces of native:http, after Node's _http_common: the method and
 * status tables, header token/value validation, the Date header cache and
 * Node's errors (built-in kind with Node's `code`).
 */
import {
  __ntsc_array_push_native,
  __ntsc_json_object_keys_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_time_now_native,
  __ntsc_time_to_utc_string_native,
} from "native:ts";
import { __ntsc_process_env_value, __ntsc_process_queue_tick } from "native:process";
import { __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { setTimeout as __ntsc_http_set_timeout } from "native:timers";
import { __ntsc_http_parser_methods } from "./parser.ts";

export type __NtscHttpListener = (...args: unknown[]) => void;
export type __NtscHttpCallback = (error?: unknown) => void;
export type __NtscHttpHeaderValue = string | number | string[];

export const __ntsc_http_METHODS: string[] = __ntsc_http_parser_methods;

const __NTSC_HTTP_STATUS_LIST: string[] = [
  "100", "Continue", "101", "Switching Protocols", "102", "Processing", "103", "Early Hints",
  "200", "OK", "201", "Created", "202", "Accepted", "203", "Non-Authoritative Information", "204", "No Content",
  "205", "Reset Content", "206", "Partial Content", "207", "Multi-Status", "208", "Already Reported", "226", "IM Used",
  "300", "Multiple Choices", "301", "Moved Permanently", "302", "Found", "303", "See Other", "304", "Not Modified",
  "305", "Use Proxy", "307", "Temporary Redirect", "308", "Permanent Redirect",
  "400", "Bad Request", "401", "Unauthorized", "402", "Payment Required", "403", "Forbidden", "404", "Not Found",
  "405", "Method Not Allowed", "406", "Not Acceptable", "407", "Proxy Authentication Required", "408", "Request Timeout",
  "409", "Conflict", "410", "Gone", "411", "Length Required", "412", "Precondition Failed", "413", "Payload Too Large",
  "414", "URI Too Long", "415", "Unsupported Media Type", "416", "Range Not Satisfiable", "417", "Expectation Failed",
  "418", "I'm a Teapot", "421", "Misdirected Request", "422", "Unprocessable Entity", "423", "Locked",
  "424", "Failed Dependency", "425", "Too Early", "426", "Upgrade Required", "428", "Precondition Required",
  "429", "Too Many Requests", "431", "Request Header Fields Too Large", "451", "Unavailable For Legal Reasons",
  "500", "Internal Server Error", "501", "Not Implemented", "502", "Bad Gateway", "503", "Service Unavailable",
  "504", "Gateway Timeout", "505", "HTTP Version Not Supported", "506", "Variant Also Negotiates",
  "507", "Insufficient Storage", "508", "Loop Detected", "509", "Bandwidth Limit Exceeded", "510", "Not Extended",
  "511", "Network Authentication Required",
];

/** Node's http.STATUS_CODES: code (as a key) to reason phrase. */
export const __ntsc_http_STATUS_CODES: Record<string, string> = __ntsc_http_status_table();

function __ntsc_http_status_table(): Record<string, string> {
  const table: Record<string, string> = {};
  let index = 0;
  while (index < __NTSC_HTTP_STATUS_LIST.length) {
    table[__NTSC_HTTP_STATUS_LIST[index]!] = __NTSC_HTTP_STATUS_LIST[index + 1]!;
    index += 2;
  }
  return table;
}

export function __ntsc_http_status_text(code: number): string | undefined {
  let index = 0;
  const key = "" + code;
  while (index < __NTSC_HTTP_STATUS_LIST.length) {
    if (__NTSC_HTTP_STATUS_LIST[index] === key) return __NTSC_HTTP_STATUS_LIST[index + 1];
    index += 2;
  }
  return undefined;
}

// --- errors ------------------------------------------------------------------

export function __ntsc_http_set_field(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

/** Node's errors: the built-in kind (name, instanceof) with Node's `code`. */
export function __ntsc_http_error(code: string, message: string): Error {
  const error = new Error(message);
  __ntsc_http_set_field(error, "code", code);
  return error;
}

export function __ntsc_http_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_http_set_field(error, "code", code);
  return error;
}

export function __ntsc_http_range_error(code: string, message: string): RangeError {
  const error = new RangeError(message);
  __ntsc_http_set_field(error, "code", code);
  return error;
}

/** Node's connResetException: `message`, code ECONNRESET. */
export function __ntsc_http_conn_reset(message: string): Error {
  return __ntsc_http_error("ECONNRESET", message);
}

/** Node's parse error object: `Parse Error: <reason>`, code, reason, bytesParsed, rawPacket. */
export function __ntsc_http_parse_error(code: string, reason: string, bytesParsed: number, rawPacket: unknown): Error {
  const error = new Error("Parse Error: " + reason);
  __ntsc_http_set_field(error, "code", code);
  __ntsc_http_set_field(error, "reason", reason);
  __ntsc_http_set_field(error, "bytesParsed", bytesParsed);
  __ntsc_http_set_field(error, "rawPacket", rawPacket);
  return error;
}

/** A key as Node's inspect prints it: bare when it is an identifier, else quoted. */
function __ntsc_http_inspect_key(key: string): string {
  let index = 0;
  while (index < key.byteLength) {
    const code = key.byteAt(index);
    const letter = (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36;
    const digit = code >= 48 && code <= 57;
    if (!letter && !(digit && index > 0)) return "'" + key + "'";
    index += 1;
  }
  return key.byteLength > 0 ? key : "''";
}

/** A value inside an object at depth 0 of Node's inspect: nested objects are not opened. */
function __ntsc_http_inspect_shallow(value: unknown): string {
  if (typeof value === "string") return "'" + value + "'";
  if (typeof value === "object" && value !== null) return Array.isArray(value) ? "[Array]" : "[Object]";
  return __ntsc_http_format_s(value);
}

/**
 * `%s` of Node's util.format, as its error messages use it ("Invalid status
 * code: %s"): a string as is, -0 as "-0", an array or plain object inspected at
 * depth 0 (`{}`, `[ 1, 2 ]`, `{ a: 1 }`), other values by String().
 */
export function __ntsc_http_format_s(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return 1 / value === -Infinity ? "-0" : "" + value;
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const parts: string[] = [];
    let index = 0;
    while (index < value.length) {
      __ntsc_array_push_native(parts, __ntsc_http_inspect_shallow(value[index]));
      index += 1;
    }
    return "[ " + parts.join(", ") + " ]";
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (keys.length === 0) return "{}";
    const record = value as Record<string, unknown>;
    const parts: string[] = [];
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      __ntsc_array_push_native(parts, __ntsc_http_inspect_key(key) + ": " + __ntsc_http_inspect_shallow(record[key]));
      index += 1;
    }
    return "{ " + parts.join(", ") + " }";
  }
  return "" + value;
}

/** `value |= 0` of Node: ToInt32(ToNumber(value)). */
export function __ntsc_http_to_int32(value: unknown): number {
  if (typeof value === "number") return value | 0;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") return Number(value) | 0;
  // An array converts through its join; null, undefined and a plain object are 0.
  if (Array.isArray(value)) return Number(value.join(",")) | 0;
  return 0;
}

/** Node's parseUniqueHeadersOption: the lowercased names whose values join with "; ". */
export function __ntsc_http_unique_headers(list: unknown[] | undefined): string[] | null {
  if (list === undefined) return null;
  const out: string[] = [];
  let index = 0;
  while (index < list.length) {
    __ntsc_array_push_native(out, ("" + list[index]).toLowerCase());
    index += 1;
  }
  return out;
}

export function __ntsc_http_later(callback: __NtscHttpListener, args: unknown[]): void {
  __ntsc_process_queue_tick(callback, args);
}

// --- tokens and header values -------------------------------------------------

function __ntsc_http_token_char(code: number): boolean {
  if (code >= 97 && code <= 122) return true;
  if (code >= 65 && code <= 90) return true;
  if (code >= 48 && code <= 57) return true;
  return code === 33 || code === 35 || code === 36 || code === 37 || code === 38 || code === 39 || code === 42 ||
    code === 43 || code === 45 || code === 46 || code === 94 || code === 95 || code === 96 || code === 124 || code === 126;
}

/** Node's checkIsHttpToken. */
export function __ntsc_http_is_token(value: string): boolean {
  if (value.byteLength === 0) return false;
  let index = 0;
  while (index < value.byteLength) {
    if (!__ntsc_http_token_char(value.byteAt(index))) return false;
    index += 1;
  }
  return true;
}

/** Node's checkInvalidHeaderChar: a character outside HTAB, SP..~ and 0x80..0xFF. */
/**
 * Node's checkInvalidHeaderChar, /[^\t\x20-\x7e\x80-\xff]/ over UTF-16 units:
 * a character above U+00FF is invalid too. Strings are UTF-8 bytes here, and
 * such a character starts with a lead byte from 0xC4 (U+0100) on; U+0080..U+00FF
 * are C2/C3 plus a continuation byte (KNOWN_ISSUES §128).
 */
export function __ntsc_http_has_invalid_header_char(value: string): boolean {
  let index = 0;
  while (index < value.byteLength) {
    const code = value.byteAt(index);
    if (!(code === 9 || (code >= 32 && code <= 126) || code >= 128)) return true;
    if (code >= 0xc4 && code <= 0xf4) return true;
    index += 1;
  }
  return false;
}

export function __ntsc_http_validate_header_name(name: unknown, label?: string): void {
  if (typeof name !== "string" || !name || !__ntsc_http_is_token(name)) {
    throw __ntsc_http_type_error("ERR_INVALID_HTTP_TOKEN", (label ?? "Header name") + " must be a valid HTTP token [\"" + ("" + name) + "\"]");
  }
}

export function __ntsc_http_validate_header_value(name: string, value: unknown): void {
  if (value === undefined) {
    throw __ntsc_http_type_error("ERR_HTTP_INVALID_HEADER_VALUE", "Invalid value \"undefined\" for header \"" + name + "\"");
  }
  if (__ntsc_http_header_value_invalid(value)) {
    throw __ntsc_http_type_error("ERR_INVALID_CHAR", "Invalid character in header content [\"" + name + "\"]");
  }
}

function __ntsc_http_header_value_invalid(value: unknown): boolean {
  if (Array.isArray(value)) {
    const items = value as unknown[];
    let index = 0;
    while (index < items.length) {
      if (__ntsc_http_header_value_invalid(items[index])) return true;
      index += 1;
    }
    return false;
  }
  return __ntsc_http_has_invalid_header_char("" + value);
}

export function __ntsc_http_lower(text: string): string {
  return text.toLowerCase();
}

/** Own keys of an object, in order. */
export function __ntsc_http_keys(value: unknown): string[] {
  return __ntsc_json_object_keys_api(value);
}

export function __ntsc_http_get(value: unknown, key: string): unknown {
  return __ntsc_json_plain_get_property_api<unknown>(value, key);
}

/** A body chunk (string in an encoding, or bytes) as the byte string the socket sends. */
export function __ntsc_http_bytes(chunk: unknown, encoding: string | null | undefined): string {
  if (typeof chunk === "string") return __ntsc_buffer_encode_byte_string(chunk, encoding === null ? undefined : encoding);
  return __ntsc_buffer_byte_string(chunk as Uint8Array);
}

/** Buffer.byteLength of a string chunk in `encoding`, or the byte length of bytes. */
export function __ntsc_http_byte_length(chunk: unknown, encoding: string | null | undefined): number {
  return __ntsc_http_bytes(chunk, encoding).byteLength;
}

function __ntsc_http_has_high_byte(text: string): boolean {
  let index = 0;
  while (index < text.byteLength) {
    if (text.byteAt(index) >= 128) return true;
    index += 1;
  }
  return false;
}

/**
 * Header bytes as Node reads them: latin1, one character per byte (here: the
 * UTF-8 of those characters). ASCII stays as it is.
 */
export function __ntsc_http_latin1_decode(bytes: string): string {
  if (!__ntsc_http_has_high_byte(bytes)) return bytes;
  const text: string = __ntsc_buffer_from_byte_string(bytes).toString("latin1");
  return text;
}

/** The bytes Node writes for a header string: latin1 (each character's low byte). */
export function __ntsc_http_latin1_encode(text: string): string {
  if (!__ntsc_http_has_high_byte(text)) return text;
  const bytes: string = __ntsc_buffer_encode_byte_string(text, "latin1");
  return bytes;
}

export function __ntsc_http_hex(count: number): string {
  const digits = "0123456789abcdef";
  if (count === 0) return "0";
  let out = "";
  let rest = count;
  while (rest > 0) {
    const digit = rest % 16;
    out = digits.byteSlice(digit, digit + 1) + out;
    rest = (rest - digit) / 16;
  }
  return out;
}

// --- Date header -----------------------------------------------------------------

let __ntsc_http_date_cache = "";

/** Node's utcDate(): the current date in IMF-fixdate, cached for the rest of the second. */
export function __ntsc_http_utc_date(): string {
  if (__ntsc_http_date_cache.byteLength === 0) {
    const now = __ntsc_time_now_native();
    __ntsc_http_date_cache = __ntsc_time_to_utc_string_native(now);
    const timer = __ntsc_http_set_timeout((): void => {
      __ntsc_http_date_cache = "";
    }, 1000 - (now % 1000));
    timer.unref();
  }
  return __ntsc_http_date_cache;
}

/** A simple list with a moving head (queues of requests and responses). */
export function __ntsc_http_remove_item<T>(items: T[], item: T): T[] {
  const kept: T[] = [];
  let index = 0;
  while (index < items.length) {
    if (items[index] !== item) __ntsc_array_push_native(kept, items[index]);
    index += 1;
  }
  return kept;
}

// Node's process-wide http flags, read from NODE_OPTIONS as Node also accepts
// them there (`--insecure-http-parser`, `--max-http-header-size=N`); read once,
// at the first parser (KNOWN_ISSUES §129).
let __ntsc_http_flags_read = false;
let __ntsc_http_flag_insecure = false;
let __ntsc_http_flag_header_size = 16384;

function __ntsc_http_read_flags(): void {
  if (__ntsc_http_flags_read) return;
  __ntsc_http_flags_read = true;
  const raw = __ntsc_process_env_value("NODE_OPTIONS");
  if (raw === undefined) return;
  // Declared string: the string methods below lower by the declared type, not the narrowed one.
  const options: string = raw;
  // Space-separated, as NODE_OPTIONS (no split: kept to the string primitives).
  const parts: string[] = [];
  let start = 0;
  let cursor = 0;
  while (cursor <= options.byteLength) {
    if (cursor === options.byteLength || options.byteAt(cursor) === 32) {
      if (cursor > start) __ntsc_array_push_native(parts, options.byteSlice(start, cursor));
      start = cursor + 1;
    }
    cursor += 1;
  }
  let index = 0;
  while (index < parts.length) {
    const part = parts[index]!;
    if (part === "--insecure-http-parser") __ntsc_http_flag_insecure = true;
    const prefix = "--max-http-header-size=";
    if (part.byteLength > prefix.byteLength && part.byteSlice(0, prefix.byteLength) === prefix) {
      // Digits read here: a global like parseInt is not reachable from this runtime.
      let value = 0;
      let at = prefix.byteLength;
      let digits = true;
      while (at < part.byteLength) {
        const code = part.byteAt(at);
        if (code < 48 || code > 57) {
          digits = false;
          break;
        }
        value = value * 10 + (code - 48);
        at += 1;
      }
      if (digits) __ntsc_http_flag_header_size = value;
    }
    index += 1;
  }
}

/** --insecure-http-parser: the default of insecureHTTPParser. */
export function __ntsc_http_default_insecure_parser(): boolean {
  __ntsc_http_read_flags();
  return __ntsc_http_flag_insecure;
}

/** --max-http-header-size: the default header size limit. */
export function __ntsc_http_default_max_header_size(): number {
  __ntsc_http_read_flags();
  return __ntsc_http_flag_header_size;
}

