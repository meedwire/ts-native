/**
 * Node's internal/http2/util: header lists (validation, defaults, the list
 * the engine encodes), the header object of a received list, settings
 * (validation, packing) and the http2 errors, with Node's codes and messages.
 */
import { __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_errors_invalid_arg_type, __ntsc_errors_received } from "native:errors";
import { __ntsc_buffer_Buffer } from "native:buffer";
import { __ntsc_http_is_token } from "native:http";
import { Http2EngineSettings } from "./core/engine.ts";
import { __ntsc_http2_error_string } from "./constants.ts";

export type __NtscHttp2Headers = Record<string, unknown>;

// --- errors ------------------------------------------------------------------------------

export function __ntsc_http2_set(target: unknown, name: string, value: unknown): void {
  (target as Record<string, unknown>)[name] = value;
}

export function __ntsc_http2_get(target: unknown, name: string): unknown {
  if (target === null || target === undefined) return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(target, name);
}

/** A Node error of http2: the built-in kind with Node's code. */
export function __ntsc_http2_error(code: string, message: string): Error {
  const error = new Error(message);
  __ntsc_http2_set(error, "code", code);
  return error;
}

export function __ntsc_http2_type_error(code: string, message: string): TypeError {
  const error = new TypeError(message);
  __ntsc_http2_set(error, "code", code);
  return error;
}

export function __ntsc_http2_range_error(code: string, message: string): RangeError {
  const error = new RangeError(message);
  __ntsc_http2_set(error, "code", code);
  return error;
}

/** Node's NghttpError: nghttp2's message for the code (or a custom code's), code ERR_HTTP2_ERROR, errno. */
export class __ntsc_http2_NghttpError extends Error {
  code: string;
  errno: number;
  constructor(integerCode: number, customErrorCode?: string) {
    super(customErrorCode !== undefined ? __ntsc_http2_custom_message(customErrorCode) : __ntsc_http2_error_string(integerCode));
    this.code = customErrorCode !== undefined ? customErrorCode : "ERR_HTTP2_ERROR";
    this.errno = integerCode;
  }
  toString(): string {
    return this.name + " [" + this.code + "]: " + this.message;
  }
}

function __ntsc_http2_custom_message(code: string): string {
  if (code === "ERR_HTTP2_TOO_MANY_INVALID_FRAMES") return "Too many invalid HTTP/2 frames";
  return code;
}

/** ERR_HTTP2_STREAM_CANCEL: the pending stream canceled, with the cause's message. */
export function __ntsc_http2_stream_cancel(cause: unknown): Error {
  let message = "The pending stream has been canceled";
  const error = __ntsc_http2_error("ERR_HTTP2_STREAM_CANCEL", message);
  if (cause !== undefined && cause !== null) {
    __ntsc_http2_set(error, "cause", cause);
    const text = __ntsc_http2_get(cause, "message");
    if (typeof text === "string") {
      message += " (caused by: " + text + ")";
      error.message = message;
    }
  }
  return error;
}

export function __ntsc_http2_invalid_setting(name: string, actual: unknown, min?: number, max?: number): Error {
  const message = "Invalid value for setting \"" + name + "\": " + __ntsc_http2_text(actual);
  const error = min !== undefined ? __ntsc_http2_range_error("ERR_HTTP2_INVALID_SETTING_VALUE", message) : __ntsc_http2_type_error("ERR_HTTP2_INVALID_SETTING_VALUE", message);
  __ntsc_http2_set(error, "actual", actual);
  if (min !== undefined) {
    __ntsc_http2_set(error, "min", min);
    __ntsc_http2_set(error, "max", max);
  }
  return error;
}

/** `${value}` of Node. */
export function __ntsc_http2_text(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const items = value as unknown[];
    let out = "";
    let index = 0;
    while (index < items.length) {
      if (index > 0) out += ",";
      const item = items[index];
      if (item !== null && item !== undefined) out += __ntsc_http2_text(item);
      index += 1;
    }
    return out;
  }
  if (value !== null && typeof value === "object") return "[object Object]";
  return "" + value;
}

// --- validators --------------------------------------------------------------------------

export function __ntsc_http2_is_object(value: unknown): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** assertIsObject: undefined passes; anything else must be a non-array object. */
export function __ntsc_http2_assert_object(value: unknown, name: string, types?: string): void {
  if (value !== undefined && !__ntsc_http2_is_object(value)) {
    throw __ntsc_errors_invalid_arg_type(name, __ntsc_http2_expected(types === undefined ? "Object" : types), value);
  }
}

export function __ntsc_http2_assert_array(value: unknown, name: string): void {
  if (value !== undefined && !Array.isArray(value)) {
    throw __ntsc_errors_invalid_arg_type(name, __ntsc_http2_expected("Array"), value);
  }
}

/**
 * Node's ERR_INVALID_ARG_TYPE wording of an expected-types list (internal/errors.js): the names in `kTypes`
 * (string, function, number, object, boolean, bigint, symbol, and the capitalised `Function`/`Object`) become
 * "of type x"; any other name is a class ("an instance of X"). When classes are listed too, `object` joins the
 * classes (as "Object", last) so "string,Object,URL" reads "of type string or an instance of URL or Object".
 */
export function __ntsc_http2_expected(types: string): string {
  const parts = types.split(",");
  const kinds: string[] = [];
  const instances: string[] = [];
  let index = 0;
  while (index < parts.length) {
    const part = parts[index]!;
    const lower = part.toLowerCase();
    const isKType = part === "Function" || part === "Object" || part === lower &&
      (lower === "string" || lower === "number" || lower === "boolean" || lower === "function" || lower === "object" || lower === "bigint" || lower === "symbol");
    if (isKType) kinds.push(lower);
    else instances.push(part);
    index += 1;
  }
  if (instances.length > 0 && kinds.indexOf("object") >= 0) {
    kinds.splice(kinds.indexOf("object"), 1);
    instances.push("Object");
  }
  let out = "";
  if (kinds.length > 0) out = (kinds.length > 1 ? "one of type " : "of type ") + __ntsc_http2_or(kinds);
  if (instances.length > 0) {
    if (out.byteLength > 0) out += " or ";
    out += "an instance of " + __ntsc_http2_or(instances);
  }
  return out;
}

function __ntsc_http2_or(items: string[]): string {
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return items[0]! + " or " + items[1]!;
  let out = "";
  let index = 0;
  while (index < items.length - 1) {
    out += items[index]! + ", ";
    index += 1;
  }
  return out + "or " + items[items.length - 1]!;
}

export function __ntsc_http2_assert_range(name: string, value: unknown, min: number, max: number): void {
  if (value !== undefined && (typeof value !== "number" || value < min || value > max)) {
    throw __ntsc_http2_invalid_setting(name, value, min, max);
  }
}

// --- header lists --------------------------------------------------------------------------

const __NTSC_HTTP2_SINGLE_VALUE: string[] = [
  ":status", ":method", ":authority", ":scheme", ":path", ":protocol",
  "access-control-allow-credentials", "access-control-max-age", "access-control-request-method", "age",
  "authorization", "content-encoding", "content-language", "content-length", "content-location", "content-md5",
  "content-range", "content-type", "date", "dnt", "etag", "expires", "from", "host", "if-match",
  "if-modified-since", "if-none-match", "if-range", "if-unmodified-since", "last-modified", "location",
  "max-forwards", "proxy-authorization", "range", "referer", "retry-after", "tk", "upgrade-insecure-requests",
  "user-agent", "x-content-type-options",
];

export function __ntsc_http2_is_single_value(name: string): boolean {
  let index = 0;
  while (index < __NTSC_HTTP2_SINGLE_VALUE.length) {
    if (__NTSC_HTTP2_SINGLE_VALUE[index] === name) return true;
    index += 1;
  }
  return false;
}

function __ntsc_http2_includes(items: string[], value: string): boolean {
  let index = 0;
  while (index < items.length) {
    if (items[index] === value) return true;
    index += 1;
  }
  return false;
}

/** kValidPseudoHeaders: the pseudo-headers of RFC 9113 (and :protocol of RFC 8441). */
export const __NTSC_HTTP2_PSEUDO_ANY = 0;
export const __NTSC_HTTP2_PSEUDO_RESPONSE = 1;
export const __NTSC_HTTP2_PSEUDO_TRAILER = 2;

function __ntsc_http2_assert_pseudo(key: string, kind: number): void {
  const valid = kind === __NTSC_HTTP2_PSEUDO_ANY
    ? key === ":status" || key === ":method" || key === ":authority" || key === ":scheme" || key === ":path" || key === ":protocol"
    : kind === __NTSC_HTTP2_PSEUDO_RESPONSE ? key === ":status" : false;
  if (!valid) throw __ntsc_http2_type_error("ERR_HTTP2_INVALID_PSEUDOHEADER", "\"" + key + "\" is an invalid pseudoheader or is used incorrectly");
}

function __ntsc_http2_illegal_connection_header(name: string, value: string): boolean {
  if (name === "connection" || name === "upgrade" || name === "http2-settings" || name === "keep-alive" ||
    name === "proxy-connection" || name === "transfer-encoding") return true;
  return name === "te" && value !== "trailers";
}

/** A header list for the engine: names and values in turn, which are never indexed, and the count. */
export class __ntsc_http2_HeaderList {
  flat: string[];
  never: boolean[];
  count: number;
  constructor() {
    this.flat = [];
    this.never = [];
    this.count = 0;
  }
}

/** The sensitive (never indexed) names of a header object or raw list, lowercased. */
function __ntsc_http2_sensitive_of(source: unknown): string[] {
  const out: string[] = [];
  const list = __ntsc_http2_get(source, "__ntsc_sensitive");
  if (Array.isArray(list)) {
    const items = list as unknown[];
    let index = 0;
    while (index < items.length) {
      out.push(("" + items[index]).toLowerCase());
      index += 1;
    }
  }
  return out;
}

/**
 * Node's buildNgHeaderString over a raw list ([k1, v1, ...]) or a header
 * object: names lowercased, single-value headers checked, pseudo-headers first
 * and checked with `pseudoKind`, names tokens, no HTTP/1 connection headers.
 */
export function __ntsc_http2_build_headers(arrayOrMap: unknown, pseudoKind: number): __ntsc_http2_HeaderList {
  const pseudo = new __ntsc_http2_HeaderList();
  const regular = new __ntsc_http2_HeaderList();
  const singles: string[] = [];
  const neverIndex = __ntsc_http2_sensitive_of(arrayOrMap);
  const process = (rawKey: string, rawValue: unknown): void => {
    const key = rawKey.toLowerCase();
    const single = __ntsc_http2_is_single_value(key);
    let value: unknown = rawValue;
    let isArray = Array.isArray(value);
    if (isArray) {
      const items = value as unknown[];
      if (items.length === 0) return;
      if (items.length === 1) {
        value = __ntsc_http2_text(items[0]);
        isArray = false;
      } else if (single) {
        throw __ntsc_http2_type_error("ERR_HTTP2_HEADER_SINGLE_VALUE", "Header field \"" + key + "\" must only have a single value");
      }
    } else {
      value = __ntsc_http2_text(value);
    }
    if (single) {
      if (__ntsc_http2_includes(singles, key)) {
        throw __ntsc_http2_type_error("ERR_HTTP2_HEADER_SINGLE_VALUE", "Header field \"" + key + "\" must only have a single value");
      }
      singles.push(key);
    }
    const never = __ntsc_http2_includes(neverIndex, key);
    if (key.byteSlice(0, 1) === ":") {
      __ntsc_http2_assert_pseudo(key, pseudoKind);
      pseudo.flat.push(key);
      pseudo.flat.push(value as string);
      pseudo.never.push(never);
      pseudo.count += 1;
      return;
    }
    if (!__ntsc_http_is_token(key)) {
      throw __ntsc_http2_type_error("ERR_INVALID_HTTP_TOKEN", "Header name must be a valid HTTP token [\"" + key + "\"]");
    }
    if (__ntsc_http2_illegal_connection_header(key, isArray ? "" : value as string)) {
      throw __ntsc_http2_type_error("ERR_HTTP2_INVALID_CONNECTION_HEADERS", "HTTP/1 Connection specific headers are forbidden: \"" + key + "\"");
    }
    if (isArray) {
      const items = value as unknown[];
      let index = 0;
      while (index < items.length) {
        regular.flat.push(key);
        regular.flat.push(__ntsc_http2_text(items[index]));
        regular.never.push(never);
        index += 1;
      }
      regular.count += items.length;
      return;
    }
    regular.flat.push(key);
    regular.flat.push(value as string);
    regular.never.push(never);
    regular.count += 1;
  };
  if (Array.isArray(arrayOrMap)) {
    const items = arrayOrMap as unknown[];
    let index = 0;
    while (index < items.length) {
      const key = items[index];
      const value = items[index + 1];
      index += 2;
      if (value === undefined || key === "") continue;
      process(__ntsc_http2_text(key), value);
    }
  } else {
    const keys = __ntsc_json_object_keys_api(arrayOrMap);
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      index += 1;
      if (key === "__ntsc_sensitive") continue;
      const value = __ntsc_http2_get(arrayOrMap, key);
      if (value === undefined || key === "") continue;
      process(key, value);
    }
  }
  let index = 0;
  while (index < regular.never.length) {
    pseudo.flat.push(regular.flat[index * 2]!);
    pseudo.flat.push(regular.flat[index * 2 + 1]!);
    pseudo.never.push(regular.never[index]!);
    index += 1;
  }
  pseudo.count += regular.count;
  return pseudo;
}

/** A copy of a header object (ObjectAssign({ __proto__: null }, headers)). */
export function __ntsc_http2_copy_headers(headers: unknown): __NtscHttp2Headers {
  const out: __NtscHttp2Headers = {};
  if (headers === undefined || headers === null) return out;
  const keys = __ntsc_json_object_keys_api(headers);
  let index = 0;
  while (index < keys.length) {
    const key = keys[index]!;
    out[key] = __ntsc_http2_get(headers, key);
    index += 1;
  }
  return out;
}

/**
 * Node's toHeaderObject: a received list as an object. :status is a number,
 * set-cookie an array, a repeated cookie joined with "; ", another repeated
 * header (not single-value) joined with ", ".
 */
export function __ntsc_http2_header_object(flat: string[], sensitive: string[]): __NtscHttp2Headers {
  const obj: __NtscHttp2Headers = {};
  let index = 0;
  while (index + 1 < flat.length) {
    const name = flat[index]!;
    let value: unknown = flat[index + 1]!;
    index += 2;
    if (name === ":status") value = Number(value as string) | 0;
    const existing = obj[name];
    if (existing === undefined) {
      obj[name] = name === "set-cookie" ? [value] : value;
    } else if (!__ntsc_http2_is_single_value(name)) {
      if (name === "cookie") obj[name] = __ntsc_http2_text(existing) + "; " + __ntsc_http2_text(value);
      else if (name === "set-cookie") (existing as unknown[]).push(value);
      else obj[name] = __ntsc_http2_text(existing) + ", " + __ntsc_http2_text(value);
    }
  }
  return obj;
}

/** getAuthority: :authority, else host. */
export function __ntsc_http2_authority_of(headers: unknown): unknown {
  const authority = __ntsc_http2_get(headers, ":authority");
  if (authority !== undefined) return authority;
  return __ntsc_http2_get(headers, "host");
}

/** isPayloadMeaningless: DELETE, GET and HEAD end the request at once by default. */
export function __ntsc_http2_payload_meaningless(method: unknown): boolean {
  return method === "DELETE" || method === "GET" || method === "HEAD";
}

// --- settings -------------------------------------------------------------------------------

const __NTSC_HTTP2_MAX_INT = 4294967295;
export const __NTSC_HTTP2_MAX_ADDITIONAL_SETTINGS = 10;

/** Node's validateSettings. */
export function __ntsc_http2_validate_settings(settings: unknown): void {
  if (settings === undefined) return;
  const custom = __ntsc_http2_get(settings, "customSettings");
  __ntsc_http2_assert_object(custom, "customSettings", "Number");
  if (custom !== undefined && custom !== null) {
    const keys = __ntsc_json_object_keys_api(custom);
    if (keys.length > __NTSC_HTTP2_MAX_ADDITIONAL_SETTINGS) {
      throw __ntsc_http2_error("ERR_HTTP2_TOO_MANY_CUSTOM_SETTINGS", "Number of custom settings exceeds MAX_ADDITIONAL_SETTINGS");
    }
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      __ntsc_http2_assert_range("customSettings:id", Number(key), 0, 0xffff);
      __ntsc_http2_assert_range("customSettings:value", Number(__ntsc_http2_get(custom, key)), 0, __NTSC_HTTP2_MAX_INT);
      index += 1;
    }
  }
  __ntsc_http2_assert_range("headerTableSize", __ntsc_http2_get(settings, "headerTableSize"), 0, __NTSC_HTTP2_MAX_INT);
  __ntsc_http2_assert_range("initialWindowSize", __ntsc_http2_get(settings, "initialWindowSize"), 0, 2147483647);
  __ntsc_http2_assert_range("maxFrameSize", __ntsc_http2_get(settings, "maxFrameSize"), 16384, 16777215);
  __ntsc_http2_assert_range("maxConcurrentStreams", __ntsc_http2_get(settings, "maxConcurrentStreams"), 0, __NTSC_HTTP2_MAX_INT);
  __ntsc_http2_assert_range("maxHeaderListSize", __ntsc_http2_get(settings, "maxHeaderListSize"), 0, __NTSC_HTTP2_MAX_INT);
  __ntsc_http2_assert_range("maxHeaderSize", __ntsc_http2_get(settings, "maxHeaderSize"), 0, __NTSC_HTTP2_MAX_INT);
  const push = __ntsc_http2_get(settings, "enablePush");
  if (push !== undefined && typeof push !== "boolean") throw __ntsc_http2_invalid_setting("enablePush", push);
  const connect = __ntsc_http2_get(settings, "enableConnectProtocol");
  if (connect !== undefined && typeof connect !== "boolean") throw __ntsc_http2_invalid_setting("enableConnectProtocol", connect);
}

/**
 * Node's updateSettingsBuffer + Http2Settings::Init: the SETTINGS entries
 * (identifier, value pairs) of a settings object, in nghttp2's order.
 */
export function __ntsc_http2_settings_entries(settings: unknown): number[] {
  const out: number[] = [];
  const add = (id: number, value: unknown): void => {
    if (typeof value !== "number") return;
    out.push(id);
    out.push(value);
  };
  add(1, __ntsc_http2_get(settings, "headerTableSize"));
  const push = __ntsc_http2_get(settings, "enablePush");
  if (typeof push === "boolean") { out.push(2); out.push(push ? 1 : 0); }
  add(4, __ntsc_http2_get(settings, "initialWindowSize"));
  add(5, __ntsc_http2_get(settings, "maxFrameSize"));
  add(3, __ntsc_http2_get(settings, "maxConcurrentStreams"));
  // maxHeaderListSize wins over its alias maxHeaderSize.
  const list = __ntsc_http2_get(settings, "maxHeaderListSize");
  add(6, typeof list === "number" ? list : __ntsc_http2_get(settings, "maxHeaderSize"));
  const connect = __ntsc_http2_get(settings, "enableConnectProtocol");
  if (typeof connect === "boolean") { out.push(8); out.push(connect ? 1 : 0); }
  const custom = __ntsc_http2_get(settings, "customSettings");
  if (custom !== undefined && custom !== null && typeof custom === "object") {
    const keys = __ntsc_json_object_keys_api(custom);
    let index = 0;
    while (index < keys.length) {
      const id = Number(keys[index]!);
      const value = __ntsc_http2_get(custom, keys[index]!);
      index += 1;
      if (typeof value !== "number") continue;
      // A standard identifier given as custom is ignored.
      if (id >= 1 && id <= 8 && id !== 7) continue;
      out.push(id);
      out.push(value);
    }
  }
  return out;
}

/** getSettings: the object of an engine's settings. */
export function __ntsc_http2_settings_object(settings: Http2EngineSettings, withCustom: boolean): __NtscHttp2Headers {
  const out: __NtscHttp2Headers = {
    headerTableSize: settings.headerTableSize,
    enablePush: settings.enablePush !== 0,
    initialWindowSize: settings.initialWindowSize,
    maxFrameSize: settings.maxFrameSize,
    maxConcurrentStreams: settings.maxConcurrentStreams,
    maxHeaderListSize: settings.maxHeaderListSize,
    maxHeaderSize: settings.maxHeaderListSize,
    enableConnectProtocol: settings.enableConnectProtocol !== 0,
  };
  if (withCustom && settings.custom.length > 0) {
    const custom: __NtscHttp2Headers = {};
    let index = 0;
    while (index + 1 < settings.custom.length) {
      custom["" + settings.custom[index]!] = settings.custom[index + 1]!;
      index += 2;
    }
    out["customSettings"] = custom;
  }
  return out;
}

/** getDefaultSettings. */
export function __ntsc_http2_getDefaultSettings(): __NtscHttp2Headers {
  return {
    headerTableSize: 4096,
    enablePush: true,
    initialWindowSize: 65535,
    maxFrameSize: 16384,
    maxConcurrentStreams: 4294967295,
    maxHeaderListSize: 65535,
    maxHeaderSize: 65535,
    enableConnectProtocol: false,
  };
}

/** getPackedSettings: the SETTINGS payload of a settings object, as a Buffer. */
export function __ntsc_http2_getPackedSettings(settings?: unknown): __ntsc_buffer_Buffer {
  __ntsc_http2_assert_object(settings, "settings");
  __ntsc_http2_validate_settings(settings);
  const entries = __ntsc_http2_settings_entries(settings === undefined ? {} : settings);
  const out = new __ntsc_buffer_Buffer(entries.length * 3);
  let index = 0;
  while (index + 1 < entries.length) {
    const id = entries[index]!;
    const value = entries[index + 1]!;
    const at = index * 3;
    out[at] = Math.floor(id / 256) % 256;
    out[at + 1] = id % 256;
    out[at + 2] = Math.floor(value / 16777216) % 256;
    out[at + 3] = Math.floor(value / 65536) % 256;
    out[at + 4] = Math.floor(value / 256) % 256;
    out[at + 5] = value % 256;
    index += 2;
  }
  return out;
}

/** getUnpackedSettings: a SETTINGS payload (Buffer or TypedArray) as a settings object. */
export function __ntsc_http2_getUnpackedSettings(buf: unknown, options?: unknown): __NtscHttp2Headers {
  if (!(buf instanceof Uint8Array)) {
    throw __ntsc_errors_invalid_arg_type("buf", "an instance of Buffer or TypedArray", buf);
  }
  const bytes = buf as Uint8Array;
  if (bytes.length % 6 !== 0) {
    throw __ntsc_http2_range_error("ERR_HTTP2_INVALID_PACKED_SETTINGS_LENGTH", "Packed settings length must be a multiple of six");
  }
  const settings: __NtscHttp2Headers = {};
  let offset = 0;
  while (offset < bytes.length) {
    const id = bytes[offset]! * 256 + bytes[offset + 1]!;
    const value = bytes[offset + 2]! * 16777216 + bytes[offset + 3]! * 65536 + bytes[offset + 4]! * 256 + bytes[offset + 5]!;
    offset += 6;
    if (id === 1) settings["headerTableSize"] = value;
    else if (id === 2) settings["enablePush"] = value !== 0;
    else if (id === 3) settings["maxConcurrentStreams"] = value;
    else if (id === 4) settings["initialWindowSize"] = value;
    else if (id === 5) settings["maxFrameSize"] = value;
    else if (id === 6) { settings["maxHeaderListSize"] = value; settings["maxHeaderSize"] = value; }
    else if (id === 8) settings["enableConnectProtocol"] = value !== 0;
    else {
      let custom = settings["customSettings"] as __NtscHttp2Headers | undefined;
      if (custom === undefined) {
        custom = {};
        settings["customSettings"] = custom;
      }
      custom["" + id] = value;
    }
  }
  if (options !== undefined && options !== null && __ntsc_http2_get(options, "validate") === true) __ntsc_http2_validate_settings(settings);
  return settings;
}

