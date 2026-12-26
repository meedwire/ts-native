/** Blob and File of the File API: bytes that do not change, with a type. */
import "native:string";
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api, __ntsc_string_byte_length_native, __ntsc_string_data_address_native } from "native:ts";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_web_address, __ntsc_web_decode, __ntsc_web_join, __ntsc_web_source_of, __ntsc_web_Source, __ntsc_web_to_view, __ntsc_web_view_bytes } from "./source.ts";
import type { __NtscWebExtracted } from "./source.ts";

const __ntsc_web_now = foreign.lib("c").fn<() => usize>("ntsc_web_now");

// Weak hook of stream.ts (features/web/index.ts).
function __ntsc_web_hook_blob_stream(_source: __ntsc_web_Source): unknown { return null; }

/** The type in lower case, or "" when it has something that is not printable ASCII. */
function __ntsc_web_blob_type(value: unknown): string {
  if (value === undefined) return "";
  const type = "" + value;
  let index = 0;
  while (index < type.byteLength) {
    const code = type.byteAt(index);
    if (code < 32 || code > 126) return "";
    index += 1;
  }
  return type.toLowerCase();
}

/** Blob.slice's positions: a negative one counts from the end. */
function __ntsc_web_blob_position(value: number | undefined, otherwise: number, size: number): number {
  if (value === undefined) return otherwise;
  const whole = value !== value ? 0 : Math.trunc(value);
  return whole < 0 ? Math.max(size + whole, 0) : Math.min(whole, size);
}

export class __ntsc_web_Blob {
  __ntsc_bytes: string;
  __ntsc_type: string;

  constructor(parts?: unknown[], options?: unknown) {
    const chunks: string[] = [];
    let index = 0;
    const count = parts === undefined ? 0 : parts.length;
    while (index < count) {
      const part = parts![index];
      if (part instanceof __ntsc_web_Blob) __ntsc_array_push_native(chunks, part.__ntsc_bytes);
      else if (part instanceof ArrayBuffer) __ntsc_array_push_native(chunks, __ntsc_web_view_bytes(part));
      else if (ArrayBuffer.isView(part)) __ntsc_array_push_native(chunks, __ntsc_web_view_bytes(part));
      else __ntsc_array_push_native(chunks, __ntsc_string_well_formed_utf8("" + part));
      index += 1;
    }
    this.__ntsc_bytes = __ntsc_web_join(chunks);
    this.__ntsc_type = options === undefined || options === null ? "" : __ntsc_web_blob_type(__ntsc_json_plain_get_property_api<unknown>(options, "type"));
  }

  get size(): number { return __ntsc_string_byte_length_native(this.__ntsc_bytes); }
  get type(): string { return this.__ntsc_type; }

  slice(start?: number, end?: number, type?: string): __ntsc_web_Blob {
    const size = this.size;
    const from = __ntsc_web_blob_position(start, 0, size);
    const to = __ntsc_web_blob_position(end, size, size);
    const part = new __ntsc_web_Blob();
    if (to > from) part.__ntsc_bytes = this.__ntsc_bytes.byteSlice(from, to);
    part.__ntsc_type = __ntsc_web_blob_type(type);
    return part;
  }

  text(): Promise<string> {
    return Promise.resolve(__ntsc_web_decode(this.__ntsc_bytes));
  }

  arrayBuffer(): Promise<ArrayBuffer> {
    const buffer = new ArrayBuffer(this.size);
    if (this.size > 0) mem.copy(__ntsc_web_address(buffer), __ntsc_string_data_address_native(this.__ntsc_bytes), this.size);
    return Promise.resolve(buffer);
  }

  bytes(): Promise<Uint8Array> {
    return Promise.resolve(__ntsc_web_to_view(this.__ntsc_bytes));
  }

  stream(): unknown {
    return __ntsc_web_hook_blob_stream(__ntsc_web_source_of(this.__ntsc_bytes));
  }
}

export class __ntsc_web_File extends __ntsc_web_Blob {
  __ntsc_name: string;
  __ntsc_modified: number;

  constructor(parts: unknown[], name: string, options?: unknown) {
    super(parts, options);
    this.__ntsc_name = __ntsc_string_well_formed_utf8("" + name);
    const modified = options === undefined || options === null ? undefined : __ntsc_json_plain_get_property_api<unknown>(options, "lastModified");
    this.__ntsc_modified = modified === undefined ? __ntsc_web_now() : Math.trunc(Number(modified));
  }

  get name(): string { return this.__ntsc_name; }
  get lastModified(): number { return this.__ntsc_modified; }
}

/** A Blob as a body. */
export function __ntsc_web_blob_extract(value: unknown): __NtscWebExtracted | null {
  return value instanceof __ntsc_web_Blob ? { source: __ntsc_web_source_of(value.__ntsc_bytes), type: value.__ntsc_type } : null;
}

/** Response.blob() and Request.blob(). */
export function __ntsc_web_blob_make(bytes: string, type: string): unknown {
  const blob = new __ntsc_web_Blob();
  blob.__ntsc_bytes = bytes;
  blob.__ntsc_type = __ntsc_web_blob_type(type);
  return blob;
}
