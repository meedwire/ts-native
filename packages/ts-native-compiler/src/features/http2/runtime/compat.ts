/**
 * Node's internal/http2/compat: Http2ServerRequest (a Readable over the
 * stream) and Http2ServerResponse (the http/1 response API over respond and
 * the stream), and onServerStream, which turns a server's 'stream' into its
 * 'request'. The response's headers are a list (names and values) because a
 * property of an object cannot be deleted here; getHeaders() builds the object.
 */
import { __ntsc_stream_Readable, __ntsc_stream_Stream } from "native:stream";
import { EventEmitter } from "native:events";
import { __ntsc_process_queue_tick, __ntsc_process_emit_warning } from "native:process";
import { __ntsc_json_object_keys_api } from "native:ts";
import { __ntsc_errors_invalid_arg_type, __ntsc_errors_invalid_arg_value, __ntsc_errors_received } from "native:errors";
import { __ntsc_http_is_token } from "native:http";
import { __ntsc_net_Socket } from "native:net";
import { __ntsc_http2_ServerHttp2Stream } from "./session.ts";
import type { __NtscHttp2Listener, __NtscHttp2Callback } from "./session.ts";
import {
  __ntsc_http2_authority_of,
  __ntsc_http2_error,
  __ntsc_http2_get,
  __ntsc_http2_range_error,
  __ntsc_http2_type_error,
  __ntsc_http2_text,
} from "./util.ts";
import type { __NtscHttp2Headers } from "./util.ts";

let __ntsc_http2_status_message_warned = false;
let __ntsc_http2_connection_header_warned = false;

function __ntsc_http2_is_pseudo_header(name: string): boolean {
  return name === ":status" || name === ":method" || name === ":path" || name === ":authority" || name === ":scheme";
}

function __ntsc_http2_status_message_warn(): void {
  if (!__ntsc_http2_status_message_warned) {
    __ntsc_process_emit_warning("Status message is not supported by HTTP/2 (RFC7540 8.1.2.4)", "UnsupportedWarning");
    __ntsc_http2_status_message_warned = true;
  }
}

function __ntsc_http2_connection_allowed(name: string, value: unknown): boolean {
  return name !== "connection" || value === "trailers";
}

function __ntsc_http2_connection_warn(): void {
  if (!__ntsc_http2_connection_header_warned) {
    __ntsc_process_emit_warning("The provided connection header is not valid, the value will be dropped from the header and will never be in use.", "UnsupportedWarning");
    __ntsc_http2_connection_header_warned = true;
  }
}

/** assertValidHeader of compat. */
function __ntsc_http2_assert_valid_header(name: unknown, value: unknown): void {
  if (name === "" || typeof name !== "string" || (name as string).byteIndexOf(" ") >= 0) {
    throw __ntsc_http2_type_error("ERR_INVALID_HTTP_TOKEN", "Header name must be a valid HTTP token [\"" + __ntsc_http2_text(name) + "\"]");
  }
  if (__ntsc_http2_is_pseudo_header(name as string)) {
    throw __ntsc_http2_type_error("ERR_HTTP2_PSEUDOHEADER_NOT_ALLOWED", "Cannot set HTTP/2 pseudo-headers");
  }
  if (value === undefined || value === null) {
    throw __ntsc_http2_type_error("ERR_HTTP2_INVALID_HEADER_VALUE", "Invalid value \"" + value + "\" for header \"" + name + "\"");
  }
  if (!__ntsc_http2_connection_allowed(name as string, value)) __ntsc_http2_connection_warn();
}

function __ntsc_http2_validate_string(value: unknown, name: string): void {
  if (typeof value !== "string") throw __ntsc_errors_invalid_arg_type(name, "of type string", value);
}

/** A header map that can lose entries: names in order with their values. */
export class __ntsc_http2_HeaderStore {
  names: string[];
  values: unknown[];
  constructor() {
    this.names = [];
    this.values = [];
  }
  index(name: string): number {
    let index = 0;
    while (index < this.names.length) {
      if (this.names[index] === name) return index;
      index += 1;
    }
    return -1;
  }
  get(name: string): unknown {
    const at = this.index(name);
    return at < 0 ? undefined : this.values[at];
  }
  set(name: string, value: unknown): void {
    const at = this.index(name);
    if (at >= 0) this.values[at] = value;
    else {
      this.names.push(name);
      this.values.push(value);
    }
  }
  remove(name: string): void {
    const at = this.index(name);
    if (at < 0) return;
    const names: string[] = [];
    const values: unknown[] = [];
    let index = 0;
    while (index < this.names.length) {
      if (index !== at) {
        names.push(this.names[index]!);
        values.push(this.values[index]);
      }
      index += 1;
    }
    this.names = names;
    this.values = values;
  }
  object(): __NtscHttp2Headers {
    const out: __NtscHttp2Headers = {};
    let index = 0;
    while (index < this.names.length) {
      out[this.names[index]!] = this.values[index];
      index += 1;
    }
    return out;
  }
}

// --- request ---------------------------------------------------------------------------------

export class __ntsc_http2_Http2ServerRequest extends __ntsc_stream_Readable {
  __ntsc_closed: boolean;
  __ntsc_did_read: boolean;
  __ntsc_headers: __NtscHttp2Headers;
  __ntsc_raw_headers: string[];
  __ntsc_trailers: __NtscHttp2Headers;
  __ntsc_raw_trailers: string[];
  __ntsc_stream: __ntsc_http2_ServerHttp2Stream;
  __ntsc_aborted: boolean;
  __ntsc_on_data: ((chunk: unknown) => void) | null;
  /** The session's socket, kept: Node's req.socket is a Proxy over the stream that outlives it. */
  __ntsc_socket: __ntsc_net_Socket | undefined;

  constructor(stream: __ntsc_http2_ServerHttp2Stream, headers: __NtscHttp2Headers, options: unknown, rawHeaders: string[]) {
    super({ autoDestroy: false });
    this.__ntsc_closed = false;
    this.__ntsc_did_read = false;
    this.__ntsc_headers = headers;
    this.__ntsc_raw_headers = rawHeaders;
    this.__ntsc_trailers = {};
    this.__ntsc_raw_trailers = [];
    this.__ntsc_stream = stream;
    this.__ntsc_aborted = false;
    this.__ntsc_on_data = null;
    const session = stream.session;
    this.__ntsc_socket = session === undefined ? undefined : session.socket;
    stream.__ntsc_request = this;
    stream.on("trailers", (trailers: unknown, flags: unknown, rawTrailers: unknown): void => {
      if (stream.__ntsc_request !== this) return;
      const keys = __ntsc_json_object_keys_api(trailers);
      let index = 0;
      while (index < keys.length) {
        this.__ntsc_trailers[keys[index]!] = __ntsc_http2_get(trailers, keys[index]!);
        index += 1;
      }
      const raw = rawTrailers as string[];
      index = 0;
      while (index < raw.length) {
        this.__ntsc_raw_trailers.push(raw[index]!);
        index += 1;
      }
    });
    stream.on("end", (): void => {
      if (stream.__ntsc_request === this) this.push(null);
    });
    stream.on("error", (): void => {});
    stream.on("aborted", (): void => {
      if (stream.__ntsc_request === this && !this.__ntsc_closed) {
        this.__ntsc_aborted = true;
        this.emit("aborted");
      }
    });
    stream.on("close", (): void => {
      if (stream.__ntsc_request !== this) return;
      this.__ntsc_closed = true;
      this.push(null);
      if (!this.__ntsc_did_read && !this._readableState.resumeScheduled) this.resume();
      stream.__ntsc_request = undefined;
      this.emit("close");
    });
    stream.on("timeout", (): void => { this.emit("timeout"); });
    this.on("pause", (): void => { this.__ntsc_stream.pause(); });
    this.on("resume", (): void => { this.__ntsc_stream.resume(); });
  }

  get aborted(): boolean {
    return this.__ntsc_aborted;
  }

  get complete(): boolean {
    return this.__ntsc_aborted || this._readableState.endEmitted || this.__ntsc_closed || this.__ntsc_stream.destroyed;
  }

  get stream(): __ntsc_http2_ServerHttp2Stream {
    return this.__ntsc_stream;
  }

  get headers(): __NtscHttp2Headers {
    return this.__ntsc_headers;
  }

  get rawHeaders(): string[] {
    return this.__ntsc_raw_headers;
  }

  get trailers(): __NtscHttp2Headers {
    return this.__ntsc_trailers;
  }

  get rawTrailers(): string[] {
    return this.__ntsc_raw_trailers;
  }

  get httpVersionMajor(): number {
    return 2;
  }

  get httpVersionMinor(): number {
    return 0;
  }

  get httpVersion(): string {
    return "2.0";
  }

  get socket(): __ntsc_net_Socket | undefined {
    return this.__ntsc_socket;
  }

  get connection(): __ntsc_net_Socket | undefined {
    return this.__ntsc_socket;
  }

  _read(_size: number): void {
    if (!this.__ntsc_did_read) {
      this.__ntsc_did_read = true;
      const stream = this.__ntsc_stream;
      const onData = (chunk: unknown): void => {
        if (stream.__ntsc_request === this && !this.push(chunk)) stream.pause();
      };
      this.__ntsc_on_data = onData;
      stream.on("data", onData);
    } else {
      __ntsc_process_queue_tick((): void => { this.__ntsc_stream.resume(); }, []);
    }
  }

  get method(): string {
    return this.__ntsc_headers[":method"] as string;
  }

  set method(method: string) {
    __ntsc_http2_validate_string(method, "method");
    if (method.trim() === "") throw __ntsc_errors_invalid_arg_value("method", "'" + method + "'");
    this.__ntsc_headers[":method"] = method;
  }

  get authority(): unknown {
    return __ntsc_http2_authority_of(this.__ntsc_headers);
  }

  get scheme(): unknown {
    return this.__ntsc_headers[":scheme"];
  }

  get url(): string {
    return this.__ntsc_headers[":path"] as string;
  }

  set url(url: string) {
    this.__ntsc_headers[":path"] = url;
  }

  setTimeout(msecs: number, callback?: unknown): this {
    if (!this.__ntsc_closed) this.__ntsc_stream.setTimeout(msecs, callback);
    return this;
  }
}

// --- response --------------------------------------------------------------------------------

export class __ntsc_http2_Http2ServerResponse extends __ntsc_stream_Stream {
  __ntsc_closed: boolean;
  __ntsc_ending: boolean;
  __ntsc_destroyed: boolean;
  __ntsc_head_request: boolean;
  __ntsc_send_date: boolean;
  __ntsc_status_code: number;
  __ntsc_headers: __ntsc_http2_HeaderStore;
  __ntsc_trailers: __ntsc_http2_HeaderStore;
  __ntsc_stream: __ntsc_http2_ServerHttp2Stream;
  writable: boolean;
  req: unknown;

  constructor(stream: __ntsc_http2_ServerHttp2Stream, options?: unknown) {
    super();
    this.__ntsc_closed = false;
    this.__ntsc_ending = false;
    this.__ntsc_destroyed = false;
    this.__ntsc_head_request = false;
    this.__ntsc_send_date = true;
    this.__ntsc_status_code = 200;
    this.__ntsc_headers = new __ntsc_http2_HeaderStore();
    this.__ntsc_trailers = new __ntsc_http2_HeaderStore();
    this.__ntsc_stream = stream;
    stream.__ntsc_response = this;
    this.writable = true;
    this.req = stream.__ntsc_request;
    stream.on("drain", (): void => {
      if (stream.__ntsc_response === this) this.emit("drain");
    });
    stream.on("aborted", (): void => {});
    const onClose = (): void => { __ntsc_http2_on_stream_close_response(stream, this); };
    stream.on("close", onClose);
    const onWantTrailers = (): void => { stream.sendTrailers(this.__ntsc_trailers.object()); };
    stream.__ntsc_want_trailers_listener = onWantTrailers;
    stream.on("wantTrailers", onWantTrailers);
    stream.on("timeout", (): void => { this.emit("timeout"); });
  }

  get _header(): boolean {
    return this.headersSent;
  }

  get writableEnded(): boolean {
    return this.__ntsc_ending;
  }

  get finished(): boolean {
    return this.__ntsc_ending;
  }

  get socket(): __ntsc_net_Socket | undefined {
    if (this.__ntsc_closed) return undefined;
    const session = this.__ntsc_stream.session;
    return session === undefined ? undefined : session.socket;
  }

  get connection(): __ntsc_net_Socket | undefined {
    return this.socket;
  }

  get stream(): __ntsc_http2_ServerHttp2Stream {
    return this.__ntsc_stream;
  }

  get headersSent(): boolean {
    return this.__ntsc_stream.headersSent;
  }

  get sendDate(): boolean {
    return this.__ntsc_send_date;
  }

  set sendDate(value: boolean) {
    this.__ntsc_send_date = !!value;
  }

  get statusCode(): number {
    return this.__ntsc_status_code;
  }

  set statusCode(codeParam: number) {
    const code = __ntsc_http2_int32(codeParam);
    if (code >= 100 && code < 200) throw __ntsc_http2_range_error("ERR_HTTP2_INFO_STATUS_NOT_ALLOWED", "Informational status codes cannot be used");
    if (code < 100 || code > 599) throw __ntsc_http2_range_error("ERR_HTTP2_STATUS_INVALID", "Invalid status code: " + code);
    this.__ntsc_status_code = code;
  }

  get writableCorked(): number {
    return this.__ntsc_stream._writableState.corked;
  }

  get writableHighWaterMark(): number {
    return this.__ntsc_stream._writableState.highWaterMark;
  }

  get writableFinished(): boolean {
    return this.__ntsc_stream._writableState.finished;
  }

  get writableLength(): number {
    return this.__ntsc_stream._writableState.length;
  }

  setTrailer(nameParam: unknown, value: unknown): void {
    __ntsc_http2_validate_string(nameParam, "name");
    const name = (nameParam as string).trim().toLowerCase();
    __ntsc_http2_assert_valid_header(name, value);
    this.__ntsc_trailers.set(name, value);
  }

  addTrailers(headers: unknown): void {
    const keys = __ntsc_json_object_keys_api(headers);
    let index = 0;
    while (index < keys.length) {
      this.setTrailer(keys[index]!, __ntsc_http2_get(headers, keys[index]!));
      index += 1;
    }
  }

  getHeader(nameParam: unknown): unknown {
    __ntsc_http2_validate_string(nameParam, "name");
    return this.__ntsc_headers.get((nameParam as string).trim().toLowerCase());
  }

  getHeaderNames(): string[] {
    const out: string[] = [];
    let index = 0;
    while (index < this.__ntsc_headers.names.length) {
      out.push(this.__ntsc_headers.names[index]!);
      index += 1;
    }
    return out;
  }

  getHeaders(): __NtscHttp2Headers {
    return this.__ntsc_headers.object();
  }

  hasHeader(nameParam: unknown): boolean {
    __ntsc_http2_validate_string(nameParam, "name");
    return this.__ntsc_headers.index((nameParam as string).trim().toLowerCase()) >= 0;
  }

  removeHeader(nameParam: unknown): void {
    __ntsc_http2_validate_string(nameParam, "name");
    if (this.__ntsc_stream.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    const name = (nameParam as string).trim().toLowerCase();
    if (name === "date") {
      this.__ntsc_send_date = false;
      return;
    }
    this.__ntsc_headers.remove(name);
  }

  setHeader(nameParam: unknown, value: unknown): void {
    __ntsc_http2_validate_string(nameParam, "name");
    if (this.__ntsc_stream.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    this.__ntsc_set_header(nameParam as string, value);
  }

  __ntsc_set_header(nameParam: string, value: unknown): void {
    const name = nameParam.trim().toLowerCase();
    __ntsc_http2_assert_valid_header(name, value);
    if (!__ntsc_http2_connection_allowed(name, value)) return;
    if (name.byteSlice(0, 1) === ":") __ntsc_http2_assert_pseudo_any(name);
    else if (!__ntsc_http_is_token(name)) this.destroy(__ntsc_http2_type_error("ERR_INVALID_HTTP_TOKEN", "Header name must be a valid HTTP token [\"" + name + "\"]"));
    this.__ntsc_headers.set(name, value);
  }

  appendHeader(nameParam: unknown, value: unknown): void {
    __ntsc_http2_validate_string(nameParam, "name");
    if (this.__ntsc_stream.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    this.__ntsc_append_header(nameParam as string, value);
  }

  __ntsc_append_header(nameParam: string, value: unknown): void {
    const name = nameParam.trim().toLowerCase();
    __ntsc_http2_assert_valid_header(name, value);
    if (!__ntsc_http2_connection_allowed(name, value)) return;
    if (name.byteSlice(0, 1) === ":") __ntsc_http2_assert_pseudo_any(name);
    else if (!__ntsc_http_is_token(name)) this.destroy(__ntsc_http2_type_error("ERR_INVALID_HTTP_TOKEN", "Header name must be a valid HTTP token [\"" + name + "\"]"));
    const existing = this.__ntsc_headers.get(name);
    if (existing === undefined || existing === null || existing === "" || existing === 0 || existing === false) {
      this.setHeader(name, value);
      return;
    }
    const list: unknown[] = Array.isArray(existing) ? existing as unknown[] : [existing];
    if (Array.isArray(value)) {
      const items = value as unknown[];
      let index = 0;
      while (index < items.length) {
        list.push(items[index]);
        index += 1;
      }
    } else {
      list.push(value);
    }
    this.__ntsc_headers.set(name, list);
  }

  get statusMessage(): string {
    __ntsc_http2_status_message_warn();
    return "";
  }

  set statusMessage(_message: string) {
    __ntsc_http2_status_message_warn();
  }

  flushHeaders(): void {
    if (!this.__ntsc_closed && !this.__ntsc_stream.headersSent) this.writeHead(this.__ntsc_status_code);
  }

  writeHead(statusCode: number, statusMessage?: unknown, headersParam?: unknown): this {
    if (this.__ntsc_closed || this.__ntsc_stream.destroyed || this.__ntsc_stream.closed) return this;
    if (this.__ntsc_stream.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    if (typeof statusMessage === "string") __ntsc_http2_status_message_warn();
    let headers: unknown = headersParam;
    if (headers === undefined && typeof statusMessage === "object") headers = statusMessage;
    if (Array.isArray(headers)) {
      const list = headers as unknown[];
      const nested = list.length > 0 && Array.isArray(list[0]);
      let index = 0;
      while (index < list.length) {
        this.removeHeader(nested ? (list[index] as unknown[])[0] : list[index]);
        index += nested ? 1 : 2;
      }
      if (nested) {
        index = 0;
        while (index < list.length) {
          const pair = list[index] as unknown[];
          this.__ntsc_append_header("" + pair[0], pair[1]);
          index += 1;
        }
      } else {
        if (list.length % 2 !== 0) throw __ntsc_errors_invalid_arg_value("headers", __ntsc_errors_received(list));
        index = 0;
        while (index < list.length) {
          this.__ntsc_append_header("" + list[index], list[index + 1]);
          index += 2;
        }
      }
    } else if (headers !== null && typeof headers === "object") {
      const keys = __ntsc_json_object_keys_api(headers);
      let index = 0;
      while (index < keys.length) {
        this.__ntsc_set_header(keys[index]!, __ntsc_http2_get(headers, keys[index]!));
        index += 1;
      }
    }
    this.__ntsc_status_code = statusCode;
    this.__ntsc_begin_send();
    return this;
  }

  cork(): void {
    this.__ntsc_stream.cork();
  }

  uncork(): void {
    this.__ntsc_stream.uncork();
  }

  write(chunk: unknown, encodingParam?: unknown, cbParam?: unknown): boolean {
    let encoding: unknown = encodingParam;
    let cb: unknown = cbParam;
    if (typeof encoding === "function") {
      cb = encoding;
      encoding = "utf8";
    }
    let error: Error | null = null;
    if (this.__ntsc_ending) {
      error = __ntsc_http2_error("ERR_STREAM_WRITE_AFTER_END", "write after end");
    } else if (this.__ntsc_closed) {
      error = __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    } else if (this.__ntsc_destroyed) {
      return false;
    }
    if (error !== null) {
      const failure = error;
      if (typeof cb === "function") __ntsc_process_queue_tick((): void => { (cb as __NtscHttp2Callback)(failure); }, []);
      this.destroy(failure);
      return false;
    }
    const stream = this.__ntsc_stream;
    if (!stream.headersSent) this.writeHead(this.__ntsc_status_code);
    return stream.write(chunk as string, encoding as string, cb as __NtscHttp2Callback);
  }

  end(chunkParam?: unknown, encodingParam?: unknown, cbParam?: unknown): this {
    const stream = this.__ntsc_stream;
    let chunk: unknown = chunkParam;
    let encoding: unknown = encodingParam;
    let cb: unknown = cbParam;
    if (typeof chunk === "function") {
      cb = chunk;
      chunk = null;
    } else if (typeof encoding === "function") {
      cb = encoding;
      encoding = "utf8";
    }
    if ((this.__ntsc_closed || this.__ntsc_ending) && this.__ntsc_head_request === stream.headRequest) {
      if (typeof cb === "function") __ntsc_process_queue_tick(cb as __NtscHttp2Listener, []);
      return this;
    }
    if (chunk !== null && chunk !== undefined) this.write(chunk, encoding);
    this.__ntsc_head_request = stream.headRequest;
    this.__ntsc_ending = true;
    if (typeof cb === "function") {
      if (stream._writableState.ending) this.once("finish", cb as __NtscHttp2Listener);
      else stream.once("finish", cb as __NtscHttp2Listener);
    }
    if (!stream.headersSent) this.writeHead(this.__ntsc_status_code);
    if (this.__ntsc_closed || stream.destroyed) __ntsc_http2_on_stream_close_response(stream, this);
    else stream.end();
    return this;
  }

  destroy(error?: unknown): void {
    if (this.__ntsc_destroyed) return;
    this.__ntsc_destroyed = true;
    this.__ntsc_stream.destroy(error);
  }

  setTimeout(msecs: number, callback?: unknown): void {
    if (this.__ntsc_closed) return;
    this.__ntsc_stream.setTimeout(msecs, callback);
  }

  createPushResponse(headers: unknown, callback: unknown): void {
    if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
    const cb = callback as __NtscHttp2Listener;
    if (this.__ntsc_closed) {
      __ntsc_process_queue_tick((): void => { cb(__ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed")); }, []);
      return;
    }
    this.__ntsc_stream.pushStream(headers, {}, (error: unknown, stream: unknown): void => {
      if (error !== null && error !== undefined) {
        cb(error);
        return;
      }
      cb(null, new __ntsc_http2_Http2ServerResponse(stream as __ntsc_http2_ServerHttp2Stream));
    });
  }

  __ntsc_begin_send(): void {
    const headers = this.__ntsc_headers.object();
    headers[":status"] = this.__ntsc_status_code;
    this.__ntsc_stream.respond(headers, { endStream: this.__ntsc_ending, waitForTrailers: true, sendDate: this.__ntsc_send_date });
  }

  writeContinue(): boolean {
    const stream = this.__ntsc_stream;
    if (stream.headersSent || this.__ntsc_closed) return false;
    stream.additionalHeaders({ ":status": 100 });
    return true;
  }

  writeEarlyHints(hints: unknown): boolean {
    if (hints === null || typeof hints !== "object" || Array.isArray(hints)) {
      throw __ntsc_errors_invalid_arg_type("hints", "of type object", hints);
    }
    const headers: __NtscHttp2Headers = {};
    const link = __ntsc_http2_link_header(__ntsc_http2_get(hints, "link"));
    const keys = __ntsc_json_object_keys_api(hints);
    let index = 0;
    while (index < keys.length) {
      if (keys[index] !== "link") headers[keys[index]!] = __ntsc_http2_get(hints, keys[index]!);
      index += 1;
    }
    if (link.byteLength === 0) return false;
    const stream = this.__ntsc_stream;
    if (stream.headersSent || this.__ntsc_closed) return false;
    headers[":status"] = 103;
    headers["Link"] = link;
    stream.additionalHeaders(headers);
    return true;
  }
}

/** validateLinkHeaderValue: a link or a list of links joined with ", ". */
function __ntsc_http2_link_header(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const items = value as unknown[];
    let out = "";
    let index = 0;
    while (index < items.length) {
      if (index > 0) out += ", ";
      out += __ntsc_http2_text(items[index]);
      index += 1;
    }
    return out;
  }
  throw __ntsc_errors_invalid_arg_value("links", __ntsc_errors_received(value), "must be an array or string of format \"</styles.css>; rel=preload; as=style\"");
}

function __ntsc_http2_assert_pseudo_any(key: string): void {
  if (key === ":status" || key === ":method" || key === ":authority" || key === ":scheme" || key === ":path" || key === ":protocol") return;
  throw __ntsc_http2_type_error("ERR_HTTP2_INVALID_PSEUDOHEADER", "\"" + key + "\" is an invalid pseudoheader or is used incorrectly");
}

function __ntsc_http2_int32(value: unknown): number {
  if (typeof value === "number") return value | 0;
  if (typeof value === "string") return Number(value) | 0;
  if (typeof value === "boolean") return value ? 1 : 0;
  return 0;
}

/** onStreamCloseResponse. */
function __ntsc_http2_on_stream_close_response(stream: __ntsc_http2_ServerHttp2Stream, response: __ntsc_http2_Http2ServerResponse): void {
  if (stream.__ntsc_response !== response) return;
  if (stream.headRequest !== response.__ntsc_head_request) return;
  response.__ntsc_closed = true;
  const listener = stream.__ntsc_want_trailers_listener;
  if (listener !== null) stream.removeListener("wantTrailers", listener);
  stream.__ntsc_response = undefined;
  response.emit("finish");
  response.emit("close");
}

/** onServerStream: 'connect', the expectations, then 'request'. */
export function __ntsc_http2_on_server_stream(server: EventEmitter, options: __NtscHttp2Headers, stream: __ntsc_http2_ServerHttp2Stream,
  headers: __NtscHttp2Headers, flags: number, rawHeaders: string[]): void {
  // A subclass given in the options (Node's Http2ServerRequest / Http2ServerResponse options).
  const RequestClass = (options["Http2ServerRequest"] === undefined ? __ntsc_http2_Http2ServerRequest : options["Http2ServerRequest"]) as typeof __ntsc_http2_Http2ServerRequest;
  const ResponseClass = (options["Http2ServerResponse"] === undefined ? __ntsc_http2_Http2ServerResponse : options["Http2ServerResponse"]) as typeof __ntsc_http2_Http2ServerResponse;
  const request = new RequestClass(stream, headers, undefined, rawHeaders);
  const response = new ResponseClass(stream);
  const method = headers[":method"];
  if (method === "CONNECT") {
    if (!server.emit("connect", request, response)) {
      response.statusCode = 405;
      response.end();
    }
    return;
  }
  const expect = headers["expect"];
  if (expect !== undefined) {
    if (expect === "100-continue") {
      if (server.listenerCount("checkContinue") > 0) {
        server.emit("checkContinue", request, response);
      } else {
        response.writeContinue();
        server.emit("request", request, response);
      }
    } else if (server.listenerCount("checkExpectation") > 0) {
      server.emit("checkExpectation", request, response);
    } else {
      response.statusCode = 417;
      response.end();
    }
    return;
  }
  server.emit("request", request, response);
}
