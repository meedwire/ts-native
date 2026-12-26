/** FormData of the XMLHttpRequest standard, and its two forms on the wire: multipart/form-data and urlencoded. */
import "native:string";
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { __ntsc_url_URLSearchParams } from "native:url";
import { __ntsc_web_Blob, __ntsc_web_File } from "./blob.ts";
import { __ntsc_web_decode, __ntsc_web_Source } from "./source.ts";
import type { __NtscWebExtracted } from "./source.ts";

type __NtscWebField = string | __ntsc_web_File;

export class __ntsc_web_FormData {
  __ntsc_names: string[];
  __ntsc_values: __NtscWebField[];

  constructor() {
    this.__ntsc_names = [];
    this.__ntsc_values = [];
  }

  /** A field's value: a Blob becomes a File called "blob", or `filename`. */
  __ntsc_field(value: unknown, filename: string | undefined): __NtscWebField {
    if (!(value instanceof __ntsc_web_Blob)) return __ntsc_string_well_formed_utf8("" + value);
    if (value instanceof __ntsc_web_File && filename === undefined) return value;
    const file = new __ntsc_web_File([], filename ?? "blob");
    if (value instanceof __ntsc_web_File) file.__ntsc_modified = value.__ntsc_modified;
    file.__ntsc_bytes = value.__ntsc_bytes;
    file.__ntsc_type = value.__ntsc_type;
    return file;
  }

  append(name: string, value: unknown, filename?: string): void {
    const field = this.__ntsc_field(value, filename);
    __ntsc_array_push_native(this.__ntsc_names, __ntsc_string_well_formed_utf8("" + name));
    __ntsc_array_push_native(this.__ntsc_values, field);
  }

  delete(name: string): void {
    const names: string[] = [];
    const values: __NtscWebField[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] !== name) {
        __ntsc_array_push_native(names, this.__ntsc_names[index]!);
        __ntsc_array_push_native(values, this.__ntsc_values[index]!);
      }
      index += 1;
    }
    this.__ntsc_names = names;
    this.__ntsc_values = values;
  }

  __ntsc_index(name: string): number {
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === name) return index;
      index += 1;
    }
    return -1;
  }

  get(name: string): __NtscWebField | null {
    const index = this.__ntsc_index(name);
    return index < 0 ? null : this.__ntsc_values[index]!;
  }

  getAll(name: string): __NtscWebField[] {
    const all: __NtscWebField[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (this.__ntsc_names[index] === name) __ntsc_array_push_native(all, this.__ntsc_values[index]!);
      index += 1;
    }
    return all;
  }

  has(name: string): boolean { return this.__ntsc_index(name) >= 0; }

  /** In the place of the first field of that name; the others go. */
  set(name: string, value: unknown, filename?: string): void {
    const at = this.__ntsc_index(name);
    if (at < 0) {
      this.append(name, value, filename);
      return;
    }
    const field = this.__ntsc_field(value, filename);
    const names: string[] = [];
    const values: __NtscWebField[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      if (index === at || this.__ntsc_names[index] !== name) {
        __ntsc_array_push_native(names, this.__ntsc_names[index]!);
        __ntsc_array_push_native(values, index === at ? field : this.__ntsc_values[index]!);
      }
      index += 1;
    }
    this.__ntsc_names = names;
    this.__ntsc_values = values;
  }

  forEach(callback: (value: __NtscWebField, name: string, form: __ntsc_web_FormData) => void): void {
    let index = 0;
    while (index < this.__ntsc_names.length) {
      callback(this.__ntsc_values[index]!, this.__ntsc_names[index]!, this);
      index += 1;
    }
  }

  keys(): string[] {
    const keys: string[] = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      __ntsc_array_push_native(keys, this.__ntsc_names[index]!);
      index += 1;
    }
    return keys;
  }

  values(): __NtscWebField[] {
    const values: __NtscWebField[] = [];
    let index = 0;
    while (index < this.__ntsc_values.length) {
      __ntsc_array_push_native(values, this.__ntsc_values[index]!);
      index += 1;
    }
    return values;
  }

  entries(): Array<[string, __NtscWebField]> {
    const entries: Array<[string, __NtscWebField]> = [];
    let index = 0;
    while (index < this.__ntsc_names.length) {
      __ntsc_array_push_native(entries, [this.__ntsc_names[index]!, this.__ntsc_values[index]!]);
      index += 1;
    }
    return entries;
  }
}

/** Every line break as CR LF. */
function __ntsc_web_crlf(text: string): string {
  let out = "";
  let start = 0;
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (code === 13 || code === 10) {
      out += text.byteSlice(start, index) + "\r\n";
      if (code === 13 && index + 1 < text.byteLength && text.byteAt(index + 1) === 10) index += 1;
      start = index + 1;
    }
    index += 1;
  }
  return start === 0 ? text : out + text.byteSlice(start);
}

/** A name inside the quotes of Content-Disposition. */
function __ntsc_web_quoted(text: string): string {
  let out = "";
  let start = 0;
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (code === 34 || code === 13 || code === 10) {
      out += text.byteSlice(start, index) + (code === 34 ? "%22" : code === 13 ? "%0D" : "%0A");
      start = index + 1;
    }
    index += 1;
  }
  return start === 0 ? text : out + text.byteSlice(start);
}

/** A FormData as a body: multipart/form-data. */
export function __ntsc_web_form_extract(value: unknown): __NtscWebExtracted | null {
  if (!(value instanceof __ntsc_web_FormData)) return null;
  let boundary = "----formdata-ntsc-0";
  while (boundary.byteLength < 30) boundary += Math.floor(Math.random() * 10);
  const source = new __ntsc_web_Source();
  let index = 0;
  while (index < value.__ntsc_names.length) {
    const field = value.__ntsc_values[index]!;
    const head = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + __ntsc_web_quoted(__ntsc_web_crlf(value.__ntsc_names[index]!)) + "\"";
    if (typeof field === "string") {
      source.push(head + "\r\n\r\n" + __ntsc_web_crlf(field) + "\r\n");
    } else {
      const type = field.__ntsc_type.byteLength > 0 ? field.__ntsc_type : "application/octet-stream";
      source.push(head + "; filename=\"" + __ntsc_web_quoted(field.__ntsc_name) + "\"\r\nContent-Type: " + type + "\r\n\r\n");
      if (field.__ntsc_bytes.byteLength > 0) source.push(field.__ntsc_bytes);
      source.push("\r\n");
    }
    index += 1;
  }
  source.push("--" + boundary + "--\r\n");
  source.end();
  return { source, type: "multipart/form-data; boundary=" + boundary };
}

/** A parameter of a header value such as `form-data; name="a"`, without its quotes; null when it is not there. */
function __ntsc_web_parameter(header: string, name: string): string | null {
  let at = header.byteIndexOf(";");
  while (at >= 0) {
    at += 1;
    while (at < header.byteLength && header.byteAt(at) === 32) at += 1;
    const equals = header.byteIndexOf("=", at);
    if (equals < 0) return null;
    const key = header.byteSlice(at, equals).trim().toLowerCase();
    let value = "";
    let end = equals + 1;
    if (end < header.byteLength && header.byteAt(end) === 34) {
      const close = header.byteIndexOf("\"", end + 1);
      if (close < 0) return null;
      value = header.byteSlice(end + 1, close);
      end = close + 1;
    } else {
      const semicolon = header.byteIndexOf(";", end);
      value = header.byteSlice(end, semicolon < 0 ? header.byteLength : semicolon).trim();
    }
    if (key === name) return value;
    at = header.byteIndexOf(";", end);
  }
  return null;
}

/** Undoes __ntsc_web_quoted. */
function __ntsc_web_unquoted(text: string): string {
  return __ntsc_web_decode(text.split("%0A").join("\n").split("%0D").join("\r").split("%22").join("\""));
}

function __ntsc_web_not_form(): TypeError {
  return new TypeError("Failed to parse body as FormData.");
}

function __ntsc_web_multipart(bytes: string, boundary: string): __ntsc_web_FormData {
  const form = new __ntsc_web_FormData();
  const mark = "--" + boundary;
  let at = bytes.byteIndexOf(mark);
  if (at < 0 || (at > 0 && bytes.byteSlice(at - 2, at) !== "\r\n")) throw __ntsc_web_not_form();
  at += mark.byteLength;
  while (true) {
    if (bytes.byteSlice(at, at + 2) === "--") return form;
    if (bytes.byteSlice(at, at + 2) !== "\r\n") throw __ntsc_web_not_form();
    at += 2;
    let name: string | null = null;
    let filename: string | null = null;
    let type = "";
    while (bytes.byteSlice(at, at + 2) !== "\r\n") {
      const end = bytes.byteIndexOf("\r\n", at);
      const colon = bytes.byteIndexOf(":", at);
      if (end < 0 || colon < 0 || colon > end) throw __ntsc_web_not_form();
      const header = bytes.byteSlice(at, colon).trim().toLowerCase();
      const value = bytes.byteSlice(colon + 1, end).trim();
      if (header === "content-disposition") {
        if (!value.toLowerCase().startsWith("form-data")) throw __ntsc_web_not_form();
        name = __ntsc_web_parameter(value, "name");
        filename = __ntsc_web_parameter(value, "filename");
      } else if (header === "content-type") {
        type = value;
      }
      at = end + 2;
    }
    if (name === null) throw __ntsc_web_not_form();
    at += 2;
    const end = bytes.byteIndexOf("\r\n" + mark, at);
    if (end < 0) throw __ntsc_web_not_form();
    const content = bytes.byteSlice(at, end);
    if (filename === null) form.append(__ntsc_web_unquoted(name), __ntsc_web_decode(content));
    else {
      const file = new __ntsc_web_File([], __ntsc_web_unquoted(filename), { type: type.byteLength > 0 ? type : "text/plain" });
      file.__ntsc_bytes = content;
      form.append(__ntsc_web_unquoted(name), file);
    }
    at = end + 2 + mark.byteLength;
  }
}

/** Response.formData() and Request.formData(). */
export function __ntsc_web_form_parse(bytes: string, type: string): unknown {
  const semicolon = type.byteIndexOf(";");
  const essence = (semicolon < 0 ? type : type.byteSlice(0, semicolon)).trim().toLowerCase();
  if (essence === "multipart/form-data") {
    const boundary = __ntsc_web_parameter(type, "boundary");
    if (boundary === null || boundary.byteLength === 0) throw __ntsc_web_not_form();
    return __ntsc_web_multipart(bytes, boundary);
  }
  if (essence !== "application/x-www-form-urlencoded") {
    throw new TypeError("Content-Type was not one of \"multipart/form-data\" or \"application/x-www-form-urlencoded\".");
  }
  const form = new __ntsc_web_FormData();
  const entries = new __ntsc_url_URLSearchParams(__ntsc_web_decode(bytes)).entries();
  let index = 0;
  while (index < entries.length) {
    form.append(entries[index]![0]!, entries[index]![1]!);
    index += 1;
  }
  return form;
}
