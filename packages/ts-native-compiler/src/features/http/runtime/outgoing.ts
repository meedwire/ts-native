/**
 * OutgoingMessage (Node's _http_outgoing): the header block (`_storeHeader`
 * with Date, Connection/Keep-Alive, Content-Length or chunked framing), body
 * writes queued until a socket is assigned, cork/uncork with chunk batching,
 * trailers, `end`/'finish' and destroy. ServerResponse and ClientRequest build
 * on it.
 */
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_stream_Stream, __ntsc_stream_is_writable } from "native:stream";
import { __ntsc_net_Socket } from "native:net";
import {
  __ntsc_http_byte_length,
  __ntsc_http_error,
  __ntsc_http_get,
  __ntsc_http_has_invalid_header_char,
  __ntsc_http_hex,
  __ntsc_http_keys,
  __ntsc_http_latin1_encode,
  __ntsc_http_later,
  __ntsc_http_lower,
  __ntsc_http_type_error,
  __ntsc_http_utc_date,
  __ntsc_http_validate_header_name,
  __ntsc_http_validate_header_value,
} from "./common.ts";
import type { __NtscHttpCallback, __NtscHttpHeaderValue } from "./common.ts";
import { __ntsc_errors_received } from "native:errors";

class __NtscHttpOutput {
  data: unknown;
  encoding: string | null;
  callback: __NtscHttpCallback | null;
  constructor(data: unknown, encoding: string | null, callback: __NtscHttpCallback | null) {
    this.data = data;
    this.encoding = encoding;
    this.callback = callback;
  }
}

/** The headers state of `_storeHeader`. */
class __NtscHttpHeaderState {
  connection: boolean;
  contLen: boolean;
  te: boolean;
  date: boolean;
  expect: boolean;
  trailer: boolean;
  header: string;
  constructor(firstLine: string) {
    this.connection = false;
    this.contLen = false;
    this.te = false;
    this.date = false;
    this.expect = false;
    this.trailer = false;
    this.header = firstLine;
  }
}

function __ntsc_http_word_char(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

/** /(?:^|\W)word(?:$|\W)/i — Node's RE_CONN_CLOSE / RE_TE_CHUNKED. */
export function __ntsc_http_has_word(value: string, word: string): boolean {
  const text = __ntsc_http_lower(value);
  let from = 0;
  while (true) {
    const at = text.byteIndexOf(word, from);
    if (at < 0) return false;
    const before = at === 0 || !__ntsc_http_word_char(text.byteAt(at - 1));
    const end = at + word.byteLength;
    const after = end === text.byteLength || !__ntsc_http_word_char(text.byteAt(end));
    if (before && after) return true;
    from = at + 1;
  }
}

export class __ntsc_http_OutgoingMessage extends __ntsc_stream_Stream {
  outputData: __NtscHttpOutput[];
  outputSize: number;
  writable: boolean;
  destroyed: boolean;
  _last: boolean;
  chunkedEncoding: boolean;
  shouldKeepAlive: boolean;
  maxRequestsOnConnectionReached: boolean;
  _defaultKeepAlive: boolean;
  useChunkedEncodingByDefault: boolean;
  sendDate: boolean;
  _removedConnection: boolean;
  _removedContLen: boolean;
  _removedTE: boolean;
  strictContentLength: boolean;
  _contentLength: number | null;
  _hasBody: boolean;
  _trailer: string;
  finished: boolean;
  _headerSent: boolean;
  _closed: boolean;
  socket: __ntsc_net_Socket | null;
  _header: string | null;
  _keepAliveTimeout: number;
  _maxRequestsPerSocket: number;
  _onPendingData: (delta: number) => void;
  __ntsc_bytes_written: number;
  __ntsc_need_drain: boolean;
  __ntsc_corked: number;
  __ntsc_chunked_buffer: unknown[];
  __ntsc_chunked_length: number;
  /** kOutHeaders: lower-case keys with the name as set and the value. */
  __ntsc_header_keys: string[];
  __ntsc_header_names: string[];
  __ntsc_header_values: __NtscHttpHeaderValue[];
  __ntsc_has_headers: boolean;
  __ntsc_errored: unknown;
  __ntsc_high_water_mark: number;
  __ntsc_reject_non_standard_body_writes: boolean;
  __ntsc_unique_headers: string[] | null;

  constructor(options?: { highWaterMark?: number; rejectNonStandardBodyWrites?: boolean }) {
    super();
    this.outputData = [];
    this.outputSize = 0;
    this.writable = true;
    this.destroyed = false;
    this._last = false;
    this.chunkedEncoding = false;
    this.shouldKeepAlive = true;
    this.maxRequestsOnConnectionReached = false;
    this._defaultKeepAlive = true;
    this.useChunkedEncodingByDefault = true;
    this.sendDate = false;
    this._removedConnection = false;
    this._removedContLen = false;
    this._removedTE = false;
    this.strictContentLength = false;
    this._contentLength = null;
    this._hasBody = true;
    this._trailer = "";
    this.finished = false;
    this._headerSent = false;
    this._closed = false;
    this.socket = null;
    this._header = null;
    this._keepAliveTimeout = 0;
    this._maxRequestsPerSocket = 0;
    this._onPendingData = (_delta: number): void => {};
    this.__ntsc_bytes_written = 0;
    this.__ntsc_need_drain = false;
    this.__ntsc_corked = 0;
    this.__ntsc_chunked_buffer = [];
    this.__ntsc_chunked_length = 0;
    this.__ntsc_header_keys = [];
    this.__ntsc_header_names = [];
    this.__ntsc_header_values = [];
    this.__ntsc_has_headers = false;
    this.__ntsc_errored = null;
    this.__ntsc_high_water_mark = options !== undefined && options.highWaterMark !== undefined ? options.highWaterMark : 16384;
    this.__ntsc_reject_non_standard_body_writes = options !== undefined && options.rejectNonStandardBodyWrites === true;
    this.__ntsc_unique_headers = null;
  }

  get writableFinished(): boolean {
    return this.finished && this.outputSize === 0 && (this.socket === null || this.socket._writableState.length === 0);
  }

  get writableObjectMode(): boolean {
    return false;
  }

  get writableLength(): number {
    return this.outputSize + this.__ntsc_chunked_length + (this.socket !== null ? this.socket._writableState.length : 0);
  }

  get writableHighWaterMark(): number {
    return this.socket !== null ? this.socket._writableState.highWaterMark : this.__ntsc_high_water_mark;
  }

  get writableCorked(): number {
    return this.socket !== null ? this.socket._writableState.corked : this.__ntsc_corked;
  }

  get writableEnded(): boolean {
    return this.finished;
  }

  get writableNeedDrain(): boolean {
    return !this.destroyed && !this.finished && this.__ntsc_need_drain;
  }

  get errored(): unknown {
    return this.__ntsc_errored;
  }

  get closed(): boolean {
    return this._closed;
  }

  get connection(): __ntsc_net_Socket | null {
    return this.socket;
  }

  set connection(value: __ntsc_net_Socket | null) {
    this.socket = value;
  }

  get headersSent(): boolean {
    return this._header !== null;
  }

  cork(): void {
    if (this.socket !== null) this.socket.cork();
    else this.__ntsc_corked += 1;
  }

  uncork(): void {
    if (this.socket !== null) this.socket.uncork();
    else if (this.__ntsc_corked > 0) this.__ntsc_corked -= 1;
    if (this.__ntsc_corked > 0 || this.__ntsc_chunked_buffer.length === 0) return;
    const buffer = this.__ntsc_chunked_buffer;
    this._send(__ntsc_http_hex(this.__ntsc_chunked_length), "latin1", null);
    this._send("\r\n", null, null);
    const callbacks: __NtscHttpCallback[] = [];
    let index = 0;
    while (index < buffer.length) {
      this._send(buffer[index], buffer[index + 1] as string | null, null);
      const callback = buffer[index + 2] as __NtscHttpCallback | null;
      if (callback !== null) __ntsc_array_push_native(callbacks, callback);
      index += 3;
    }
    this._send("\r\n", null, callbacks.length > 0 ? (error?: unknown): void => {
      let at = 0;
      while (at < callbacks.length) {
        callbacks[at]!(error);
        at += 1;
      }
    } : null);
    this.__ntsc_chunked_buffer = [];
    this.__ntsc_chunked_length = 0;
  }

  /** captureRejections (Node's OutgoingMessage[Symbol.for('nodejs.rejection')]): destroyed with the error. */
  __ntsc_capture_rejection(error: unknown, _eventName: string, ..._args: unknown[]): void {
    this.destroy(error);
  }

  setTimeout(msecs: number, callback?: () => void): this {
    if (callback !== undefined) this.on("timeout", callback);
    if (this.socket === null) {
      this.once("socket", (socket: __ntsc_net_Socket): void => {
        socket.setTimeout(msecs);
      });
    } else {
      this.socket.setTimeout(msecs);
    }
    return this;
  }

  destroy(error?: unknown): this {
    if (this.destroyed) return this;
    this.destroyed = true;
    this.__ntsc_errored = error;
    if (this.socket !== null) {
      this.socket.destroy(error);
    } else {
      this.once("socket", (socket: __ntsc_net_Socket): void => {
        socket.destroy(error);
      });
    }
    return this;
  }

  /** Node's shameful hack: the head goes out with the first body chunk. */
  _send(data: unknown, encodingArg?: string | null, callbackArg?: __NtscHttpCallback | null, byteLength?: number): boolean {
    const encoding = encodingArg === undefined ? null : encodingArg;
    const callback = callbackArg === undefined ? null : callbackArg;
    let chunk = data;
    if (!this._headerSent && this._header !== null) {
      // The head goes out as latin1 (Node); a utf8 chunk is bytes already here.
      if (typeof chunk === "string" && encoding === "latin1") {
        chunk = this._header + chunk;
      } else if (typeof chunk === "string" && (encoding === "utf8" || encoding === null || encoding === undefined)) {
        chunk = __ntsc_http_latin1_encode(this._header) + chunk;
      } else {
        const header = this._header;
        const queued: __NtscHttpOutput[] = [new __NtscHttpOutput(header, "latin1", null)];
        let at = 0;
        while (at < this.outputData.length) {
          __ntsc_array_push_native(queued, this.outputData[at]!);
          at += 1;
        }
        this.outputData = queued;
        this.outputSize += header.byteLength;
        this._onPendingData(header.byteLength);
      }
      this._headerSent = true;
    }
    return this._writeRaw(chunk, encoding, callback, byteLength);
  }

  _writeRaw(data: unknown, encodingArg?: unknown, callbackArg?: __NtscHttpCallback | null, _size?: number): boolean {
    const conn = this.socket;
    if (conn !== null && conn.destroyed) return false;
    // Node: `_writeRaw(data, callback)` takes the callback in the encoding's place.
    let encoding: string | null = typeof encodingArg === "string" ? encodingArg : null;
    let callback: __NtscHttpCallback | null = callbackArg === undefined ? null : callbackArg;
    if (typeof encodingArg === "function") {
      callback = encodingArg as __NtscHttpCallback;
      encoding = null;
    }
    if (conn !== null && conn._httpMessage === this && __ntsc_stream_is_writable(conn)) {
      // Pending data first, then straight to the socket.
      if (this.outputData.length > 0) this._flushOutput(conn);
      return conn.write(data, encoding === null ? undefined : encoding, callback === null ? undefined : callback);
    }
    __ntsc_array_push_native(this.outputData, new __NtscHttpOutput(data, encoding, callback));
    const size = typeof data === "string" ? data.byteLength : (data as Uint8Array).length;
    this.outputSize += size;
    this._onPendingData(size);
    return this.outputSize < this.__ntsc_high_water_mark;
  }

  /** Node's _storeHeader: the head block, with the framing and keep-alive decisions. */
  _storeHeader(firstLine: string, headers: unknown): void {
    const state = new __NtscHttpHeaderState(firstLine);
    if (headers === this.__ntsc_outgoing_headers_marker()) {
      let index = 0;
      while (index < this.__ntsc_header_keys.length) {
        this.__ntsc_process_header(state, this.__ntsc_header_names[index]!, this.__ntsc_header_values[index]!, false);
        index += 1;
      }
    } else if (Array.isArray(headers)) {
      const list = headers as unknown[];
      if (list.length > 0 && Array.isArray(list[0])) {
        let index = 0;
        while (index < list.length) {
          const entry = list[index] as unknown[];
          this.__ntsc_process_header(state, entry[0] as string, entry[1] as __NtscHttpHeaderValue, true);
          index += 1;
        }
      } else {
        if (list.length % 2 !== 0) throw __ntsc_http_type_error("ERR_INVALID_ARG_VALUE", "The argument 'headers' is invalid. Received " + __ntsc_errors_received(headers));
        let index = 0;
        while (index < list.length) {
          this.__ntsc_process_header(state, list[index] as string, list[index + 1] as __NtscHttpHeaderValue, true);
          index += 2;
        }
      }
    } else if (headers !== null && headers !== undefined) {
      const keys = __ntsc_http_keys(headers);
      let index = 0;
      while (index < keys.length) {
        this.__ntsc_process_header(state, keys[index]!, __ntsc_http_get(headers, keys[index]!) as __NtscHttpHeaderValue, true);
        index += 1;
      }
    }
    let header = state.header;
    if (this.sendDate && !state.date) header += "Date: " + __ntsc_http_utc_date() + "\r\n";
    // 204/304 with a user "Transfer-Encoding: chunked": no zero chunk, and the
    // connection closes (Node: a proxy could take the chunk for the next message).
    const status = this.__ntsc_status_code();
    if (this.chunkedEncoding && (status === 204 || status === 304)) {
      this.chunkedEncoding = false;
      this.shouldKeepAlive = false;
    }
    if (this._removedConnection) {
      // shouldKeepAlive is generally true for HTTP/1.1: without the header the
      // connection still persists by default.
      this._last = !this.shouldKeepAlive;
    } else if (!state.connection) {
      const shouldSendKeepAlive = this.shouldKeepAlive && (state.contLen || this.useChunkedEncodingByDefault || this.__ntsc_has_agent());
      if (shouldSendKeepAlive && this.maxRequestsOnConnectionReached) {
        header += "Connection: close\r\n";
      } else if (shouldSendKeepAlive) {
        header += "Connection: keep-alive\r\n";
        if (this._keepAliveTimeout > 0 && this._defaultKeepAlive) {
          const timeoutSeconds = Math.floor(this._keepAliveTimeout / 1000);
          const max = this._maxRequestsPerSocket > 0 ? ", max=" + this._maxRequestsPerSocket : "";
          header += "Keep-Alive: timeout=" + timeoutSeconds + max + "\r\n";
        }
      } else {
        this._last = true;
        header += "Connection: close\r\n";
      }
    }
    if (!state.contLen && !state.te) {
      if (!this._hasBody) {
        this.chunkedEncoding = false;
      } else if (!this.useChunkedEncodingByDefault) {
        this._last = true;
      } else if (!state.trailer && !this._removedContLen && this._contentLength !== null) {
        header += "Content-Length: " + this._contentLength + "\r\n";
      } else if (!this._removedTE) {
        header += "Transfer-Encoding: chunked\r\n";
        this.chunkedEncoding = true;
      } else {
        // Both Content-Length and Transfer-Encoding removed by the user.
        this._last = true;
      }
    }
    if (state.trailer && !this.chunkedEncoding) {
      throw __ntsc_http_error("ERR_HTTP_TRAILER_INVALID", "Trailers are invalid with this transfer encoding");
    }
    this._header = header + "\r\n";
    this._headerSent = false;
    // `Expect: 100-continue` sends the head at once.
    if (state.expect) this._send("", null, null);
  }

  /** The value `_storeHeader` receives for the progressive headers (Node passes this[kOutHeaders]). */
  __ntsc_outgoing_headers_marker(): unknown {
    return this.__ntsc_header_keys;
  }

  __ntsc_has_agent(): boolean {
    return false;
  }

  /** `this.statusCode` in Node's `_storeHeader`: a response's status, 0 for a request. */
  __ntsc_status_code(): number {
    return 0;
  }

  __ntsc_process_header(state: __NtscHttpHeaderState, key: string, value: __NtscHttpHeaderValue, validate: boolean): void {
    if (validate) __ntsc_http_validate_header_name(key);
    if (Array.isArray(value)) {
      const items = value as string[];
      const lower = __ntsc_http_lower(key);
      const unique = this.__ntsc_unique_headers !== null && this.__ntsc_unique_list_has(lower);
      if ((items.length < 2 || lower !== "cookie") && !unique) {
        let index = 0;
        while (index < items.length) {
          this.__ntsc_store_header(state, key, items[index]!, validate);
          index += 1;
        }
        return;
      }
      this.__ntsc_store_header(state, key, items.join("; "), validate);
      return;
    }
    this.__ntsc_store_header(state, key, value, validate);
  }

  __ntsc_unique_list_has(lower: string): boolean {
    const list = this.__ntsc_unique_headers;
    if (list === null) return false;
    let index = 0;
    while (index < list.length) {
      if (list[index] === lower) return true;
      index += 1;
    }
    return false;
  }

  __ntsc_store_header(state: __NtscHttpHeaderState, key: string, value: __NtscHttpHeaderValue, validate: boolean): void {
    if (validate) __ntsc_http_validate_header_value(key, value);
    state.header += key + ": " + value + "\r\n";
    this.__ntsc_match_header(state, key, "" + value);
  }

  __ntsc_match_header(state: __NtscHttpHeaderState, field: string, value: string): void {
    if (field.byteLength < 4 || field.byteLength > 17) return;
    const lower = __ntsc_http_lower(field);
    if (lower === "connection") {
      state.connection = true;
      this._removedConnection = false;
      if (__ntsc_http_has_word(value, "close")) this._last = true;
      else this.shouldKeepAlive = true;
    } else if (lower === "transfer-encoding") {
      state.te = true;
      this._removedTE = false;
      if (__ntsc_http_has_word(value, "chunked")) this.chunkedEncoding = true;
    } else if (lower === "content-length") {
      state.contLen = true;
      this._contentLength = +value;
      this._removedContLen = false;
    } else if (lower === "date") {
      state.date = true;
    } else if (lower === "expect") {
      state.expect = true;
    } else if (lower === "trailer") {
      state.trailer = true;
    } else if (lower === "keep-alive") {
      this._defaultKeepAlive = false;
    }
  }

  __ntsc_header_index(lower: string): number {
    let index = 0;
    while (index < this.__ntsc_header_keys.length) {
      if (this.__ntsc_header_keys[index] === lower) return index;
      index += 1;
    }
    return -1;
  }

  setHeader(name: string, value: __NtscHttpHeaderValue): this {
    if (this._header !== null) throw __ntsc_http_error("ERR_HTTP_HEADERS_SENT", "Cannot set headers after they are sent to the client");
    __ntsc_http_validate_header_name(name);
    __ntsc_http_validate_header_value(name, value);
    const lower = __ntsc_http_lower(name);
    const index = this.__ntsc_header_index(lower);
    this.__ntsc_has_headers = true;
    if (index >= 0) {
      this.__ntsc_header_names[index] = name;
      this.__ntsc_header_values[index] = value;
    } else {
      __ntsc_array_push_native(this.__ntsc_header_keys, lower);
      __ntsc_array_push_native(this.__ntsc_header_names, name);
      __ntsc_array_push_native(this.__ntsc_header_values, value);
    }
    return this;
  }

  appendHeader(name: string, value: __NtscHttpHeaderValue): this {
    if (this._header !== null) throw __ntsc_http_error("ERR_HTTP_HEADERS_SENT", "Cannot append headers after they are sent to the client");
    __ntsc_http_validate_header_name(name);
    __ntsc_http_validate_header_value(name, value);
    const lower = __ntsc_http_lower(name);
    const index = this.__ntsc_header_index(lower);
    if (index < 0) return this.setHeader(name, value);
    const existing = this.__ntsc_header_values[index]!;
    const values: string[] = Array.isArray(existing) ? existing as string[] : ["" + existing];
    if (Array.isArray(value)) {
      const items = value as string[];
      let at = 0;
      while (at < items.length) {
        __ntsc_array_push_native(values, items[at]!);
        at += 1;
      }
    } else {
      __ntsc_array_push_native(values, "" + value);
    }
    this.__ntsc_header_values[index] = values;
    return this;
  }

  getHeader(name: string): __NtscHttpHeaderValue | undefined {
    if (typeof name !== "string") throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"name\" argument must be of type string. Received " + __ntsc_errors_received(name));
    const index = this.__ntsc_header_index(__ntsc_http_lower(name));
    return index < 0 ? undefined : this.__ntsc_header_values[index];
  }

  getHeaderNames(): string[] {
    const names: string[] = [];
    let index = 0;
    while (index < this.__ntsc_header_keys.length) {
      __ntsc_array_push_native(names, this.__ntsc_header_keys[index]!);
      index += 1;
    }
    return names;
  }

  getRawHeaderNames(): string[] {
    const names: string[] = [];
    let index = 0;
    while (index < this.__ntsc_header_names.length) {
      __ntsc_array_push_native(names, this.__ntsc_header_names[index]!);
      index += 1;
    }
    return names;
  }

  getHeaders(): Record<string, __NtscHttpHeaderValue> {
    const out: Record<string, __NtscHttpHeaderValue> = {};
    let index = 0;
    while (index < this.__ntsc_header_keys.length) {
      out[this.__ntsc_header_keys[index]!] = this.__ntsc_header_values[index]!;
      index += 1;
    }
    return out;
  }

  hasHeader(name: string): boolean {
    if (typeof name !== "string") throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"name\" argument must be of type string. Received " + __ntsc_errors_received(name));
    return this.__ntsc_header_index(__ntsc_http_lower(name)) >= 0;
  }

  removeHeader(name: string): void {
    if (typeof name !== "string") throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"name\" argument must be of type string. Received " + __ntsc_errors_received(name));
    if (this._header !== null) throw __ntsc_http_error("ERR_HTTP_HEADERS_SENT", "Cannot remove headers after they are sent to the client");
    const key = __ntsc_http_lower(name);
    if (key === "connection") this._removedConnection = true;
    else if (key === "content-length") this._removedContLen = true;
    else if (key === "transfer-encoding") this._removedTE = true;
    else if (key === "date") this.sendDate = false;
    const index = this.__ntsc_header_index(key);
    if (index < 0) return;
    const keys: string[] = [];
    const names: string[] = [];
    const values: __NtscHttpHeaderValue[] = [];
    let at = 0;
    while (at < this.__ntsc_header_keys.length) {
      if (at !== index) {
        __ntsc_array_push_native(keys, this.__ntsc_header_keys[at]!);
        __ntsc_array_push_native(names, this.__ntsc_header_names[at]!);
        __ntsc_array_push_native(values, this.__ntsc_header_values[at]!);
      }
      at += 1;
    }
    this.__ntsc_header_keys = keys;
    this.__ntsc_header_names = names;
    this.__ntsc_header_values = values;
  }

  _implicitHeader(): void {
    throw __ntsc_http_error("ERR_METHOD_NOT_IMPLEMENTED", "The _implicitHeader() method is not implemented");
  }

  write(chunk: unknown, encodingOrCallback?: string | __NtscHttpCallback | null, callback?: __NtscHttpCallback): boolean {
    let encoding: string | null = null;
    let done = callback;
    if (typeof encodingOrCallback === "function") done = encodingOrCallback;
    else if (encodingOrCallback !== undefined) encoding = encodingOrCallback;
    const ret = __ntsc_http_write(this, chunk, encoding, done, false);
    if (!ret) this.__ntsc_need_drain = true;
    return ret;
  }

  addTrailers(headers: unknown): void {
    this._trailer = "";
    // Node's ObjectKeys(headers).
    if (headers === null || headers === undefined) throw new TypeError("Cannot convert undefined or null to object");
    const add = (field: string, valueArg: unknown): void => {
      __ntsc_http_validate_header_name(field, "Trailer name");
      const unique = this.__ntsc_unique_list_has(__ntsc_http_lower(field));
      if (Array.isArray(valueArg) && (valueArg as unknown[]).length > 1 && !unique) {
        const items = valueArg as unknown[];
        let index = 0;
        while (index < items.length) {
          const item = "" + items[index];
          if (__ntsc_http_has_invalid_header_char(item)) throw __ntsc_http_type_error("ERR_INVALID_CHAR", "Invalid character in trailer content [\"" + field + "\"]");
          this._trailer += field + ": " + item + "\r\n";
          index += 1;
        }
        return;
      }
      const value = Array.isArray(valueArg) ? (valueArg as unknown[]).join("; ") : "" + valueArg;
      if (__ntsc_http_has_invalid_header_char(value)) throw __ntsc_http_type_error("ERR_INVALID_CHAR", "Invalid character in trailer content [\"" + field + "\"]");
      this._trailer += field + ": " + value + "\r\n";
    };
    if (Array.isArray(headers)) {
      const list = headers as unknown[];
      let index = 0;
      while (index < list.length) {
        const entry = list[index] as unknown[];
        add(entry[0] as string, entry[1]);
        index += 1;
      }
      return;
    }
    const keys = __ntsc_http_keys(headers);
    let index = 0;
    while (index < keys.length) {
      add(keys[index]!, __ntsc_http_get(headers, keys[index]!));
      index += 1;
    }
  }

  end(chunkArg?: unknown, encodingArg?: string | __NtscHttpCallback | null, callbackArg?: __NtscHttpCallback): this {
    let chunk = chunkArg;
    let encoding: string | null = null;
    let callback = callbackArg;
    if (typeof chunk === "function") {
      callback = chunk as __NtscHttpCallback;
      chunk = null;
    } else if (typeof encodingArg === "function") {
      callback = encodingArg;
    } else if (encodingArg !== undefined) {
      encoding = encodingArg;
    }
    // Node's `if (chunk)`: an empty string is no chunk, a Buffer (even empty) is.
    const hasChunk = __ntsc_http_truthy(chunk);
    if (hasChunk) {
      if (this.finished) {
        __ntsc_http_on_error(this, __ntsc_http_error("ERR_STREAM_WRITE_AFTER_END", "write after end"), callback ?? null);
        return this;
      }
      if (typeof chunk === "string" && this.__ntsc_end_whole(chunk, encoding, callback)) return this;
      if (this.socket !== null) this.socket.cork();
      __ntsc_http_write(this, chunk, encoding, undefined, true);
    } else if (this.finished) {
      if (callback !== undefined) {
        if (!this.writableFinished) this.on("finish", callback);
        else callback(__ntsc_http_error("ERR_STREAM_ALREADY_FINISHED", "Cannot call end after a stream was finished"));
      }
      return this;
    } else if (this._header === null) {
      if (this.socket !== null) this.socket.cork();
      this._contentLength = 0;
      this._implicitHeader();
    }
    if (callback !== undefined) this.once("finish", callback);
    if (__ntsc_http_strict_content_length(this) && this.__ntsc_bytes_written !== this._contentLength) {
      throw __ntsc_http_length_mismatch(this.__ntsc_bytes_written, this._contentLength!);
    }
    const finish = (): void => {
      __ntsc_http_on_finish(this);
    };
    if (this._hasBody && this.chunkedEncoding) {
      this._send("0\r\n" + this._trailer + "\r\n", "latin1", finish);
    } else if (!this._headerSent || this.writableLength > 0 || hasChunk) {
      this._send("", "latin1", finish);
    } else {
      __ntsc_http_later(finish, []);
    }
    if (this.socket !== null) {
      // Fully uncork the connection on end().
      this.socket._writableState.corked = 1;
      this.socket.uncork();
    }
    this.__ntsc_corked = 1;
    this.uncork();
    this.finished = true;
    if (this.outputData.length === 0 && this.socket !== null && this.socket._httpMessage === this) this._finish();
    return this;
  }

  /**
   * `end(text)` of a message of which nothing was written, on a socket with nothing waiting: head and body are one write,
   * and its callback is the one that finishes the message. False when the message is not that simple: `end` goes on.
   */
  __ntsc_end_whole(text: string, encoding: string | null, callback: __NtscHttpCallback | undefined): boolean {
    const socket = this.socket;
    if (socket === null || socket._httpMessage !== this || socket.destroyed || !__ntsc_stream_is_writable(socket)) return false;
    if (this._header !== null || this.destroyed || this.strictContentLength || this.__ntsc_corked > 0 || this.outputData.length > 0) return false;
    if (encoding !== null && encoding !== "utf8" && encoding !== "latin1") return false;
    const state = socket._writableState;
    if (state.corked > 0 || state.writing || state.length > 0) return false;
    this._contentLength = __ntsc_http_byte_length(text, encoding);
    this._implicitHeader();
    // The user's own headers may have chosen chunks, and a status may have no body.
    if (!this._hasBody || this.chunkedEncoding || this._headerSent) return false;
    if (callback !== undefined) this.once("finish", callback);
    this._send(text, encoding, (): void => {
      __ntsc_http_on_finish(this);
    });
    this.__ntsc_corked = 1;
    this.finished = true;
    if (socket._httpMessage === this) this._finish();
    return true;
  }

  _finish(): void {
    this.emit("prefinish");
  }

  /** Writes what waited for the socket; on a finished message, the next one may go. */
  _flush(): void {
    const socket = this.socket;
    if (socket !== null && __ntsc_stream_is_writable(socket)) {
      const ret = this._flushOutput(socket);
      if (this.finished) {
        this._finish();
      } else if (ret && this.__ntsc_need_drain) {
        this.__ntsc_need_drain = false;
        this.emit("drain");
      }
    }
  }

  _flushOutput(socket: __ntsc_net_Socket): boolean {
    while (this.__ntsc_corked > 0) {
      this.__ntsc_corked -= 1;
      socket.cork();
    }
    const outputData = this.outputData;
    if (outputData.length === 0) return false;
    socket.cork();
    let ret = false;
    let index = 0;
    while (index < outputData.length) {
      const entry = outputData[index]!;
      ret = socket.write(entry.data, entry.encoding === null ? undefined : entry.encoding, entry.callback === null ? undefined : entry.callback);
      index += 1;
    }
    socket.uncork();
    this.outputData = [];
    this._onPendingData(-this.outputSize);
    this.outputSize = 0;
    return ret;
  }

  flushHeaders(): void {
    if (this._header === null) this._implicitHeader();
    this._send("", null, null);
  }

  pipe(): void {
    this.emit("error", __ntsc_http_error("ERR_STREAM_CANNOT_PIPE", "Cannot pipe, not readable"));
  }
}

/** JS truthiness of a chunk argument (Node's `if (chunk)`). */
function __ntsc_http_truthy(chunk: unknown): boolean {
  if (chunk === null || chunk === undefined || chunk === false || chunk === 0) return false;
  if (typeof chunk === "string") return chunk.byteLength > 0;
  return true;
}

function __ntsc_http_strict_content_length(message: __ntsc_http_OutgoingMessage): boolean {
  return message.strictContentLength && message._contentLength !== null && message._hasBody &&
    !message._removedContLen && !message.chunkedEncoding && !message.hasHeader("transfer-encoding");
}

function __ntsc_http_length_mismatch(bodyLength: number, contentLength: number): Error {
  return __ntsc_http_error("ERR_HTTP_CONTENT_LENGTH_MISMATCH", "Response body's content-length of " + bodyLength + " byte(s) does not match the content-length of " + contentLength + " byte(s) set in header");
}

/** Node's onError: the error goes to the callback and to 'error', on the next tick. */
export function __ntsc_http_on_error(message: __ntsc_http_OutgoingMessage, error: Error, callback: __NtscHttpCallback | null): void {
  if (message.destroyed) return;
  __ntsc_http_later((): void => {
    if (callback !== null) callback(error);
    if (!message.destroyed) message.emit("error", error);
  }, []);
}

function __ntsc_http_on_finish(message: __ntsc_http_OutgoingMessage): void {
  const socket = message.socket;
  if (socket !== null && socket._hadError) return;
  message.emit("finish");
}

/** Node's write_. */
export function __ntsc_http_write(message: __ntsc_http_OutgoingMessage, chunk: unknown, encoding: string | null, callbackArg: __NtscHttpCallback | undefined, fromEnd: boolean): boolean {
  const callback: __NtscHttpCallback = callbackArg !== undefined ? callbackArg : (_error?: unknown): void => {};
  if (chunk === null) throw __ntsc_http_type_error("ERR_STREAM_NULL_VALUES", "May not write null values to stream");
  if (typeof chunk !== "string" && !(chunk instanceof Uint8Array)) {
    throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"chunk\" argument must be of type string or an instance of Buffer or Uint8Array. Received " + __ntsc_errors_received(chunk));
  }
  let error: Error | null = null;
  if (message.finished) error = __ntsc_http_error("ERR_STREAM_WRITE_AFTER_END", "write after end");
  else if (message.destroyed) error = __ntsc_http_error("ERR_STREAM_DESTROYED", "Cannot call write after a stream was destroyed");
  if (error !== null) {
    if (!message.destroyed) {
      __ntsc_http_on_error(message, error, callback);
    } else {
      const failure = error;
      __ntsc_http_later((): void => {
        callback(failure);
      }, []);
    }
    return false;
  }
  let length = -1;
  if (message.strictContentLength) {
    length = __ntsc_http_byte_length(chunk, encoding);
    if (__ntsc_http_strict_content_length(message)) {
      const total = message.__ntsc_bytes_written + length;
      if (fromEnd ? total !== message._contentLength : total > message._contentLength!) throw __ntsc_http_length_mismatch(total, message._contentLength!);
    }
    message.__ntsc_bytes_written += length;
  }
  if (message._header === null) {
    if (fromEnd) {
      if (length < 0) length = __ntsc_http_byte_length(chunk, encoding);
      message._contentLength = length;
    }
    message._implicitHeader();
  }
  if (!message._hasBody) {
    if (message.__ntsc_reject_non_standard_body_writes) {
      throw __ntsc_http_error("ERR_HTTP_BODY_NOT_ALLOWED", "Adding content for this request method or response status is not allowed.");
    }
    __ntsc_http_later((): void => {
      callback();
    }, []);
    return true;
  }
  const socket = message.socket;
  if (!fromEnd && socket !== null && socket._writableState.corked === 0) {
    socket.cork();
    __ntsc_http_later((): void => {
      socket.uncork();
    }, []);
  }
  const empty = typeof chunk === "string" ? chunk.byteLength === 0 : (chunk as Uint8Array).length === 0;
  if (message.chunkedEncoding && !empty) {
    if (length < 0) length = __ntsc_http_byte_length(chunk, encoding);
    if (message.__ntsc_corked > 0 && message._headerSent) {
      __ntsc_array_push_native(message.__ntsc_chunked_buffer, chunk);
      __ntsc_array_push_native(message.__ntsc_chunked_buffer, encoding);
      __ntsc_array_push_native(message.__ntsc_chunked_buffer, callback);
      message.__ntsc_chunked_length += length;
      return message.__ntsc_chunked_length < message.__ntsc_high_water_mark;
    }
    message._send(__ntsc_http_hex(length), "latin1", null);
    message._send("\r\n", null, null);
    message._send(chunk, encoding, null, length);
    return message._send("\r\n", null, callback);
  }
  return message._send(chunk, encoding, callback, length < 0 ? undefined : length);
}
