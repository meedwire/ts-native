/** Headers of the Fetch standard: names in lower case, in order of name when read. */
import "native:string";
import { __ntsc_array_is_array, __ntsc_array_push_native, __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_web_is_token } from "./token.ts";

/** Anybody writes. */
export const __NTSC_WEB_GUARD_NONE = 0;
/** Of a Request: the names that frame the message belong to the system's client. */
export const __NTSC_WEB_GUARD_REQUEST = 1;
/** Of an answer of the network. */
export const __NTSC_WEB_GUARD_IMMUTABLE = 2;

const __NTSC_WEB_FRAMING = "|accept-encoding|connection|content-length|expect|host|keep-alive|te|trailer|transfer-encoding|upgrade|via|";

function __ntsc_web_header_name(name: unknown, what: string): string {
  const text = "" + name;
  if (!__ntsc_web_is_token(text)) throw new TypeError("Headers." + what + ": " + text + " is an invalid header name.");
  return text.toLowerCase();
}

/** The value without the white space around it; NUL, CR and LF inside are an error. */
function __ntsc_web_header_value(value: unknown, what: string): string {
  const text = "" + value;
  let start = 0;
  let end = text.byteLength;
  while (start < end && __ntsc_web_is_space(text.byteAt(start))) start += 1;
  while (end > start && __ntsc_web_is_space(text.byteAt(end - 1))) end -= 1;
  const clean = text.byteSlice(start, end);
  let index = 0;
  while (index < clean.byteLength) {
    const code = clean.byteAt(index);
    if (code === 0 || code === 10 || code === 13) throw new TypeError("Headers." + what + ": " + clean + " is an invalid header value.");
    index += 1;
  }
  return clean;
}

function __ntsc_web_is_space(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13;
}

export class __ntsc_web_Headers {
  /** One entry for each append, in order; names in lower case. */
  __ntsc_names: string[];
  __ntsc_values: string[];
  __ntsc_guard: number;

  constructor(init?: unknown) {
    this.__ntsc_names = [];
    this.__ntsc_values = [];
    this.__ntsc_guard = __NTSC_WEB_GUARD_NONE;
    if (init !== undefined) this.__ntsc_fill(init);
  }

  __ntsc_fill(init: unknown): void {
    if (init instanceof __ntsc_web_Headers) {
      let index = 0;
      while (index < init.__ntsc_names.length) {
        this.append(init.__ntsc_names[index]!, init.__ntsc_values[index]!);
        index += 1;
      }
      return;
    }
    if (__ntsc_array_is_array(init)) {
      let index = 0;
      while (index < init.length) {
        const pair = init[index];
        if (!__ntsc_array_is_array(pair) || pair.length !== 2) {
          throw new TypeError("Headers constructor: expected name/value pair to be length 2, found " + (__ntsc_array_is_array(pair) ? pair.length : 0) + ".");
        }
        this.append(pair[0], pair[1]);
        index += 1;
      }
      return;
    }
    if (init === null || typeof init !== "object") {
      throw new TypeError("Headers constructor: init was given by " + (init === null ? "null" : typeof init) + ", which is not a list of headers.");
    }
    const keys = __ntsc_json_object_keys_api(init);
    let index = 0;
    while (index < keys.length) {
      this.append(keys[index]!, __ntsc_json_plain_get_property_api<unknown>(init, keys[index]!));
      index += 1;
    }
  }

  /** false: the standard says to ignore the write without a word. */
  __ntsc_writable(name: string): boolean {
    if (this.__ntsc_guard === __NTSC_WEB_GUARD_IMMUTABLE) throw new TypeError("immutable");
    return this.__ntsc_guard !== __NTSC_WEB_GUARD_REQUEST || __NTSC_WEB_FRAMING.byteIndexOf("|" + name + "|") < 0;
  }

  append(name: unknown, value: unknown): void {
    const key = __ntsc_web_header_name(name, "append");
    const text = __ntsc_web_header_value(value, "append");
    if (!this.__ntsc_writable(key)) return;
    __ntsc_array_push_native(this.__ntsc_names, key);
    __ntsc_array_push_native(this.__ntsc_values, text);
  }

  delete(name: unknown): void {
    const key = __ntsc_web_header_name(name, "delete");
    if (this.__ntsc_writable(key)) this.__ntsc_drop(key);
  }

  __ntsc_drop(key: string): void {
    const names: string[] = [];
    const values: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] !== key) {
        __ntsc_array_push_native(names, this.__ntsc_names[index]!);
        __ntsc_array_push_native(values, this.__ntsc_values[index]!);
      }
      index += 1;
    }
    this.__ntsc_names = names;
    this.__ntsc_values = values;
  }

  get(name: unknown): string | null {
    return this.__ntsc_get(__ntsc_web_header_name(name, "get"));
  }

  __ntsc_get(key: string): string | null {
    let found: string | null = null;
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === key) {
        const value = this.__ntsc_values[index]!;
        found = found === null ? value : found + (key === "cookie" ? "; " : ", ") + value;
      }
      index += 1;
    }
    return found;
  }

  getSetCookie(): string[] {
    const cookies: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === "set-cookie") __ntsc_array_push_native(cookies, this.__ntsc_values[index]!);
      index += 1;
    }
    return cookies;
  }

  has(name: unknown): boolean {
    return this.__ntsc_get(__ntsc_web_header_name(name, "has")) !== null;
  }

  /** The value stays where the first one of the name was; the others go. */
  set(name: unknown, value: unknown): void {
    const key = __ntsc_web_header_name(name, "set");
    const text = __ntsc_web_header_value(value, "set");
    if (!this.__ntsc_writable(key)) return;
    this.__ntsc_drop(key);
    __ntsc_array_push_native(this.__ntsc_names, key);
    __ntsc_array_push_native(this.__ntsc_values, text);
  }

  /** Name and value, by name; a name with many values is one entry, except set-cookie. */
  entries(): [string, string][] {
    const names: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      const name = this.__ntsc_names[index]!;
      let at = names.length;
      let known = false;
      while (at > 0 && !known && name <= names[at - 1]!) {
        known = names[at - 1] === name;
        at -= 1;
      }
      if (!known) {
        __ntsc_array_push_native(names, name);
        let last = names.length - 1;
        while (last > at) {
          names[last] = names[last - 1]!;
          last -= 1;
        }
        names[at] = name;
      }
      index += 1;
    }
    const entries: [string, string][] = [];
    index = 0;
    while (index < names.length) {
      const name = names[index]!;
      if (name === "set-cookie") {
        const cookies = this.getSetCookie();
        let at = 0;
        while (at < cookies.length) {
          __ntsc_array_push_native(entries, [name, cookies[at]!]);
          at += 1;
        }
      } else {
        __ntsc_array_push_native(entries, [name, this.__ntsc_get(name) ?? ""]);
      }
      index += 1;
    }
    return entries;
  }

  keys(): string[] {
    return this.__ntsc_side(0);
  }

  values(): string[] {
    return this.__ntsc_side(1);
  }

  __ntsc_side(side: number): string[] {
    const entries = this.entries();
    const out: string[] = [];
    let index = 0;
    while (index < entries.length) {
      const entry = entries[index]!;
      __ntsc_array_push_native(out, side === 0 ? entry[0] : entry[1]);
      index += 1;
    }
    return out;
  }

  forEach(callback: (value: string, name: string, headers: __ntsc_web_Headers) => void): void {
    const entries = this.entries();
    let index = 0;
    while (index < entries.length) {
      const entry = entries[index]!;
      callback(entry[1], entry[0], this);
      index += 1;
    }
  }
}
