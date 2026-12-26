/**
 * What Request and Response have in common: a body that is read once, as text,
 * JSON or bytes. Blob, FormData and ReadableStream are pieces of their own
 * (blob.ts, form-data.ts, stream.ts); a program that does not name them has the
 * empty hooks of this file in their place.
 */
import "native:string";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { __ntsc_url_URLSearchParams } from "native:url";
import { __ntsc_web_Headers } from "./headers.ts";
import { __ntsc_web_Source, __ntsc_web_decode, __ntsc_web_source_of, __ntsc_web_tee, __ntsc_web_view_bytes } from "./source.ts";
import type { __NtscWebExtracted } from "./source.ts";

// The weak hooks: features/web/index.ts gives them a body when the piece is woven.
function __ntsc_web_hook_blob_extract(_value: unknown): __NtscWebExtracted | null { return null; }
function __ntsc_web_hook_form_extract(_value: unknown): __NtscWebExtracted | null { return null; }
function __ntsc_web_hook_stream_extract(_value: unknown): __NtscWebExtracted | null { return null; }
function __ntsc_web_hook_stream_show(_source: __ntsc_web_Source): unknown { return null; }
function __ntsc_web_hook_stream_locked(_stream: unknown): boolean { return false; }
function __ntsc_web_hook_stream_used(_stream: unknown): boolean { return false; }
function __ntsc_web_hook_blob_make(_bytes: string, _type: string): unknown { return null; }
function __ntsc_web_hook_form_parse(_bytes: string, _type: string): unknown { return null; }
function __ntsc_web_hook_json_parse(_text: string): unknown { return null; }
export function __ntsc_web_hook_json_stringify(_value: unknown): string { return ""; }

/** The standard's "extract a body". */
export function __ntsc_web_extract(value: unknown): __NtscWebExtracted {
  if (typeof value === "string") return { source: __ntsc_web_source_of(__ntsc_string_well_formed_utf8(value)), type: "text/plain;charset=UTF-8" };
  if (value instanceof __ntsc_url_URLSearchParams) {
    return { source: __ntsc_web_source_of(value.toString()), type: "application/x-www-form-urlencoded;charset=UTF-8" };
  }
  if (value instanceof ArrayBuffer) return { source: __ntsc_web_source_of(__ntsc_web_view_bytes(value)), type: "" };
  if (ArrayBuffer.isView(value)) return { source: __ntsc_web_source_of(__ntsc_web_view_bytes(value)), type: "" };
  const other = __ntsc_web_hook_blob_extract(value) ?? __ntsc_web_hook_form_extract(value) ?? __ntsc_web_hook_stream_extract(value);
  if (other !== null) return other;
  return { source: __ntsc_web_source_of("" + value), type: "text/plain;charset=UTF-8" };
}

export class __ntsc_web_Body {
  __ntsc_source: __ntsc_web_Source | null;
  __ntsc_headers: __ntsc_web_Headers;

  constructor() {
    this.__ntsc_source = null;
    this.__ntsc_headers = new __ntsc_web_Headers();
  }

  get headers(): __ntsc_web_Headers { return this.__ntsc_headers; }

  get body(): unknown {
    const source = this.__ntsc_source;
    if (source === null) return null;
    if (source.stream === null) source.stream = __ntsc_web_hook_stream_show(source);
    return source.stream;
  }

  get bodyUsed(): boolean {
    const source = this.__ntsc_source;
    return source !== null && (source.taken || (source.stream !== null && __ntsc_web_hook_stream_used(source.stream)));
  }

  /** The body cannot be read (again). */
  __ntsc_unusable(): boolean {
    const source = this.__ntsc_source;
    return source !== null && (this.bodyUsed || (source.stream !== null && __ntsc_web_hook_stream_locked(source.stream)));
  }

  /** The body, once all of it is here. */
  __ntsc_whole(): Promise<__ntsc_web_Source> {
    const source = this.__ntsc_source;
    if (source === null) return Promise.resolve(__ntsc_web_source_of(""));
    if (this.__ntsc_unusable()) return Promise.reject(new TypeError("Body is unusable: Body has already been read"));
    source.taken = true;
    source.claimed = true;
    return source.whole().then(() => source);
  }

  __ntsc_take(): Promise<string> {
    return this.__ntsc_whole().then((source) => source.takeArrived());
  }

  /** The body for a clone; this one goes on with the other half. */
  __ntsc_split(): __ntsc_web_Source | null {
    const source = this.__ntsc_source;
    if (source === null) return null;
    const halves = __ntsc_web_tee(source);
    this.__ntsc_source = halves[0]!;
    return halves[1]!;
  }

  text(): Promise<string> {
    return this.__ntsc_take().then((bytes) => __ntsc_web_decode(bytes));
  }

  json(): Promise<unknown> {
    return this.__ntsc_take().then((bytes) => __ntsc_web_hook_json_parse(__ntsc_web_decode(bytes)));
  }

  arrayBuffer(): Promise<ArrayBuffer> {
    return this.__ntsc_whole().then((source) => source.takeView().buffer);
  }

  bytes(): Promise<Uint8Array> {
    return this.__ntsc_whole().then((source) => source.takeView());
  }

  blob(): Promise<unknown> {
    return this.__ntsc_take().then((bytes) => __ntsc_web_hook_blob_make(bytes, this.__ntsc_headers.__ntsc_get("content-type") ?? ""));
  }

  formData(): Promise<unknown> {
    return this.__ntsc_take().then((bytes) => __ntsc_web_hook_form_parse(bytes, this.__ntsc_headers.__ntsc_get("content-type") ?? ""));
  }
}
