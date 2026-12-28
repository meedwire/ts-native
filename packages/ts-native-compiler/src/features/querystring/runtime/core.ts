/**
 * native:querystring core: Node's lib/querystring.js parse/stringify/escape/
 * unescape, the one copy (native:url's legacy `url.parse(text, true)` and
 * `url.format` call it, as Node's url does). No Buffer here: `unescapeBuffer`
 * lives in index.ts, so a program that only uses native:url does not weave
 * native:buffer.
 *
 * Strings are UTF-8 bytes (the ts-native string contract), so the scan works
 * byte by byte; Node scans UTF-16 code units, which gives the same result for
 * ASCII separators and escapes. The unescape fallback keeps a non-ASCII byte as
 * it is where Node's Buffer would keep the low byte of the code unit.
 * Top-level names carry the __ntsc_querystring_ prefix.
 */
import { mem } from "native:mem";
import {
  __ntsc_json_object_keys_api,
  __ntsc_json_plain_get_property_api,
  __ntsc_string_data_address_native,
  __ntsc_string_out_native,
  __ntsc_string_seal_native,
  __ntsc_string_slice_native,
} from "native:ts";
import { __ntsc_string_well_formed_utf8 } from "native:string";

/** querystring.parse's result: a value, or an array of them for a repeated key. */
export type __NtscQuerystringParsed = Record<string, string | string[]>;
type __NtscQuerystringCodec = (text: string, decodeSpaces?: boolean) => string;

/**
 * The module object as the program left it (index.ts sets it): Node reads
 * `QueryString.escape`/`QueryString.unescape` at call time, so a program that
 * assigns them changes parse and stringify. `escape`/`unescape` are the
 * module's own functions, to tell a replacement from them.
 */
export const __ntsc_querystring_state: { module: unknown; escape: unknown; unescape: unknown } = {
  module: null,
  escape: null,
  unescape: null,
};

/** The program's replacement of `escape`/`unescape`, or null for the module's own. */
function __ntsc_querystring_override(name: string): __NtscQuerystringCodec | null {
  const module = __ntsc_querystring_state.module;
  if (module === null) return null;
  const value = __ntsc_json_plain_get_property_api<unknown>(module, name);
  const own = name === "escape" ? __ntsc_querystring_state.escape : __ntsc_querystring_state.unescape;
  if (value === own || typeof value !== "function") return null;
  return value as __NtscQuerystringCodec;
}

function __ntsc_querystring_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

function __ntsc_querystring_hex(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

/**
 * Node's unescapeBuffer as the bytes of a string, UTF-8 or not: `%XX` decoded, an invalid escape kept, `+` a space when
 * asked. The result is no longer than the text, so it is written over one copy of it.
 */
export function __ntsc_querystring_unescape_bytes(given: string, decodeSpaces: boolean): string {
  const text: string = __ntsc_string_out_native(given);
  const length = text.byteLength;
  let index = 0;
  while (index < length) {
    const code = text.byteAt(index);
    if (code === 37 || (code === 43 && decodeSpaces)) break;
    index += 1;
  }
  if (index === length) return text;
  const out: string = __ntsc_string_slice_native(text, 0, length), bytes = __ntsc_string_data_address_native(out);
  let at = index;
  while (index < length) {
    let code = text.byteAt(index);
    index += 1;
    if (code === 43 && decodeSpaces) {
      code = 32;
    } else if (code === 37 && index + 1 < length) {
      const high = __ntsc_querystring_hex(text.byteAt(index)), low = __ntsc_querystring_hex(text.byteAt(index + 1));
      if (high >= 0 && low >= 0) {
        code = high * 16 + low;
        index += 2;
      }
    }
    mem.writeU8(bytes, at, code);
    at += 1;
  }
  return __ntsc_string_seal_native(at === length ? out : __ntsc_string_slice_native(out, 0, at));
}

/** Node's qsUnescape: decodeURIComponent, or the lenient byte decoding (as UTF-8 with U+FFFD) when it throws. */
export function __ntsc_querystring_unescape(text: string, decodeSpaces?: unknown): string {
  try {
    return decodeURIComponent(text);
  } catch (_error) {
    return __ntsc_string_well_formed_utf8(__ntsc_querystring_unescape_bytes(text, !!decodeSpaces));
  }
}

/** Node's qsEscape: encodeURIComponent's unescaped set (A-Z a-z 0-9 - _ . ! ~ * ' ( )). */
export function __ntsc_querystring_escape(value: unknown): string {
  return encodeURIComponent(typeof value === "string" ? value : "" + value);
}

function __ntsc_querystring_finite(value: number): boolean {
  return value === value && value !== Infinity && value !== -Infinity;
}

/** stringifyPrimitive: strings, finite numbers and booleans; anything else is ''. */
function __ntsc_querystring_primitive(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && __ntsc_querystring_finite(value)) return "" + value;
  if (typeof value === "boolean") return value ? "true" : "false";
  return "";
}

/** encodeStringified (the module's escape) or encodeStringifiedCustom (a replacement). */
function __ntsc_querystring_convert(value: unknown, custom: __NtscQuerystringCodec | null): string {
  if (custom !== null) return custom(__ntsc_querystring_primitive(value));
  if (typeof value === "string") return value.byteLength > 0 ? __ntsc_querystring_escape(value) : "";
  if (typeof value === "number" && __ntsc_querystring_finite(value)) {
    // 1e21 and above print with an exponent, whose '+' needs escaping.
    return (value < 0 ? -value : value) < 1e21 ? "" + value : __ntsc_querystring_escape("" + value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  return "";
}

/** Node's querystring.stringify(obj, sep = '&', eq = '=', { encodeURIComponent }). */
export function __ntsc_querystring_stringify(obj?: unknown, sepArg?: unknown, eqArg?: unknown, options?: unknown): string {
  const sep = sepArg ? "" + sepArg : "&";
  const eq = eqArg ? "" + eqArg : "=";
  let custom = __ntsc_querystring_override("escape");
  const encoder = __ntsc_querystring_option(options, "encodeURIComponent");
  if (typeof encoder === "function") custom = encoder === __ntsc_querystring_state.escape ? null : encoder as __NtscQuerystringCodec;
  if (obj === null || obj === undefined || typeof obj !== "object") return "";
  const keys = __ntsc_json_object_keys_api(obj);
  let fields = "";
  let index = 0;
  while (index < keys.length) {
    const key = keys[index]!;
    const value = __ntsc_json_plain_get_property_api<unknown>(obj, key);
    const prefix = __ntsc_querystring_convert(key, custom) + eq;
    index += 1;
    if (Array.isArray(value)) {
      const items = value as unknown[];
      if (items.length === 0) continue;
      if (fields.byteLength > 0) fields = fields + sep;
      let item = 0;
      while (item < items.length) {
        if (item > 0) fields = fields + sep;
        fields = fields + prefix + __ntsc_querystring_convert(items[item], custom);
        item += 1;
      }
    } else {
      if (fields.byteLength > 0) fields = fields + sep;
      fields = fields + prefix + __ntsc_querystring_convert(value, custom);
    }
  }
  return fields;
}

function __ntsc_querystring_char_codes(text: string): number[] {
  const codes: number[] = [];
  let index = 0;
  while (index < text.byteLength) {
    codes.push(text.byteAt(index));
    index += 1;
  }
  return codes;
}

/** decodeStr: the decoder, or the module's unescape(s, true) when it throws. */
function __ntsc_querystring_decode(text: string, decoder: __NtscQuerystringCodec | null): string {
  if (decoder === null) return __ntsc_querystring_unescape(text);
  try {
    return decoder(text);
  } catch (_error) {
    const unescape = __ntsc_querystring_override("unescape");
    return unescape !== null ? unescape(text, true) : __ntsc_querystring_unescape(text, true);
  }
}

function __ntsc_querystring_add(
  obj: __NtscQuerystringParsed,
  keyText: string,
  valueText: string,
  keyEncoded: boolean,
  valueEncoded: boolean,
  decoder: __NtscQuerystringCodec | null,
): void {
  const key = keyText.byteLength > 0 && keyEncoded ? __ntsc_querystring_decode(keyText, decoder) : keyText;
  const value = valueText.byteLength > 0 && valueEncoded ? __ntsc_querystring_decode(valueText, decoder) : valueText;
  const current = obj[key];
  if (current === undefined) obj[key] = value;
  else if (typeof current === "string") obj[key] = [current, value];
  else current.push(value);
}

function __ntsc_querystring_is_hex(code: number): boolean {
  return __ntsc_querystring_hex(code) >= 0;
}

/** Node's querystring.parse(str, sep = '&', eq = '=', { maxKeys = 1000, decodeURIComponent }). */
export function __ntsc_querystring_parse(qs?: unknown, sepArg?: unknown, eqArg?: unknown, options?: unknown): __NtscQuerystringParsed {
  const obj: __NtscQuerystringParsed = {};
  if (typeof qs !== "string" || qs.byteLength === 0) return obj;
  const sepCodes = !sepArg ? [38] : __ntsc_querystring_char_codes("" + sepArg);
  const eqCodes = !eqArg ? [61] : __ntsc_querystring_char_codes("" + eqArg);
  const sepLen = sepCodes.length;
  const eqLen = eqCodes.length;

  // -1 is "no limit": pairs only counts down to 0.
  let pairs = 1000;
  const maxKeys = __ntsc_querystring_option(options, "maxKeys");
  if (typeof maxKeys === "number") pairs = maxKeys > 0 ? maxKeys : -1;

  let decoder = __ntsc_querystring_override("unescape");
  const optionDecoder = __ntsc_querystring_option(options, "decodeURIComponent");
  // The module's own unescape as the option is the default decoding.
  if (typeof optionDecoder === "function") {
    decoder = optionDecoder === __ntsc_querystring_state.unescape ? null : optionDecoder as __NtscQuerystringCodec;
  }
  const customDecode = decoder !== null;

  let lastPos = 0;
  let sepIdx = 0;
  let eqIdx = 0;
  let key = "";
  let value = "";
  let keyEncoded = customDecode;
  let valEncoded = customDecode;
  const plusChar = customDecode ? "%20" : " ";
  let encodeCheck = 0;
  let index = 0;
  while (index < qs.byteLength) {
    const code = qs.byteAt(index);
    const i = index;
    index += 1;

    // The key/value pair separator (e.g. '&').
    if (code === sepCodes[sepIdx]) {
      sepIdx += 1;
      if (sepIdx === sepLen) {
        const end = i - sepIdx + 1;
        if (eqIdx < eqLen) {
          // No (entire) key/value separator: the substring is part of the key.
          if (lastPos < end) {
            key = key + qs.byteSlice(lastPos, end);
          } else if (key.byteLength === 0) {
            // An empty substring between separators.
            pairs -= 1;
            if (pairs === 0) return obj;
            lastPos = i + 1;
            sepIdx = 0;
            eqIdx = 0;
            continue;
          }
        } else if (lastPos < end) {
          value = value + qs.byteSlice(lastPos, end);
        }
        __ntsc_querystring_add(obj, key, value, keyEncoded, valEncoded, decoder);
        pairs -= 1;
        if (pairs === 0) return obj;
        keyEncoded = customDecode;
        valEncoded = customDecode;
        key = "";
        value = "";
        encodeCheck = 0;
        lastPos = i + 1;
        sepIdx = 0;
        eqIdx = 0;
      }
      continue;
    }
    sepIdx = 0;
    // The key/value separator (e.g. '='), until it is found.
    if (eqIdx < eqLen) {
      if (code === eqCodes[eqIdx]) {
        eqIdx += 1;
        if (eqIdx === eqLen) {
          const end = i - eqIdx + 1;
          if (lastPos < end) key = key + qs.byteSlice(lastPos, end);
          encodeCheck = 0;
          lastPos = i + 1;
        }
        continue;
      }
      eqIdx = 0;
      if (!keyEncoded) {
        // One valid %XX is enough to decode the key.
        if (code === 37) {
          encodeCheck = 1;
          continue;
        } else if (encodeCheck > 0) {
          if (__ntsc_querystring_is_hex(code)) {
            encodeCheck += 1;
            if (encodeCheck === 3) keyEncoded = true;
            continue;
          }
          encodeCheck = 0;
        }
      }
      if (code === 43) {
        if (lastPos < i) key = key + qs.byteSlice(lastPos, i);
        key = key + plusChar;
        lastPos = i + 1;
        continue;
      }
    }
    if (code === 43) {
      if (lastPos < i) value = value + qs.byteSlice(lastPos, i);
      value = value + plusChar;
      lastPos = i + 1;
    } else if (!valEncoded) {
      // One valid %XX is enough to decode the value.
      if (code === 37) {
        encodeCheck = 1;
      } else if (encodeCheck > 0) {
        if (__ntsc_querystring_is_hex(code)) {
          encodeCheck += 1;
          if (encodeCheck === 3) valEncoded = true;
        } else {
          encodeCheck = 0;
        }
      }
    }
  }

  // The leftover key or value.
  if (lastPos < qs.byteLength) {
    if (eqIdx < eqLen) key = key + qs.byteSlice(lastPos);
    else if (sepIdx < sepLen) value = value + qs.byteSlice(lastPos);
  } else if (eqIdx === 0 && key.byteLength === 0) {
    // Ended on an empty substring.
    return obj;
  }
  __ntsc_querystring_add(obj, key, value, keyEncoded, valEncoded, decoder);
  return obj;
}
