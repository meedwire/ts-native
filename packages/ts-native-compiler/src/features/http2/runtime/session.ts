/**
 * Node's internal/http2/core sessions and streams: Http2Session (server and
 * client), Http2Stream on native:stream's Duplex (server and client), and what
 * node_http2.cc does between them and nghttp2, here between them and the
 * TS engine (core/engine.ts) over the socket. Event order, error codes and
 * messages follow Node's core.js, function by function.
 */
import { EventEmitter } from "native:events";
import { __ntsc_util_inspect } from "native:util";
import { __ntsc_stream_Duplex, __ntsc_stream_is_readable, __ntsc_stream_is_writable } from "native:stream";
import { __ntsc_net_Socket } from "native:net";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_encode_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import { __ntsc_process_drain_jobs, __ntsc_process_queue_tick, __ntsc_process_set_immediate } from "native:process";
import {
  setTimeout as __ntsc_http2_set_timeout,
  clearTimeout as __ntsc_http2_clear_timeout,
} from "native:timers";
import type { NativeTimeout } from "native:timers";
import { __ntsc_errors_abort_error, __ntsc_errors_invalid_arg_type, __ntsc_errors_invalid_arg_value, __ntsc_errors_out_of_range, __ntsc_errors_received } from "native:errors";
import { __ntsc_fs_close, __ntsc_fs_closeSync, __ntsc_fs_fstat, __ntsc_fs_open, __ntsc_fs_readSync } from "native:fs";
import { __ntsc_array_push_native, __ntsc_perf_now_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native } from "native:ts";
import { mem } from "native:mem";
import { __ntsc_http_utc_date } from "native:http";
import { Bytes } from "../../tls/runtime/core/bytes";
import { HpackEncoder } from "./core/hpack";
import {
  Http2Engine,
  Http2EngineHost,
  H2E_CANCEL,
  H2E_ERR_INVALID_ARGUMENT,
  H2E_ERR_PROTO,
  H2E_ERR_SETTINGS_EXPECTED,
  H2E_ERR_STREAM_CLOSED,
  H2E_ERR_STREAM_ID_NOT_AVAILABLE,
  H2E_HCAT_PUSH_RESPONSE,
  H2E_HCAT_RESPONSE,
  H2E_INTERNAL_ERROR,
  H2E_NO_ERROR,
  H2E_REFUSED_STREAM,
} from "./core/engine.ts";
import { __ntsc_http2_error_names } from "./constants.ts";
import {
  __ntsc_http2_HeaderList,
  __ntsc_http2_NghttpError,
  __ntsc_http2_assert_object,
  __ntsc_http2_authority_of,
  __ntsc_http2_build_headers,
  __ntsc_http2_copy_headers,
  __ntsc_http2_error,
  __ntsc_http2_get,
  __ntsc_http2_header_object,
  __ntsc_http2_payload_meaningless,
  __ntsc_http2_range_error,
  __ntsc_http2_set,
  __ntsc_http2_settings_entries,
  __ntsc_http2_settings_object,
  __ntsc_http2_stream_cancel,
  __ntsc_http2_text,
  __ntsc_http2_type_error,
  __ntsc_http2_validate_settings,
  __NTSC_HTTP2_PSEUDO_ANY,
  __NTSC_HTTP2_PSEUDO_RESPONSE,
  __NTSC_HTTP2_PSEUDO_TRAILER,
} from "./util.ts";
import type { __NtscHttp2Headers } from "./util.ts";

export type __NtscHttp2Listener = (...args: unknown[]) => void;
export type __NtscHttp2Callback = (error?: unknown) => void;

export const __NTSC_HTTP2_SESSION_SERVER = 0;
export const __NTSC_HTTP2_SESSION_CLIENT = 1;

const __NTSC_HTTP2_STREAM_FLAGS_READY = 0x1;
const __NTSC_HTTP2_STREAM_FLAGS_CLOSED = 0x2;
const __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT = 0x4;
const __NTSC_HTTP2_STREAM_FLAGS_HEAD_REQUEST = 0x8;
const __NTSC_HTTP2_STREAM_FLAGS_ABORTED = 0x10;
const __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS = 0x20;

const __NTSC_HTTP2_SESSION_FLAGS_READY = 0x1;
const __NTSC_HTTP2_SESSION_FLAGS_CLOSED = 0x2;
const __NTSC_HTTP2_SESSION_FLAGS_DESTROYED = 0x4;

const __NTSC_HTTP2_FLAG_END_STREAM = 1;

const __NTSC_HTTP2_NO_RST_STREAM = 0;
const __NTSC_HTTP2_SUBMIT_RST_STREAM = 1;
const __NTSC_HTTP2_FORCE_RST_STREAM = 2;

const __NTSC_HTTP2_MAX_STREAMS = 4294967295;
const __NTSC_HTTP2_MAX_INT = 4294967295;

function __ntsc_http2_later(callback: () => void): void {
  __ntsc_process_queue_tick(callback, []);
}

/** setImmediate (the check phase of the loop). */
function __ntsc_http2_set_immediate(callback: () => void): void {
  __ntsc_process_set_immediate(callback, []);
}

/** Bytes of a chunk (a string in `encoding`, or a Buffer / Uint8Array) as an engine buffer. */
function __ntsc_http2_chunk_bytes(chunk: unknown, encoding: string): Bytes {
  const text: string = typeof chunk === "string"
    ? __ntsc_buffer_encode_byte_string(chunk, encoding === "buffer" ? undefined : encoding)
    : __ntsc_buffer_byte_string(chunk as Uint8Array);
  const bytes = new Bytes(text.byteLength > 0 ? text.byteLength : 1);
  if (text.byteLength > 0) {
    mem.copy(bytes.data, __ntsc_string_data_address_native(text), text.byteLength);
    bytes.length = text.byteLength;
  }
  return bytes;
}

function __ntsc_http2_bytes_to_buffer(bytes: Bytes, start: number, length: number): __ntsc_buffer_Buffer {
  if (length <= 0) return __ntsc_buffer_from_byte_string("");
  return __ntsc_buffer_from_byte_string(__ntsc_string_from_bytes_native(mem.addr(bytes.data) + start, length));
}

/** A byte string (PING payloads, GOAWAY opaque data) as a Buffer. */
function __ntsc_http2_text_buffer(text: string): __ntsc_buffer_Buffer {
  return __ntsc_buffer_from_byte_string(text);
}

// --- session ---------------------------------------------------------------------------------

export class __ntsc_http2_SessionState {
  destroyCode: number;
  flags: number;
  goawayCode: number | null;
  goawayLastStreamID: number | null;
  streams: __ntsc_http2_Http2Stream[];
  pendingStreams: __ntsc_http2_Http2Stream[];
  pendingAck: number;
  shutdownWritableCalled: boolean;
  writeQueueSize: number;
  originSet: string[] | null;
  constructor() {
    this.destroyCode = H2E_NO_ERROR;
    this.flags = 0;
    this.goawayCode = null;
    this.goawayLastStreamID = null;
    this.streams = [];
    this.pendingStreams = [];
    this.pendingAck = 0;
    this.shutdownWritableCalled = false;
    this.writeQueueSize = 0;
    this.originSet = null;
  }
  find(id: number): __ntsc_http2_Http2Stream | null {
    let index = 0;
    while (index < this.streams.length) {
      const stream = this.streams[index]!;
      if (stream.__ntsc_id === id) return stream;
      index += 1;
    }
    return null;
  }
  removeStream(id: number): void {
    const next: __ntsc_http2_Http2Stream[] = [];
    let index = 0;
    while (index < this.streams.length) {
      const stream = this.streams[index]!;
      if (stream.__ntsc_id !== id) __ntsc_array_push_native(next, stream);
      index += 1;
    }
    this.streams = next;
  }
  removePending(stream: __ntsc_http2_Http2Stream): void {
    const next: __ntsc_http2_Http2Stream[] = [];
    let index = 0;
    while (index < this.pendingStreams.length) {
      const item = this.pendingStreams[index]!;
      if (item !== stream) __ntsc_array_push_native(next, item);
      index += 1;
    }
    this.pendingStreams = next;
  }
}

/** One stream write: its callback and size (Node's WriteWrap). */
class __ntsc_http2_WriteRequest {
  stream: __ntsc_http2_Http2Stream;
  bytes: number;
  callback: __NtscHttp2Callback;
  constructor(stream: __ntsc_http2_Http2Stream, bytes: number, callback: __NtscHttp2Callback) {
    this.stream = stream;
    this.bytes = bytes;
    this.callback = callback;
  }
}

export class __ntsc_http2_Http2Session extends EventEmitter {
  __ntsc_state: __ntsc_http2_SessionState;
  __ntsc_encrypted: boolean | undefined;
  __ntsc_alpn: string | false | undefined;
  __ntsc_type: number;
  __ntsc_socket: __ntsc_net_Socket | undefined;
  __ntsc_timeout: NativeTimeout | null;
  __ntsc_engine: Http2Engine | null;
  __ntsc_local_settings: __NtscHttp2Headers | undefined;
  __ntsc_remote_settings: __NtscHttp2Headers | undefined;
  __ntsc_options: unknown;
  __ntsc_authority: string;
  __ntsc_protocol: string;
  __ntsc_server: EventEmitter | undefined;
  __ntsc_write_scheduled: boolean;
  __ntsc_writes_in_progress: number;
  /**
   * A write to a stream that is not a libuv socket is in flight (Node's
   * is_sending until OnStreamAfterWrite): nothing else is written meanwhile.
   * While that write completes, `__ntsc_after_write` keeps it out of the
   * graceful-close count, as MaybeNotifyGracefulCloseComplete runs first.
   */
  __ntsc_sending: boolean;
  __ntsc_after_write: number;
  __ntsc_ondone: (() => void) | null;
  __ntsc_graceful_close: boolean;
  __ntsc_requests: __ntsc_http2_WriteRequest[];
  __ntsc_request_tokens: number[];
  __ntsc_next_token: number;
  __ntsc_settings_callbacks: (__NtscHttp2Listener | null)[];
  __ntsc_settings_tokens: number[];
  __ntsc_settings_started: number[];
  __ntsc_ping_callbacks: __NtscHttp2Listener[];
  __ntsc_ping_tokens: number[];
  __ntsc_ping_started: number[];
  __ntsc_sent: number[];
  __ntsc_on_data: ((chunk: unknown) => void) | null;
  __ntsc_invalid_frames: number;
  __ntsc_max_invalid_frames: number;
  /** The engine runs from the loop (a read or the scheduled write): each callback into JS ends with the tick queue drained, as MakeCallback does. */
  __ntsc_from_loop: boolean;
  timeout: number;

  constructor(type: number, options: unknown, socket: __ntsc_net_Socket) {
    super();
    if (__ntsc_http2_get(socket, "__ntsc_http2_session") !== undefined && __ntsc_http2_get(socket, "__ntsc_http2_session") !== null) {
      throw __ntsc_http2_error("ERR_HTTP2_SOCKET_BOUND", "The socket is already bound to an Http2Session");
    }
    __ntsc_http2_set(socket, "__ntsc_http2_session", this);
    this.__ntsc_state = new __ntsc_http2_SessionState();
    this.__ntsc_encrypted = undefined;
    this.__ntsc_alpn = undefined;
    this.__ntsc_type = type;
    this.__ntsc_socket = socket;
    this.__ntsc_timeout = null;
    this.__ntsc_engine = null;
    this.__ntsc_local_settings = undefined;
    this.__ntsc_remote_settings = undefined;
    this.__ntsc_options = options;
    this.__ntsc_authority = "";
    this.__ntsc_protocol = "";
    this.__ntsc_server = undefined;
    this.__ntsc_write_scheduled = false;
    this.__ntsc_writes_in_progress = 0;
    this.__ntsc_sending = false;
    this.__ntsc_after_write = 0;
    this.__ntsc_ondone = null;
    this.__ntsc_graceful_close = false;
    this.__ntsc_requests = [];
    this.__ntsc_request_tokens = [];
    this.__ntsc_next_token = 1;
    this.__ntsc_settings_callbacks = [];
    this.__ntsc_settings_tokens = [];
    this.__ntsc_settings_started = [];
    this.__ntsc_ping_callbacks = [];
    this.__ntsc_ping_tokens = [];
    this.__ntsc_ping_started = [];
    this.__ntsc_sent = [];
    this.__ntsc_on_data = null;
    this.__ntsc_invalid_frames = 0;
    const maxInvalid = __ntsc_http2_get(options, "maxSessionInvalidFrames");
    this.__ntsc_max_invalid_frames = typeof maxInvalid === "number" ? maxInvalid : 1000;
    this.__ntsc_from_loop = false;
    this.timeout = 0;

    socket.on("error", (error: unknown): void => { __ntsc_http2_socket_on_error(socket, error); });
    socket.on("close", (): void => { __ntsc_http2_socket_on_close(socket); });
    // A socket made by createConnection may be any Duplex.
    const setNoDelay = __ntsc_http2_get(socket, "setNoDelay");
    if (typeof setNoDelay === "function") socket.setNoDelay();
    const disableRenegotiation = __ntsc_http2_get(socket, "disableRenegotiation");
    if (typeof disableRenegotiation === "function") (disableRenegotiation as () => void).call(socket);

    const setup = (): void => { this.__ntsc_setup_handle(socket, type, options); };
    // Invariant: only a client socket can still be connecting. A server session is made from
    // 'connection'/'secureConnection', with the transport already up; the TLS server socket keeps
    // secureConnecting=true after its handshake (tls/runtime/index.ts:651 sets it, :1064 clears it
    // for clients only), and waiting for an event it never emits left the session without onData.
    const secureConnecting = type !== __NTSC_HTTP2_SESSION_SERVER && __ntsc_http2_get(socket, "secureConnecting") === true;
    if (type !== __NTSC_HTTP2_SESSION_SERVER && (socket.connecting || secureConnecting)) {
      const connectEvent = __ntsc_http2_get(socket, "encrypted") === true ? "secureConnect" : "connect";
      socket.once(connectEvent, (): void => {
        try {
          setup();
        } catch (error) {
          socket.destroy(error);
        }
      });
    } else {
      setup();
    }

    __ntsc_http2_later((): void => {
      // Bytes the socket read before the session took it.
      if (this.__ntsc_engine !== null && socket._readableState.length > 0) {
        let chunk = socket.read();
        while (chunk !== null && chunk !== undefined) {
          this.__ntsc_receive(chunk);
          chunk = socket.read();
        }
      }
    });
  }

  /** Node's setupHandle: the engine on the socket, the first SETTINGS, then 'connect'. */
  __ntsc_setup_handle(socket: __ntsc_net_Socket, type: number, options: unknown): void {
    if (this.destroyed) {
      __ntsc_http2_later((): void => { this.emit("connect", this, socket); });
      return;
    }
    this.__ntsc_state.flags |= __NTSC_HTTP2_SESSION_FLAGS_READY;
    const host = new Http2EngineHost();
    const engine = new Http2Engine(type === __NTSC_HTTP2_SESSION_SERVER, host);
    this.__ntsc_engine = engine;
    __ntsc_http2_apply_options(engine, options);
    __ntsc_http2_bind_host(this, host);
    const onData = (chunk: unknown): void => {
      const outer = this.__ntsc_from_loop;
      this.__ntsc_from_loop = true;
      try {
        this.__ntsc_receive(chunk);
      } finally {
        this.__ntsc_from_loop = outer;
      }
    };
    this.__ntsc_on_data = onData;
    socket.on("data", onData);
    if (__ntsc_http2_get(socket, "encrypted") === true) {
      this.__ntsc_alpn = __ntsc_http2_get(socket, "alpnProtocol") as string | false;
      this.__ntsc_encrypted = true;
    } else {
      this.__ntsc_alpn = "h2c";
      this.__ntsc_encrypted = false;
    }
    const settings = __ntsc_http2_get(options, "settings");
    this.settings(typeof settings === "object" && settings !== null ? settings : {});
    if (type === __NTSC_HTTP2_SESSION_SERVER) {
      const origins = __ntsc_http2_get(options, "origins");
      if (Array.isArray(origins)) this.__ntsc_origin_list(origins as unknown[]);
    }
    __ntsc_http2_later((): void => { this.emit("connect", this, socket); });
  }

  /** Node's OnStreamRead: bytes into the engine, then what it has to send. */
  __ntsc_receive(chunk: unknown): void {
    const engine = this.__ntsc_engine;
    if (engine === null || this.destroyed && engine.terminated) return;
    const bytes = __ntsc_http2_chunk_bytes(chunk, "buffer");
    let result = 0;
    try {
      result = engine.receive(bytes);
    } finally {
      bytes.close();
    }
    if (result < 0) {
      this.__ntsc_on_internal_error(result);
      return;
    }
    this.__ntsc_flush();
  }

  __ntsc_on_internal_error(code: number, custom?: string): void {
    this.destroy(new __ntsc_http2_NghttpError(code, custom));
  }

  /** Node's MaybeScheduleWrite: one write per turn of the loop (an immediate). */
  __ntsc_schedule_write(): void {
    if (this.__ntsc_write_scheduled) return;
    this.__ntsc_write_scheduled = true;
    __ntsc_http2_set_immediate((): void => {
      this.__ntsc_write_scheduled = false;
      const outer = this.__ntsc_from_loop;
      this.__ntsc_from_loop = true;
      try {
        this.__ntsc_flush();
      } finally {
        this.__ntsc_from_loop = outer;
      }
    });
  }

  /** Node's SendPendingData: the engine's output to the socket; the write callbacks after it is written. */
  __ntsc_flush(): void {
    const engine = this.__ntsc_engine;
    const socket = this.__ntsc_socket;
    if (engine === null || socket === undefined) return;
    // SendPendingData: not again while a write is in flight (OnStreamAfterWrite schedules the next).
    if (this.__ntsc_sending) return;
    this.__ntsc_sent = [];
    const out = engine.takeOutput();
    const tokens = this.__ntsc_sent;
    this.__ntsc_sent = [];
    if (out === null) {
      if (tokens.length > 0) this.__ntsc_complete(tokens);
      this.__ntsc_maybe_graceful();
      return;
    }
    const pieces = engine.pieces;
    engine.pieces = [];
    // A libuv socket gets the buffers in one writev; any other stream gets them
    // one write each, corked (JSStreamSocket.doWrite).
    const buffers: __ntsc_buffer_Buffer[] = [];
    const jsStream = !(socket instanceof __ntsc_net_Socket);
    if (!jsStream || pieces.length < 2) {
      __ntsc_array_push_native(buffers, __ntsc_http2_bytes_to_buffer(out, 0, out.length));
    } else {
      let start = 0;
      for (let i = 0; i < pieces.length; i++) {
        __ntsc_array_push_native(buffers, __ntsc_http2_bytes_to_buffer(out, start, pieces[i]! - start));
        start = pieces[i]!;
      }
      if (start < out.length) __ntsc_array_push_native(buffers, __ntsc_http2_bytes_to_buffer(out, start, out.length - start));
    }
    out.close();
    if (socket.destroyed || !__ntsc_stream_is_writable(socket)) {
      this.__ntsc_complete(tokens);
      return;
    }
    this.__ntsc_writes_in_progress += 1;
    // A libuv write completes at once for Node (ClearOutgoing in SendPendingData); a JS stream's later.
    if (jsStream) this.__ntsc_sending = true;
    let pending = buffers.length;
    const written = (): void => {
      pending -= 1;
      if (pending > 0) return;
      if (jsStream) {
        // OnStreamAfterWrite: the graceful-close notice first, then the writes complete.
        this.__ntsc_after_write = 1;
        this.__ntsc_maybe_graceful();
        this.__ntsc_after_write = 0;
        this.__ntsc_sending = false;
      }
      this.__ntsc_writes_in_progress -= 1;
      this.__ntsc_complete(tokens);
      if (this.__ntsc_writes_in_progress === 0 && this.__ntsc_ondone !== null) {
        const done = this.__ntsc_ondone;
        this.__ntsc_ondone = null;
        done();
        return;
      }
      this.__ntsc_maybe_graceful();
      if (jsStream && !this.destroyed && this.__ntsc_engine !== null && this.__ntsc_engine.hasPendingData()) this.__ntsc_schedule_write();
    };
    if (buffers.length === 1) {
      socket.write(buffers[0]!, written);
      return;
    }
    socket.cork();
    for (let i = 0; i < buffers.length; i++) socket.write(buffers[i]!, written);
    socket.uncork();
  }

  /** Completes stream writes (Node's req.oncomplete: kAfterAsyncWrite, then the callback). */
  __ntsc_complete(tokens: number[]): void {
    let index = 0;
    while (index < tokens.length) {
      const request = this.__ntsc_take_request(tokens[index]!);
      index += 1;
      if (request === null) continue;
      const stream = request.stream;
      stream.__ntsc_state.writeQueueSize -= request.bytes;
      this.__ntsc_state.writeQueueSize -= request.bytes;
      request.callback(null);
    }
  }

  __ntsc_add_request(request: __ntsc_http2_WriteRequest): number {
    const token = this.__ntsc_next_token;
    this.__ntsc_next_token += 1;
    __ntsc_array_push_native(this.__ntsc_requests, request);
    __ntsc_array_push_native(this.__ntsc_request_tokens, token);
    return token;
  }

  __ntsc_take_request(token: number): __ntsc_http2_WriteRequest | null {
    let index = 0;
    while (index < this.__ntsc_request_tokens.length) {
      if (this.__ntsc_request_tokens[index] === token) {
        const request = this.__ntsc_requests[index]!;
        const requests: __ntsc_http2_WriteRequest[] = [];
        const tokens: number[] = [];
        let at = 0;
        while (at < this.__ntsc_requests.length) {
          if (at !== index) {
            __ntsc_array_push_native(requests, this.__ntsc_requests[at]!);
            __ntsc_array_push_native(tokens, this.__ntsc_request_tokens[at]!);
          }
          at += 1;
        }
        this.__ntsc_requests = requests;
        this.__ntsc_request_tokens = tokens;
        return request;
      }
      index += 1;
    }
    return null;
  }

  /** setGracefulClose: once nothing is left to send and no stream is open, kMaybeDestroy. */
  __ntsc_maybe_graceful(): void {
    if (!this.__ntsc_graceful_close || this.__ntsc_engine === null) return;
    if (this.__ntsc_writes_in_progress - this.__ntsc_after_write > 0 || this.__ntsc_engine.hasPendingData()) return;
    if (this.__ntsc_engine.streams.length > 0) return;
    this.__ntsc_graceful_close = false;
    this.__ntsc_maybe_destroy(null);
  }

  get encrypted(): boolean | undefined {
    return this.__ntsc_encrypted;
  }

  get alpnProtocol(): string | false | undefined {
    return this.__ntsc_alpn;
  }

  get originSet(): string[] | undefined {
    if (!this.encrypted || this.destroyed) return undefined;
    const set = __ntsc_http2_init_origin_set(this);
    const out: string[] = [];
    let index = 0;
    while (index < set.length) {
      __ntsc_array_push_native(out, set[index]!);
      index += 1;
    }
    return out;
  }

  get connecting(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_SESSION_FLAGS_READY) === 0;
  }

  get closed(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_SESSION_FLAGS_CLOSED) !== 0;
  }

  get destroyed(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_SESSION_FLAGS_DESTROYED) !== 0;
  }

  __ntsc_update_timer(): void {
    if (this.destroyed) return;
    if (this.__ntsc_timeout !== null) this.__ntsc_timeout.refresh();
  }

  setNextStreamID(id: number): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    if (typeof id !== "number") throw __ntsc_errors_invalid_arg_type("id", "of type number", id);
    if (id <= 0 || id > __NTSC_HTTP2_MAX_STREAMS) throw __ntsc_errors_out_of_range("id", "> 0 and <= " + __NTSC_HTTP2_MAX_STREAMS, id);
    if (this.__ntsc_engine !== null) this.__ntsc_engine.nextStreamId = id;
  }

  setLocalWindowSize(windowSize: number): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    __ntsc_http2_validate_int32(windowSize, "windowSize", 0);
    if (this.__ntsc_engine !== null) {
      this.__ntsc_engine.setLocalWindowSize(windowSize);
      this.__ntsc_schedule_write();
    }
  }

  ping(payload?: unknown, callback?: unknown): boolean | undefined {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    if (typeof payload === "function") {
      callback = payload;
      payload = undefined;
    }
    if (payload !== undefined && payload !== null && payload !== false && payload !== 0 && payload !== "") {
      if (!(payload instanceof Uint8Array)) {
        throw __ntsc_errors_invalid_arg_type("payload", "an instance of Buffer, TypedArray, or DataView", payload);
      }
      if ((payload as Uint8Array).length !== 8) {
        throw __ntsc_http2_range_error("ERR_HTTP2_PING_LENGTH", "HTTP2 ping payload must be 8 bytes");
      }
    }
    if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
    const cb = callback as __NtscHttp2Listener;
    if (this.connecting || this.closed) {
      __ntsc_http2_later((): void => { cb(__ntsc_http2_error("ERR_HTTP2_PING_CANCEL", "HTTP2 ping cancelled")); });
      return undefined;
    }
    const engine = this.__ntsc_engine;
    if (engine === null) return false;
    const text = payload instanceof Uint8Array ? __ntsc_buffer_byte_string(payload as Uint8Array) : __ntsc_http2_random_payload();
    const token = this.__ntsc_next_token;
    this.__ntsc_next_token += 1;
    if (!engine.submitPing(text, token)) return false;
    __ntsc_array_push_native(this.__ntsc_ping_callbacks, cb);
    __ntsc_array_push_native(this.__ntsc_ping_tokens, token);
    __ntsc_array_push_native(this.__ntsc_ping_started, __ntsc_http2_now());
    this.__ntsc_schedule_write();
    return true;
  }

  get socket(): __ntsc_net_Socket | undefined {
    return this.__ntsc_socket;
  }

  get type(): number {
    return this.__ntsc_type;
  }

  get goawayCode(): number {
    const code = this.__ntsc_state.goawayCode;
    return code === null || code === 0 ? H2E_NO_ERROR : code;
  }

  get goawayLastStreamID(): number {
    const id = this.__ntsc_state.goawayLastStreamID;
    return id === null ? 0 : id;
  }

  get pendingSettingsAck(): boolean {
    return this.__ntsc_state.pendingAck > 0;
  }

  get state(): __NtscHttp2Headers {
    const engine = this.__ntsc_engine;
    if (this.connecting || this.destroyed || engine === null) return {};
    return {
      effectiveLocalWindowSize: engine.effectiveLocalWindowSize(),
      effectiveRecvDataLength: engine.effectiveRecvDataLength(),
      nextStreamID: engine.nextStreamId,
      localWindowSize: engine.localWindowSize(),
      lastProcStreamID: engine.lastPeerStreamId,
      remoteWindowSize: engine.remoteWindowSize(),
      outboundQueueSize: engine.outboundQueueSize(),
      deflateDynamicTableSize: engine.encoder.size,
      inflateDynamicTableSize: engine.inflateTableSize(),
    };
  }

  get localSettings(): __NtscHttp2Headers {
    const settings = this.__ntsc_local_settings;
    if (settings !== undefined) return settings;
    if (this.destroyed || this.connecting || this.__ntsc_engine === null) return {};
    const out = __ntsc_http2_settings_object(this.__ntsc_engine.local, true);
    this.__ntsc_local_settings = out;
    return out;
  }

  get remoteSettings(): __NtscHttp2Headers {
    const settings = this.__ntsc_remote_settings;
    if (settings !== undefined) return settings;
    if (this.destroyed || this.connecting || this.__ntsc_engine === null) return {};
    const out = __ntsc_http2_settings_object(this.__ntsc_engine.remote, true);
    this.__ntsc_remote_settings = out;
    return out;
  }

  settings(settings: unknown, callback?: unknown): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    __ntsc_http2_assert_object(settings, "settings");
    __ntsc_http2_validate_settings(settings);
    if (callback !== undefined && callback !== null && callback !== false && callback !== 0 && callback !== "") {
      if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
    }
    this.__ntsc_state.pendingAck += 1;
    const copy = __ntsc_http2_copy_headers(settings);
    const cb = typeof callback === "function" ? callback as __NtscHttp2Listener : null;
    const submit = (): void => { this.__ntsc_submit_settings(copy, cb); };
    if (this.connecting) {
      this.once("connect", submit);
      return;
    }
    submit();
  }

  __ntsc_submit_settings(settings: __NtscHttp2Headers, callback: __NtscHttp2Listener | null): void {
    if (this.destroyed) return;
    this.__ntsc_update_timer();
    const engine = this.__ntsc_engine;
    if (engine === null) return;
    const token = this.__ntsc_next_token;
    this.__ntsc_next_token += 1;
    if (engine.submitSettings(__ntsc_http2_settings_entries(settings), token) !== 0) {
      this.destroy(__ntsc_http2_error("ERR_HTTP2_MAX_PENDING_SETTINGS_ACK", "Maximum number of pending settings acknowledgements"));
      return;
    }
    __ntsc_array_push_native(this.__ntsc_settings_callbacks, callback);
    __ntsc_array_push_native(this.__ntsc_settings_tokens, token);
    __ntsc_array_push_native(this.__ntsc_settings_started, __ntsc_http2_now());
    this.__ntsc_schedule_write();
  }

  /** settingsCallback: an acknowledged (or canceled) SETTINGS. */
  __ntsc_settings_done(token: number, ack: boolean): void {
    let index = 0;
    while (index < this.__ntsc_settings_tokens.length && this.__ntsc_settings_tokens[index] !== token) index += 1;
    if (index >= this.__ntsc_settings_tokens.length) return;
    const callback = this.__ntsc_settings_callbacks[index]!;
    const duration = __ntsc_http2_now() - this.__ntsc_settings_started[index]!;
    this.__ntsc_settings_callbacks = __ntsc_http2_without(this.__ntsc_settings_callbacks, index);
    this.__ntsc_settings_tokens = __ntsc_http2_without(this.__ntsc_settings_tokens, index);
    this.__ntsc_settings_started = __ntsc_http2_without(this.__ntsc_settings_started, index);
    this.__ntsc_state.pendingAck -= 1;
    this.__ntsc_local_settings = undefined;
    if (ack) {
      const settings = this.localSettings;
      if (callback !== null) callback(null, settings, duration);
      this.emit("localSettings", settings);
    } else if (callback !== null) {
      callback(__ntsc_http2_error("ERR_HTTP2_SETTINGS_CANCEL", "HTTP2 session settings canceled"));
    }
  }

  __ntsc_ping_done(token: number, ack: boolean, payload: string): void {
    let index = 0;
    while (index < this.__ntsc_ping_tokens.length && this.__ntsc_ping_tokens[index] !== token) index += 1;
    if (index >= this.__ntsc_ping_tokens.length) return;
    const callback = this.__ntsc_ping_callbacks[index]!;
    const duration = __ntsc_http2_now() - this.__ntsc_ping_started[index]!;
    this.__ntsc_ping_callbacks = __ntsc_http2_without(this.__ntsc_ping_callbacks, index);
    this.__ntsc_ping_tokens = __ntsc_http2_without(this.__ntsc_ping_tokens, index);
    this.__ntsc_ping_started = __ntsc_http2_without(this.__ntsc_ping_started, index);
    if (ack) callback(null, duration, __ntsc_http2_text_buffer(payload));
    else callback(__ntsc_http2_error("ERR_HTTP2_PING_CANCEL", "HTTP2 ping cancelled"));
  }

  goaway(code?: unknown, lastStreamID?: unknown, opaqueData?: unknown): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    const errorCode = code === undefined ? H2E_NO_ERROR : code;
    const last = lastStreamID === undefined ? 0 : lastStreamID;
    if (opaqueData !== undefined && !(opaqueData instanceof Uint8Array)) {
      throw __ntsc_errors_invalid_arg_type("opaqueData", "an instance of Buffer, TypedArray, or DataView", opaqueData);
    }
    if (typeof errorCode !== "number") throw __ntsc_errors_invalid_arg_type("code", "of type number", errorCode);
    if (typeof last !== "number") throw __ntsc_errors_invalid_arg_type("lastStreamID", "of type number", last);
    const opaque = opaqueData === undefined ? "" : __ntsc_buffer_byte_string(opaqueData as Uint8Array);
    const submit = (): void => {
      if (this.destroyed) return;
      this.__ntsc_update_timer();
      const engine = this.__ntsc_engine;
      if (engine === null) return;
      engine.submitGoaway(errorCode as number, (last as number) <= 0 ? engine.lastPeerStreamId : last as number, opaque);
      this.__ntsc_schedule_write();
    };
    if (this.connecting) {
      this.once("connect", submit);
      return;
    }
    submit();
  }

  destroy(error?: unknown, code?: number): void {
    if (this.destroyed) return;
    let errorValue: unknown = error === undefined ? H2E_NO_ERROR : error;
    let codeValue = code;
    if (typeof errorValue === "number") {
      codeValue = errorValue;
      errorValue = codeValue !== H2E_NO_ERROR
        ? __ntsc_http2_error("ERR_HTTP2_SESSION_ERROR", "Session closed with error code " + codeValue)
        : undefined;
    }
    if (codeValue === undefined && errorValue !== undefined && errorValue !== null) codeValue = H2E_INTERNAL_ERROR;
    __ntsc_http2_close_session(this, codeValue === undefined ? H2E_NO_ERROR : codeValue, errorValue);
  }

  close(callback?: unknown): void {
    if (this.closed || this.destroyed) return;
    this.__ntsc_state.flags |= __NTSC_HTTP2_SESSION_FLAGS_CLOSED;
    if (typeof callback === "function") this.once("close", callback as __NtscHttp2Listener);
    this.goaway();
    if (this.__ntsc_engine !== null) this.__ntsc_graceful_close = true;
    this.__ntsc_maybe_destroy(null);
  }

  __ntsc_maybe_destroy(error: unknown): void {
    if (error === null || error === undefined) {
      const engine = this.__ntsc_engine;
      const pending = engine !== null && (engine.hasPendingData() || this.__ntsc_writes_in_progress - this.__ntsc_after_write > 0);
      const state = this.__ntsc_state;
      if (!this.closed || state.streams.length > 0 || state.pendingStreams.length > 0 || pending) {
        if (pending && this.closed) this.__ntsc_graceful_close = true;
        return;
      }
    }
    this.destroy(error === null ? undefined : error);
  }

  __ntsc_on_timeout(): void {
    __ntsc_http2_call_timeout(this, this);
  }

  setTimeout(msecs: number, callback?: unknown): this {
    __ntsc_http2_set_stream_timeout(this, msecs, callback);
    return this;
  }

  ref(): void {
    if (this.__ntsc_socket !== undefined) this.__ntsc_socket.ref();
  }

  unref(): void {
    if (this.__ntsc_socket !== undefined) this.__ntsc_socket.unref();
  }

  /** Node's origin(...origins) body. */
  __ntsc_origin_list(origins: unknown[]): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    if (origins.length === 0) return;
    const list: string[] = [];
    let length = 0;
    let index = 0;
    while (index < origins.length) {
      let origin: unknown = origins[index];
      if (typeof origin === "string") origin = __ntsc_http2_url_origin(origin as string);
      else if (origin !== null && origin !== undefined && typeof origin === "object") origin = __ntsc_http2_get(origin, "origin");
      if (typeof origin !== "string") throw __ntsc_errors_invalid_arg_type("origin", "of type string", origin);
      if (origin === "null") throw __ntsc_http2_type_error("ERR_HTTP2_INVALID_ORIGIN", "HTTP/2 ORIGIN frames require a valid origin");
      __ntsc_array_push_native(list, origin as string);
      length += (origin as string).byteLength;
      index += 1;
    }
    if (length > 16382) throw __ntsc_http2_type_error("ERR_HTTP2_ORIGIN_LENGTH", "HTTP/2 ORIGIN frames are limited to 16382 bytes");
    if (this.__ntsc_engine !== null) {
      this.__ntsc_engine.submitOrigin(list);
      this.__ntsc_schedule_write();
    }
  }
}

function __ntsc_http2_without<T>(items: T[], at: number): T[] {
  const out: T[] = [];
  let index = 0;
  while (index < items.length) {
    if (index !== at) __ntsc_array_push_native(out, items[index]!);
    index += 1;
  }
  return out;
}

function __ntsc_http2_now(): number {
  return __ntsc_perf_now_native();
}

/** Node sends 8 random bytes when ping() has no payload. */
function __ntsc_http2_random_payload(): string {
  const bytes = new __ntsc_buffer_Buffer(8);
  let index = 0;
  while (index < 8) {
    bytes[index] = Math.floor(Math.random() * 256);
    index += 1;
  }
  return __ntsc_buffer_byte_string(bytes);
}

function __ntsc_http2_validate_int32(value: unknown, name: string, min: number): void {
  if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type(name, "of type number", value);
  if (Math.floor(value) !== value) throw __ntsc_errors_out_of_range(name, "an integer", value);
  if (value < min || value > 2147483647) throw __ntsc_errors_out_of_range(name, ">= " + min + " && <= 2147483647", value);
}

/** getURLOrigin of a string. */
export function __ntsc_http2_url_origin(text: string): string {
  const at = text.byteIndexOf("://");
  if (at <= 0) return "null";
  const scheme = text.byteSlice(0, at).toLowerCase();
  if (scheme !== "http" && scheme !== "https" && scheme !== "ws" && scheme !== "wss" && scheme !== "ftp") return "null";
  let rest = text.byteSlice(at + 3);
  let end = rest.byteLength;
  const cut = ["/", "?", "#"];
  let index = 0;
  while (index < cut.length) {
    const position = rest.byteIndexOf(cut[index]!);
    if (position >= 0 && position < end) end = position;
    index += 1;
  }
  rest = rest.byteSlice(0, end);
  const userinfo = rest.byteLastIndexOf("@");
  if (userinfo >= 0) rest = rest.byteSlice(userinfo + 1);
  if (rest.byteLength === 0) return "null";
  let host = rest.toLowerCase();
  const colon = host.byteLastIndexOf(":");
  if (colon >= 0 && host.byteIndexOf("]") < colon) {
    const port = host.byteSlice(colon + 1);
    if ((scheme === "http" || scheme === "ws") && port === "80" || (scheme === "https" || scheme === "wss") && port === "443" || port === "") {
      host = host.byteSlice(0, colon);
    }
  }
  return scheme + "://" + host;
}

function __ntsc_http2_init_origin_set(session: __ntsc_http2_Http2Session): string[] {
  let set = session.__ntsc_state.originSet;
  if (set === null) {
    set = [];
    session.__ntsc_state.originSet = set;
    const socket = session.__ntsc_socket;
    let hostName: unknown = __ntsc_http2_get(socket, "servername");
    if (hostName === null || hostName === false || hostName === undefined) {
      const family = __ntsc_http2_get(socket, "remoteFamily");
      const address = "" + __ntsc_http2_get(socket, "remoteAddress");
      hostName = family === "IPv6" ? "[" + address + "]" : address;
    }
    let origin = "https://" + hostName;
    const port = __ntsc_http2_get(socket, "remotePort");
    if (port !== null && port !== undefined) origin += ":" + port;
    __ntsc_array_push_native(set, __ntsc_http2_url_origin(origin));
  }
  return set;
}

function __ntsc_http2_apply_options(engine: Http2Engine, options: unknown): void {
  const pairs = __ntsc_http2_get(options, "maxHeaderListPairs");
  if (typeof pairs === "number") engine.maxHeaderListPairs = pairs < 4 ? 4 : pairs;
  const pings = __ntsc_http2_get(options, "maxOutstandingPings");
  if (typeof pings === "number") engine.maxOutstandingPings = pings;
  const settings = __ntsc_http2_get(options, "maxOutstandingSettings");
  if (typeof settings === "number") engine.maxOutstandingSettings = settings < 1 ? 1 : settings;
  const reserved = __ntsc_http2_get(options, "maxReservedRemoteStreams");
  if (typeof reserved === "number") engine.maxReservedRemoteStreams = reserved;
  const peer = __ntsc_http2_get(options, "peerMaxConcurrentStreams");
  if (typeof peer === "number") {
    engine.peerMaxConcurrentStreams = peer;
    engine.remote.maxConcurrentStreams = peer;
  }
  const blockLength = __ntsc_http2_get(options, "maxSendHeaderBlockLength");
  if (typeof blockLength === "number") engine.maxSendHeaderBlockLength = blockLength;
  const maxSettings = __ntsc_http2_get(options, "maxSettings");
  if (typeof maxSettings === "number") engine.maxSettings = maxSettings < 1 ? 1 : maxSettings;
  const deflate = __ntsc_http2_get(options, "maxDeflateDynamicTableSize");
  if (typeof deflate === "number") engine.encoder = new HpackEncoder(deflate >>> 0);
  // updateOptionsBuffer stores it in a Uint32Array.
  const padding = __ntsc_http2_get(options, "paddingStrategy");
  if (typeof padding === "number") engine.paddingStrategy = padding >>> 0;
}

/** After a callback into JS from the loop: nextTick jobs and promise continuations run (MakeCallback). */
function __ntsc_http2_after_callback(session: __ntsc_http2_Http2Session): void {
  if (session.__ntsc_from_loop) __ntsc_process_drain_jobs();
}

/** The engine's callbacks: Node's onSessionHeaders, onStreamClose, onSettings... */
function __ntsc_http2_bind_host(session: __ntsc_http2_Http2Session, host: Http2EngineHost): void {
  __ntsc_http2_bind_host_raw(session, host);
  const headers = host.onHeaders;
  host.onHeaders = (id: number, category: number, flags: number, flat: string[], never: string[]): void => {
    headers(id, category, flags, flat, never);
    __ntsc_http2_after_callback(session);
  };
  const data = host.onData;
  host.onData = (id: number, payload: Bytes, start: number, length: number): void => {
    data(id, payload, start, length);
    __ntsc_http2_after_callback(session);
  };
  const end = host.onStreamEnd;
  host.onStreamEnd = (id: number): void => {
    end(id);
    __ntsc_http2_after_callback(session);
  };
  const close = host.onStreamClose;
  host.onStreamClose = (id: number, code: number): void => {
    close(id, code);
    __ntsc_http2_after_callback(session);
  };
  const settings = host.onSettings;
  host.onSettings = (): void => {
    settings();
    __ntsc_http2_after_callback(session);
  };
  const settingsAck = host.onSettingsAck;
  host.onSettingsAck = (token: number, ack: boolean): void => {
    settingsAck(token, ack);
    __ntsc_http2_after_callback(session);
  };
  const ping = host.onPing;
  host.onPing = (payload: string): void => {
    ping(payload);
    __ntsc_http2_after_callback(session);
  };
  const pingAck = host.onPingAck;
  host.onPingAck = (token: number, ack: boolean, payload: string): void => {
    pingAck(token, ack, payload);
    __ntsc_http2_after_callback(session);
  };
  const goaway = host.onGoaway;
  host.onGoaway = (code: number, lastStreamId: number, opaque: string): void => {
    goaway(code, lastStreamId, opaque);
    __ntsc_http2_after_callback(session);
  };
  const priority = host.onPriority;
  host.onPriority = (id: number, parent: number, weight: number, exclusive: boolean): void => {
    priority(id, parent, weight, exclusive);
    __ntsc_http2_after_callback(session);
  };
  const frameError = host.onFrameError;
  host.onFrameError = (id: number, type: number, code: number): void => {
    frameError(id, type, code);
    __ntsc_http2_after_callback(session);
  };
  const invalid = host.onInvalidFrame;
  host.onInvalidFrame = (id: number, type: number, code: number): void => {
    invalid(id, type, code);
    __ntsc_http2_after_callback(session);
  };
  const altsvc = host.onAltSvc;
  host.onAltSvc = (id: number, origin: string, value: string): void => {
    altsvc(id, origin, value);
    __ntsc_http2_after_callback(session);
  };
  const origin = host.onOrigin;
  host.onOrigin = (origins: string[]): void => {
    origin(origins);
    __ntsc_http2_after_callback(session);
  };
  const trailers = host.onWantTrailers;
  host.onWantTrailers = (id: number): void => {
    trailers(id);
    __ntsc_http2_after_callback(session);
  };
}

function __ntsc_http2_bind_host_raw(session: __ntsc_http2_Http2Session, host: Http2EngineHost): void {
  host.onWantWrite = (): void => { session.__ntsc_schedule_write(); };
  host.onHeaders = (id: number, category: number, flags: number, flat: string[], never: string[]): void => {
    __ntsc_http2_on_session_headers(session, id, category, flags, flat, never);
  };
  host.onData = (id: number, payload: Bytes, start: number, length: number): void => {
    const stream = session.__ntsc_state.find(id);
    if (stream === null || stream.destroyed) {
      if (session.__ntsc_engine !== null) session.__ntsc_engine.consume(id, length);
      return;
    }
    stream.__ntsc_on_read(__ntsc_http2_bytes_to_buffer(payload, start, length), length);
  };
  host.onStreamEnd = (id: number): void => {
    const stream = session.__ntsc_state.find(id);
    if (stream !== null) stream.__ntsc_on_eof();
  };
  host.onStreamClose = (id: number, code: number): void => {
    const stream = session.__ntsc_state.find(id);
    if (stream !== null) __ntsc_http2_on_stream_close(stream, code);
  };
  host.onSettings = (): void => {
    if (session.destroyed) return;
    session.__ntsc_update_timer();
    session.__ntsc_remote_settings = undefined;
    session.emit("remoteSettings", session.remoteSettings);
  };
  host.onSettingsAck = (token: number, ack: boolean): void => { session.__ntsc_settings_done(token, ack); };
  host.onPing = (payload: string): void => {
    if (session.destroyed) return;
    session.__ntsc_update_timer();
    session.emit("ping", __ntsc_http2_text_buffer(payload));
  };
  host.onPingAck = (token: number, ack: boolean, payload: string): void => { session.__ntsc_ping_done(token, ack, payload); };
  host.onGoaway = (code: number, lastStreamId: number, opaque: string): void => {
    if (session.destroyed) return;
    const state = session.__ntsc_state;
    state.goawayCode = code;
    state.goawayLastStreamID = lastStreamId;
    session.emit("goaway", code, lastStreamId, __ntsc_http2_text_buffer(opaque));
    if (code === H2E_NO_ERROR) session.close();
    else session.destroy(__ntsc_http2_error("ERR_HTTP2_SESSION_ERROR", "Session closed with error code " + code), H2E_NO_ERROR);
  };
  host.onPriority = (id: number, parent: number, weight: number, exclusive: boolean): void => {
    if (session.destroyed) return;
    const stream = session.__ntsc_state.find(id);
    if (stream !== null) {
      if (!stream.destroyed) {
        stream.__ntsc_update_timer();
        stream.emit("priority", id, parent, weight, exclusive);
      }
    } else {
      session.__ntsc_update_timer();
      session.emit("priority", id, parent, weight, exclusive);
    }
  };
  host.onFrameError = (id: number, type: number, code: number): void => {
    if (session.destroyed) return;
    const stream = session.__ntsc_state.find(id);
    if (stream !== null) {
      stream.__ntsc_update_timer();
      stream.emit("frameError", type, code, id);
    } else {
      session.__ntsc_update_timer();
      session.emit("frameError", type, code, id);
    }
    __ntsc_http2_set_immediate((): void => {
      if (stream !== null) stream.close(code < 0 ? H2E_INTERNAL_ERROR : code);
      session.close();
    });
  };
  host.onInvalidFrame = (id: number, type: number, libraryCode: number): void => {
    // node_http2.cc OnInvalidFrame / OnNghttpError.
    if (libraryCode === H2E_ERR_SETTINGS_EXPECTED) {
      session.__ntsc_on_internal_error(H2E_ERR_PROTO);
      return;
    }
    session.__ntsc_invalid_frames += 1;
    if (session.__ntsc_invalid_frames > session.__ntsc_max_invalid_frames) {
      session.__ntsc_on_internal_error(-902, "ERR_HTTP2_TOO_MANY_INVALID_FRAMES");
      return;
    }
    if (libraryCode <= -900 || libraryCode === H2E_ERR_STREAM_CLOSED || libraryCode === H2E_ERR_PROTO) {
      session.__ntsc_on_internal_error(libraryCode);
    }
  };
  host.onAltSvc = (id: number, origin: string, value: string): void => {
    if (session.destroyed) return;
    session.__ntsc_update_timer();
    session.emit("altsvc", value, origin, id);
  };
  host.onOrigin = (origins: string[]): void => {
    if (session.destroyed) return;
    session.__ntsc_update_timer();
    if (!session.encrypted) return;
    const set = __ntsc_http2_init_origin_set(session);
    let index = 0;
    while (index < origins.length) {
      __ntsc_array_push_native(set, origins[index]!);
      index += 1;
    }
    session.emit("origin", origins);
  };
  host.onWantTrailers = (id: number): void => {
    const stream = session.__ntsc_state.find(id);
    if (stream === null) return;
    stream.__ntsc_state.trailersReady = true;
    if (stream.destroyed || stream.closed) return;
    if (!stream.emit("wantTrailers")) stream.sendTrailers({});
  };
  host.onDataSent = (id: number, token: number): void => {
    __ntsc_array_push_native(session.__ntsc_sent, token);
  };
}

/** Node's onSessionHeaders. */
function __ntsc_http2_on_session_headers(session: __ntsc_http2_Http2Session, id: number, category: number, flags: number, flat: string[], never: string[]): void {
  if (session.destroyed) return;
  const type = session.__ntsc_type;
  session.__ntsc_update_timer();
  const endOfStream = (flags & __NTSC_HTTP2_FLAG_END_STREAM) !== 0;
  let stream = session.__ntsc_state.find(id);
  const obj = __ntsc_http2_header_object(flat, never);
  const raw: unknown[] = [];
  let index = 0;
  while (index < flat.length) {
    __ntsc_array_push_native(raw, flat[index]!);
    index += 1;
  }
  if (stream === null) {
    if (session.closed) {
      if (session.__ntsc_engine !== null) session.__ntsc_engine.submitRstStream(id, H2E_REFUSED_STREAM);
      return;
    }
    let created: __ntsc_http2_Http2Stream;
    if (type === __NTSC_HTTP2_SESSION_SERVER) {
      created = new __ntsc_http2_ServerHttp2Stream(session, id, {}, obj);
      if (endOfStream) created.push(null);
      if (obj[":method"] === "HEAD") {
        created.end();
        created.__ntsc_state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HEAD_REQUEST;
      }
    } else {
      created = new __ntsc_http2_ClientHttp2Stream(session, id, {});
      if (endOfStream) created.push(null);
      created.end();
    }
    if (endOfStream) created.__ntsc_state.endAfterHeaders = true;
    const target = created;
    __ntsc_http2_later((): void => { session.emit("stream", target, obj, flags, raw); });
    stream = created;
  } else {
    let event: string;
    const status = obj[":status"];
    if (category === H2E_HCAT_RESPONSE) {
      if (!endOfStream && status !== undefined && (status as number) >= 100 && (status as number) < 200) event = "headers";
      else event = "response";
    } else if (category === H2E_HCAT_PUSH_RESPONSE) {
      event = "push";
    } else if (status !== undefined && (status as number) >= 200) {
      event = "response";
    } else {
      event = endOfStream ? "trailers" : "headers";
    }
    if (status === 421) {
      const set = __ntsc_http2_init_origin_set(session);
      session.__ntsc_state.originSet = __ntsc_http2_without_text(set, stream.__ntsc_origin);
    }
    const target = stream;
    __ntsc_http2_later((): void => { target.emit(event, obj, flags, raw); });
  }
  if (endOfStream) stream.push(null);
}

function __ntsc_http2_without_text(items: string[], value: string): string[] {
  const out: string[] = [];
  let index = 0;
  while (index < items.length) {
    if (items[index] !== value) __ntsc_array_push_native(out, items[index]!);
    index += 1;
  }
  return out;
}

/** Node's onStreamClose. */
function __ntsc_http2_on_stream_close(stream: __ntsc_http2_Http2Stream, code: number): void {
  if (stream.destroyed) return;
  if (!stream.closed) __ntsc_http2_close_stream(stream, code, __NTSC_HTTP2_NO_RST_STREAM);
  stream.__ntsc_handle_closed = true;
  if (!__ntsc_stream_is_readable(stream) || code !== H2E_NO_ERROR) {
    stream.destroy();
  } else {
    stream.on("end", (): void => { stream.__ntsc_maybe_destroy(H2E_NO_ERROR); });
    stream.push(null);
    const session = stream.__ntsc_session;
    if (session !== undefined && session.__ntsc_type === __NTSC_HTTP2_SESSION_SERVER && !stream.__ntsc_state.didRead && stream._readableState.flowing === null) {
      stream.resume();
    } else {
      stream.read(0);
    }
  }
}

function __ntsc_http2_emit_close(session: __ntsc_http2_Http2Session, error: unknown): void {
  if (error !== undefined && error !== null) session.emit("error", error);
  session.emit("close");
}

function __ntsc_http2_cleanup_session(session: __ntsc_http2_Http2Session): void {
  const socket = session.__ntsc_socket;
  const engine = session.__ntsc_engine;
  session.__ntsc_socket = undefined;
  session.__ntsc_engine = null;
  if (engine !== null) engine.close();
  if (socket !== undefined) {
    __ntsc_http2_set(socket, "__ntsc_http2_session", undefined);
    __ntsc_http2_set(socket, "__ntsc_http2_server", undefined);
    if (session.__ntsc_on_data !== null) socket.removeListener("data", session.__ntsc_on_data);
  }
}

function __ntsc_http2_finish_session_close(session: __ntsc_http2_Http2Session, error: unknown): void {
  const socket = session.__ntsc_socket;
  __ntsc_http2_cleanup_session(session);
  if (socket !== undefined && !socket.destroyed) {
    socket.on("close", (): void => { __ntsc_http2_emit_close(session, error); });
    if (session.closed) socket.resume();
    socket.end((): void => {
      if (!session.closed) {
        __ntsc_http2_set_immediate((): void => { socket.destroy(error === undefined ? undefined : error); });
      }
    });
  } else {
    __ntsc_http2_later((): void => { __ntsc_http2_emit_close(session, error); });
  }
}

/** Node's closeSession. */
function __ntsc_http2_close_session(session: __ntsc_http2_Http2Session, code: number, error: unknown): void {
  const state = session.__ntsc_state;
  state.flags |= __NTSC_HTTP2_SESSION_FLAGS_DESTROYED;
  state.destroyCode = code;
  session.setTimeout(0);
  session.removeAllListeners("timeout");
  if (state.pendingStreams.length > 0 || state.streams.length > 0) {
    const cancel = __ntsc_http2_stream_cancel(error);
    const pending = state.pendingStreams;
    let index = 0;
    while (index < pending.length) {
      pending[index]!.destroy(cancel);
      index += 1;
    }
    const streams = state.streams;
    index = 0;
    while (index < streams.length) {
      streams[index]!.destroy(error === undefined ? undefined : error);
      index += 1;
    }
  }
  // Pending SETTINGS and PINGs are canceled with the session.
  while (session.__ntsc_settings_tokens.length > 0) session.__ntsc_settings_done(session.__ntsc_settings_tokens[0]!, false);
  while (session.__ntsc_ping_tokens.length > 0) session.__ntsc_ping_done(session.__ntsc_ping_tokens[0]!, false, "");
  const socket = session.__ntsc_socket;
  const engine = session.__ntsc_engine;
  if (engine !== null) {
    session.__ntsc_ondone = (): void => { __ntsc_http2_finish_session_close(session, error); };
    // Http2Session::Close: the terminating GOAWAY when the socket is still there.
    if (socket !== undefined && !socket.destroyed) {
      engine.terminate(code);
      session.__ntsc_flush();
    }
    if (session.__ntsc_writes_in_progress === 0 && session.__ntsc_ondone !== null) {
      const done = session.__ntsc_ondone;
      session.__ntsc_ondone = null;
      done();
    }
  } else {
    __ntsc_http2_finish_session_close(session, error);
  }
}

function __ntsc_http2_socket_on_error(socket: __ntsc_net_Socket, error: unknown): void {
  const session = __ntsc_http2_get(socket, "__ntsc_http2_session");
  if (session instanceof __ntsc_http2_Http2Session) {
    if (__ntsc_http2_get(error, "code") === "ECONNRESET" && session.__ntsc_state.goawayCode !== null) {
      session.destroy();
      return;
    }
    session.destroy(error);
  }
}

function __ntsc_http2_socket_on_close(socket: __ntsc_net_Socket): void {
  const session = __ntsc_http2_get(socket, "__ntsc_http2_session");
  if (session instanceof __ntsc_http2_Http2Session) {
    const error = session.connecting ? __ntsc_http2_error("ERR_SOCKET_CLOSED", "Socket is closed") : null;
    const state = session.__ntsc_state;
    const streams = state.streams;
    let index = 0;
    while (index < streams.length) {
      streams[index]!.close(H2E_CANCEL);
      index += 1;
    }
    const pending = state.pendingStreams;
    index = 0;
    while (index < pending.length) {
      pending[index]!.close(H2E_CANCEL);
      index += 1;
    }
    session.close();
    __ntsc_http2_close_session(session, H2E_NO_ERROR, error === null ? undefined : error);
  }
}

export class __ntsc_http2_ServerHttp2Session extends __ntsc_http2_Http2Session {
  constructor(options: unknown, socket: __ntsc_net_Socket, server: EventEmitter | undefined) {
    super(__NTSC_HTTP2_SESSION_SERVER, options, socket);
    this.__ntsc_server = server;
  }

  get server(): EventEmitter | undefined {
    return this.__ntsc_server;
  }

  altsvc(alt: unknown, originOrStream?: unknown): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    let stream = 0;
    let origin: unknown = undefined;
    if (typeof originOrStream === "string") {
      origin = __ntsc_http2_url_origin(originOrStream);
      if (origin === "null") throw __ntsc_http2_type_error("ERR_HTTP2_ALTSVC_INVALID_ORIGIN", "HTTP/2 ALTSVC frames require a valid origin");
    } else if (typeof originOrStream === "number") {
      if (originOrStream >>> 0 !== originOrStream || originOrStream === 0) {
        throw __ntsc_errors_out_of_range("originOrStream", "> 0 && < 4294967296", originOrStream);
      }
      stream = originOrStream;
    } else if (originOrStream !== undefined) {
      if (originOrStream !== null && typeof originOrStream === "object") origin = __ntsc_http2_get(originOrStream, "origin");
      if (typeof origin !== "string") {
        throw __ntsc_errors_invalid_arg_type("originOrStream", "one of type string or number or an instance of URL or Object", originOrStream);
      } else if (origin === "null" || (origin as string).byteLength === 0) {
        throw __ntsc_http2_type_error("ERR_HTTP2_ALTSVC_INVALID_ORIGIN", "HTTP/2 ALTSVC frames require a valid origin");
      }
    }
    if (typeof alt !== "string") throw __ntsc_errors_invalid_arg_type("alt", "of type string", alt);
    if (!__ntsc_http2_quoted_string(alt)) {
      throw __ntsc_http2_type_error("ERR_INVALID_CHAR", "Invalid character in alt");
    }
    if (alt.byteLength + (origin !== undefined ? (origin as string).byteLength : 0) > 16382) {
      throw __ntsc_http2_type_error("ERR_HTTP2_ALTSVC_LENGTH", "HTTP/2 ALTSVC frames are limited to 16382 bytes");
    }
    if (this.__ntsc_engine !== null) {
      this.__ntsc_engine.submitAltsvc(stream, origin === undefined ? "" : origin as string, alt);
      this.__ntsc_schedule_write();
    }
  }

  origin(...origins: unknown[]): void {
    this.__ntsc_origin_list(origins);
  }
}

/** kQuotedString: /^[\x09\x20-\x5b\x5d-\x7e\x80-\xff]*$/ */
function __ntsc_http2_quoted_string(text: string): boolean {
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (!(code === 9 || code >= 0x20 && code <= 0x5b || code >= 0x5d && code <= 0x7e || code >= 0x80)) return false;
    index += 1;
  }
  return true;
}

export class __ntsc_http2_ClientHttp2Session extends __ntsc_http2_Http2Session {
  __ntsc_pending_requests: (() => void)[] | null;

  constructor(options: unknown, socket: __ntsc_net_Socket) {
    super(__NTSC_HTTP2_SESSION_CLIENT, options, socket);
    this.__ntsc_pending_requests = null;
  }

  request(headersParam?: unknown, optionsParam?: unknown): __ntsc_http2_ClientHttp2Stream {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_SESSION", "The session has been destroyed");
    if (this.closed) throw __ntsc_http2_error("ERR_HTTP2_GOAWAY_SESSION", "New streams cannot be created after receiving a GOAWAY");
    this.__ntsc_update_timer();
    let prepared: __ntsc_http2_PreparedRequest;
    if (Array.isArray(headersParam)) {
      prepared = __ntsc_http2_prepare_request_array(headersParam as unknown[], this);
    } else if (headersParam !== null && headersParam !== undefined && typeof headersParam === "object") {
      prepared = __ntsc_http2_prepare_request_object(headersParam, this);
    } else if (headersParam === undefined) {
      prepared = __ntsc_http2_prepare_request_object({}, this);
    } else {
      throw __ntsc_errors_invalid_arg_type("headers", "an instance of Object or Array", headersParam);
    }
    __ntsc_http2_assert_object(optionsParam, "options");
    const options = __ntsc_http2_copy_headers(optionsParam);
    __ntsc_http2_priority_options(options);
    if (options["endStream"] === undefined) {
      options["endStream"] = __ntsc_http2_payload_meaningless(prepared.method);
    } else if (typeof options["endStream"] !== "boolean") {
      throw __ntsc_errors_invalid_arg_type("options.endStream", "of type boolean", options["endStream"]);
    }
    const stream = new __ntsc_http2_ClientHttp2Stream(this, undefined, {});
    stream.__ntsc_sent_headers = prepared.headersObject;
    stream.__ntsc_raw_headers = prepared.rawHeaders;
    stream.__ntsc_origin = prepared.scheme + "://" + __ntsc_http2_text(prepared.authority);
    if (options["endStream"] === true) stream.end();
    if (options["waitForTrailers"] === true) stream.__ntsc_state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS;
    const signal = options["signal"];
    if (signal !== undefined && signal !== null) {
      __ntsc_http2_bind_signal(stream, signal);
    }
    const list = prepared.headersList;
    const onConnect = (): void => { __ntsc_http2_request_on_connect(stream, list, options); };
    if (this.connecting) {
      if (this.__ntsc_pending_requests !== null) {
        __ntsc_array_push_native(this.__ntsc_pending_requests, onConnect);
      } else {
        this.__ntsc_pending_requests = [onConnect];
        this.once("connect", (): void => {
          const pending = this.__ntsc_pending_requests;
          this.__ntsc_pending_requests = null;
          if (pending === null) return;
          let index = 0;
          while (index < pending.length) {
            pending[index]!();
            index += 1;
          }
        });
      }
    } else {
      onConnect();
    }
    return stream;
  }
}

function __ntsc_http2_bind_signal(stream: __ntsc_http2_Http2Stream, signal: unknown): void {
  const aborted = __ntsc_http2_get(signal, "aborted");
  if (typeof aborted !== "boolean") {
    throw __ntsc_errors_invalid_arg_type("options.signal", "an instance of AbortSignal", signal);
  }
  const abort = (): void => {
    stream.destroy(__ntsc_errors_abort_error(__ntsc_http2_get(signal, "reason")));
  };
  if (aborted) {
    abort();
    return;
  }
  const add = __ntsc_http2_get(signal, "addEventListener") as (type: string, listener: () => void, options?: unknown) => void;
  const remove = __ntsc_http2_get(signal, "removeEventListener") as (type: string, listener: () => void) => void;
  add.call(signal, "abort", abort, { once: true });
  stream.once("close", (): void => { remove.call(signal, "abort", abort); });
}

/** setAndValidatePriorityOptions. */
function __ntsc_http2_priority_options(options: __NtscHttp2Headers): void {
  if (options["weight"] === undefined) options["weight"] = 16;
  else if (typeof options["weight"] !== "number") throw __ntsc_errors_invalid_arg_type("options.weight", "of type number", options["weight"]);
  if (options["parent"] === undefined) options["parent"] = 0;
  else {
    if (typeof options["parent"] !== "number") throw __ntsc_errors_invalid_arg_type("options.parent", "of type number", options["parent"]);
    if ((options["parent"] as number) < 0) throw __ntsc_errors_out_of_range("options.parent", ">= 0", options["parent"] as number);
  }
  if (options["exclusive"] === undefined) options["exclusive"] = false;
  else if (typeof options["exclusive"] !== "boolean") throw __ntsc_errors_invalid_arg_type("options.exclusive", "of type boolean", options["exclusive"]);
  if (options["silent"] === undefined) options["silent"] = false;
  else if (typeof options["silent"] !== "boolean") throw __ntsc_errors_invalid_arg_type("options.silent", "of type boolean", options["silent"]);
}

class __ntsc_http2_PreparedRequest {
  headersObject: __NtscHttp2Headers | undefined;
  rawHeaders: unknown[] | undefined;
  headersList: __ntsc_http2_HeaderList;
  scheme: unknown;
  authority: unknown;
  method: unknown;
  constructor(headersList: __ntsc_http2_HeaderList) {
    this.headersObject = undefined;
    this.rawHeaders = undefined;
    this.headersList = headersList;
    this.scheme = undefined;
    this.authority = undefined;
    this.method = undefined;
  }
}

function __ntsc_http2_prepare_request_object(headers: unknown, session: __ntsc_http2_ClientHttp2Session): __ntsc_http2_PreparedRequest {
  const obj = __ntsc_http2_copy_headers(headers);
  if (obj[":method"] === undefined) obj[":method"] = "GET";
  const connect = obj[":method"] === "CONNECT";
  if (!connect || obj[":protocol"] !== undefined) {
    if (__ntsc_http2_authority_of(obj) === undefined) obj[":authority"] = session.__ntsc_authority;
    if (obj[":scheme"] === undefined) obj[":scheme"] = session.__ntsc_protocol.byteSlice(0, -1);
    if (obj[":path"] === undefined) obj[":path"] = "/";
  } else {
    if (obj[":authority"] === undefined) throw __ntsc_http2_error("ERR_HTTP2_CONNECT_AUTHORITY", ":authority header is required for CONNECT requests");
    if (obj[":scheme"] !== undefined) throw __ntsc_http2_error("ERR_HTTP2_CONNECT_SCHEME", "The :scheme header is forbidden for CONNECT requests");
    if (obj[":path"] !== undefined) throw __ntsc_http2_error("ERR_HTTP2_CONNECT_PATH", "The :path header is forbidden for CONNECT requests");
  }
  const prepared = new __ntsc_http2_PreparedRequest(__ntsc_http2_build_headers(obj, __NTSC_HTTP2_PSEUDO_ANY));
  prepared.headersObject = obj;
  prepared.scheme = obj[":scheme"];
  prepared.authority = __ntsc_http2_authority_of(obj);
  prepared.method = obj[":method"];
  return prepared;
}

function __ntsc_http2_prepare_request_array(headers: unknown[], session: __ntsc_http2_ClientHttp2Session): __ntsc_http2_PreparedRequest {
  let method: unknown = undefined;
  let scheme: unknown = undefined;
  let authority: unknown = undefined;
  let path: unknown = undefined;
  let protocol: unknown = undefined;
  let index = 0;
  while (index < headers.length) {
    const name = "" + headers[index];
    const value = headers[index + 1];
    index += 2;
    if (name.byteSlice(0, 1) !== ":") continue;
    const header = name.toLowerCase();
    if (header === ":method") method = value;
    else if (header === ":scheme") scheme = value;
    else if (header === ":authority") authority = value;
    else if (header === ":path") path = value;
    else if (header === ":protocol") protocol = value;
  }
  const extra: unknown[] = [];
  if (method === undefined) {
    method = "GET";
    __ntsc_array_push_native(extra, ":method");
    __ntsc_array_push_native(extra, method);
  }
  const connect = method === "CONNECT";
  if (!connect || protocol !== undefined) {
    if (authority === undefined && __ntsc_http2_get(headers, "host") === undefined) {
      authority = session.__ntsc_authority;
      __ntsc_array_push_native(extra, ":authority");
      __ntsc_array_push_native(extra, authority);
    }
    if (scheme === undefined) {
      scheme = session.__ntsc_protocol.byteSlice(0, -1);
      __ntsc_array_push_native(extra, ":scheme");
      __ntsc_array_push_native(extra, scheme);
    }
    if (path === undefined) {
      __ntsc_array_push_native(extra, ":path");
      __ntsc_array_push_native(extra, "/");
    }
  } else {
    if (authority === undefined) throw __ntsc_http2_error("ERR_HTTP2_CONNECT_AUTHORITY", ":authority header is required for CONNECT requests");
    if (scheme !== undefined) throw __ntsc_http2_error("ERR_HTTP2_CONNECT_SCHEME", "The :scheme header is forbidden for CONNECT requests");
    if (path !== undefined) throw __ntsc_http2_error("ERR_HTTP2_CONNECT_PATH", "The :path header is forbidden for CONNECT requests");
  }
  let raw: unknown[] = headers;
  if (extra.length > 0) {
    raw = [];
    index = 0;
    while (index < extra.length) {
      __ntsc_array_push_native(raw, extra[index]);
      index += 1;
    }
    index = 0;
    while (index < headers.length) {
      __ntsc_array_push_native(raw, headers[index]);
      index += 1;
    }
    const sensitive = __ntsc_http2_get(headers, "__ntsc_sensitive");
    if (sensitive !== undefined) __ntsc_http2_set(raw, "__ntsc_sensitive", sensitive);
  }
  const prepared = new __ntsc_http2_PreparedRequest(__ntsc_http2_build_headers(raw, __NTSC_HTTP2_PSEUDO_ANY));
  prepared.rawHeaders = raw;
  prepared.scheme = scheme;
  prepared.authority = authority !== undefined ? authority : __ntsc_http2_get(headers, "host");
  prepared.method = method;
  return prepared;
}

/** Node's requestOnConnect. */
function __ntsc_http2_request_on_connect(stream: __ntsc_http2_ClientHttp2Stream, list: __ntsc_http2_HeaderList, options: __NtscHttp2Headers): void {
  const session = stream.__ntsc_session;
  if (session === undefined || session.destroyed) return;
  if (session.closed) {
    stream.destroy(__ntsc_http2_error("ERR_HTTP2_GOAWAY_SESSION", "New streams cannot be created after receiving a GOAWAY"));
    return;
  }
  const engine = session.__ntsc_engine;
  if (engine === null) return;
  if (options["parent"] !== undefined && options["parent"] !== 0 && options["parent"] === engine.nextStreamId) {
    stream.destroy(__ntsc_http2_error("ERR_HTTP2_STREAM_SELF_DEPENDENCY", "A stream cannot depend on itself"));
    return;
  }
  const result = engine.submitRequest(list.flat, list.never, options["endStream"] === true, options["waitForTrailers"] === true,
    __ntsc_http2_to_int32(options["weight"]), __ntsc_http2_to_int32(options["parent"]), options["exclusive"] === true);
  if (result < 0) {
    if (result === H2E_ERR_STREAM_ID_NOT_AVAILABLE) {
      stream.destroy(__ntsc_http2_error("ERR_HTTP2_OUT_OF_STREAMS", "No stream ID is available because maximum stream ID has been reached"));
    } else if (result === H2E_ERR_INVALID_ARGUMENT) {
      stream.destroy(__ntsc_http2_error("ERR_HTTP2_STREAM_SELF_DEPENDENCY", "A stream cannot depend on itself"));
    } else {
      session.destroy(new __ntsc_http2_NghttpError(result));
    }
    return;
  }
  session.__ntsc_schedule_write();
  stream.__ntsc_init(result);
}

// --- streams ---------------------------------------------------------------------------------

export class __ntsc_http2_StreamState {
  didRead: boolean;
  flags: number;
  rstCode: number;
  writeQueueSize: number;
  trailersReady: boolean;
  endAfterHeaders: boolean;
  shutdownWritableCalled: boolean;
  constructor() {
    this.shutdownWritableCalled = false;
    this.didRead = false;
    this.flags = 0;
    this.rstCode = H2E_NO_ERROR;
    this.writeQueueSize = 0;
    this.trailersReady = false;
    this.endAfterHeaders = false;
  }
}

export class __ntsc_http2_Http2Stream extends __ntsc_stream_Duplex {
  __ntsc_session: __ntsc_http2_Http2Session | undefined;
  __ntsc_id: number | undefined;
  __ntsc_state: __ntsc_http2_StreamState;
  __ntsc_timeout: NativeTimeout | null;
  __ntsc_sent_headers: __NtscHttp2Headers | undefined;
  __ntsc_raw_headers: unknown[] | undefined;
  __ntsc_sent_trailers: __NtscHttp2Headers | undefined;
  __ntsc_info_headers: __NtscHttp2Headers[] | undefined;
  __ntsc_origin: string;
  /** The compat request and response (Node's kRequest / kResponse). */
  __ntsc_request: unknown;
  __ntsc_response: unknown;
  __ntsc_want_trailers_listener: (() => void) | null;
  __ntsc_handle_closed: boolean;
  /** Received bytes not yet given back to the peer's window (read while paused). */
  __ntsc_unconsumed: number;
  __ntsc_reading: boolean;
  __ntsc_has_handle: boolean;
  /** respondWithFile / respondWithFD: the data comes from a file (Node sets `_final = null`). */
  __ntsc_file_pipe: boolean;
  /** The file descriptor is the stream's own (respondWithFile), closed after the pipe. */
  ownsFd: boolean;
  timeout: number;

  constructor(session: __ntsc_http2_Http2Session, options: __NtscHttp2Headers) {
    super({ allowHalfOpen: true, decodeStrings: false, autoDestroy: false });
    this.cork();
    this.__ntsc_session = session;
    __ntsc_array_push_native(session.__ntsc_state.pendingStreams, this);
    this._readableState.readingMore = true;
    this.__ntsc_timeout = null;
    this.__ntsc_state = new __ntsc_http2_StreamState();
    this.__ntsc_id = undefined;
    this.__ntsc_sent_headers = undefined;
    this.__ntsc_raw_headers = undefined;
    this.__ntsc_sent_trailers = undefined;
    this.__ntsc_info_headers = undefined;
    this.__ntsc_origin = "";
    this.__ntsc_request = undefined;
    this.__ntsc_response = undefined;
    this.__ntsc_want_trailers_listener = null;
    this.__ntsc_handle_closed = false;
    this.__ntsc_unconsumed = 0;
    this.__ntsc_reading = false;
    this.__ntsc_has_handle = false;
    this.__ntsc_file_pipe = false;
    this.ownsFd = false;
    this.timeout = 0;
    this.on("pause", (): void => {
      if (!this.destroyed && !this.pending) this.__ntsc_reading = false;
    });
  }

  __ntsc_update_timer(): void {
    if (this.destroyed) return;
    if (this.__ntsc_timeout !== null) this.__ntsc_timeout.refresh();
    if (this.__ntsc_session !== undefined) this.__ntsc_session.__ntsc_update_timer();
  }

  /** kInit: the stream has its id. */
  __ntsc_init(id: number): void {
    const state = this.__ntsc_state;
    state.flags |= __NTSC_HTTP2_STREAM_FLAGS_READY;
    const session = this.__ntsc_session!;
    session.__ntsc_state.removePending(this);
    __ntsc_array_push_native(session.__ntsc_state.streams, this);
    this.__ntsc_id = id;
    this.__ntsc_has_handle = true;
    this.uncork();
    this.emit("ready");
  }

  /** Node's onStreamRead for data: push, and the window back when it was consumed. */
  __ntsc_on_read(chunk: __ntsc_buffer_Buffer, length: number): void {
    this.__ntsc_update_timer();
    const session = this.__ntsc_session;
    if (this.__ntsc_reading && session !== undefined && session.__ntsc_engine !== null) {
      session.__ntsc_engine.consume(this.__ntsc_id!, length);
    } else {
      this.__ntsc_unconsumed += length;
    }
    if (!this.push(chunk)) this.__ntsc_reading = false;
  }

  /** END_STREAM on DATA: UV_EOF into onStreamRead. */
  __ntsc_on_eof(): void {
    if (this._readableState.endEmitted) {
      this.__ntsc_maybe_destroy(H2E_NO_ERROR);
    } else {
      this.on("end", (): void => { this.__ntsc_maybe_destroy(H2E_NO_ERROR); });
      this.push(null);
      this.read(0);
    }
  }

  get bufferSize(): number {
    return this.__ntsc_state.writeQueueSize + this._writableState.length;
  }

  get endAfterHeaders(): boolean {
    return this.__ntsc_state.endAfterHeaders;
  }

  get sentHeaders(): __NtscHttp2Headers | undefined {
    if (this.__ntsc_sent_headers !== undefined || this.__ntsc_raw_headers === undefined) return this.__ntsc_sent_headers;
    const raw = this.__ntsc_raw_headers;
    const obj: __NtscHttp2Headers = {};
    let index = 0;
    while (index < raw.length) {
      const key = "" + raw[index];
      const value = raw[index + 1];
      index += 2;
      const existing = obj[key];
      if (existing === undefined) obj[key] = value;
      else if (Array.isArray(existing)) (existing as unknown[]).push(value);
      else obj[key] = [existing, value];
    }
    this.__ntsc_sent_headers = obj;
    return obj;
  }

  get sentTrailers(): __NtscHttp2Headers | undefined {
    return this.__ntsc_sent_trailers;
  }

  get sentInfoHeaders(): __NtscHttp2Headers[] | undefined {
    return this.__ntsc_info_headers;
  }

  get pending(): boolean {
    return this.__ntsc_id === undefined;
  }

  get id(): number | undefined {
    return this.__ntsc_id;
  }

  get session(): __ntsc_http2_Http2Session | undefined {
    return this.__ntsc_session;
  }

  __ntsc_on_timeout(): void {
    __ntsc_http2_call_timeout(this, this.__ntsc_session);
  }

  get headersSent(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT) !== 0;
  }

  get aborted(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_ABORTED) !== 0;
  }

  get headRequest(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_HEAD_REQUEST) !== 0;
  }

  get rstCode(): number {
    return this.__ntsc_state.rstCode;
  }

  get state(): __NtscHttp2Headers {
    const id = this.__ntsc_id;
    const session = this.__ntsc_session;
    if (this.destroyed || id === undefined || session === undefined || session.__ntsc_engine === null) return {};
    const engine = session.__ntsc_engine;
    const stream = engine.find(id);
    if (stream === null) {
      return { state: 7, weight: 16, sumDependencyWeight: 0, localClose: 1, remoteClose: 1, localWindowSize: 0 };
    }
    return {
      state: stream.state,
      weight: stream.weight,
      sumDependencyWeight: 0,
      localClose: stream.localClosed ? 1 : 0,
      remoteClose: stream.remoteClosed ? 1 : 0,
      localWindowSize: stream.recvWindow - stream.recvUsed,
    };
  }

  /** kProceed: a server stream sends its default response before the first write. */
  __ntsc_proceed(): void {
  }

  __ntsc_write_generic(chunks: unknown[], encodings: string[], cb: __NtscHttp2Callback): void {
    if (this.pending) {
      this.once("ready", (): void => { this.__ntsc_write_generic(chunks, encodings, cb); });
      return;
    }
    if (this.destroyed) return;
    this.__ntsc_update_timer();
    if (!this.headersSent) this.__ntsc_proceed();
    let waitingForWriteCallback = true;
    let waitingForEndCheck = true;
    let writeCallbackErr: unknown = undefined;
    let endCheckCallbackErr: unknown = undefined;
    const done = (): void => {
      if (waitingForEndCheck || waitingForWriteCallback) return;
      const error = endCheckCallbackErr !== undefined && endCheckCallbackErr !== null ? endCheckCallbackErr : writeCallbackErr;
      if (error !== undefined && error !== null) this.destroy(error);
      cb(error === undefined ? null : error);
    };
    const writeCallback = (error?: unknown): void => {
      waitingForWriteCallback = false;
      writeCallbackErr = error;
      done();
    };
    const endCheckCallback = (error?: unknown): void => {
      waitingForEndCheck = false;
      endCheckCallbackErr = error;
      done();
    };
    __ntsc_http2_later((): void => {
      if ((writeCallbackErr !== undefined && writeCallbackErr !== null) || !this._writableState.ending ||
        this._writableState.bufferedRequestCount() > 0 || (this.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS) !== 0) {
        endCheckCallback();
        return;
      }
      __ntsc_http2_shutdown_writable(this, endCheckCallback);
    });
    const session = this.__ntsc_session;
    if (session === undefined || session.__ntsc_engine === null) {
      writeCallback(__ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed"));
      return;
    }
    const engine = session.__ntsc_engine;
    let total = 0;
    let index = 0;
    while (index < chunks.length) {
      const bytes = __ntsc_http2_chunk_bytes(chunks[index], encodings[index]!);
      total += bytes.length;
      const last = index === chunks.length - 1;
      // One request per write: its callback comes with the last chunk.
      const request = new __ntsc_http2_WriteRequest(this, 0, last ? writeCallback : __ntsc_http2_ignore);
      engine.write(this.__ntsc_id!, bytes, session.__ntsc_add_request(request));
      if (last) request.bytes = total;
      index += 1;
    }
    this.__ntsc_state.writeQueueSize += total;
    session.__ntsc_state.writeQueueSize += total;
    session.__ntsc_schedule_write();
  }

  _write(data: unknown, encoding: string, cb: __NtscHttp2Callback): void {
    this.__ntsc_write_generic([data], [encoding], cb);
  }

  _final(cb: __NtscHttp2Callback): void {
    if (this.__ntsc_file_pipe) {
      cb();
      return;
    }
    if (this.pending) {
      this.once("ready", (): void => { this._final(cb); });
      return;
    }
    __ntsc_http2_shutdown_writable(this, cb);
  }

  _read(_size: number): void {
    if (this.destroyed) {
      this.push(null);
      return;
    }
    if (!this.__ntsc_state.didRead) {
      this._readableState.readingMore = false;
      this.__ntsc_state.didRead = true;
    }
    if (!this.pending) this.__ntsc_read_start();
    else this.once("ready", (): void => { this.__ntsc_read_start(); });
  }

  /** streamOnResume / Http2Stream::ReadStart: reading again gives the peer its window back. */
  __ntsc_read_start(): void {
    if (this.destroyed) return;
    this.__ntsc_reading = true;
    const session = this.__ntsc_session;
    if (this.__ntsc_unconsumed > 0 && session !== undefined && session.__ntsc_engine !== null) {
      session.__ntsc_engine.consume(this.__ntsc_id!, this.__ntsc_unconsumed);
      this.__ntsc_unconsumed = 0;
      session.__ntsc_schedule_write();
    }
  }

  priority(optionsParam: unknown): void {
    if (this.destroyed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    __ntsc_http2_assert_object(optionsParam, "options");
    const options = __ntsc_http2_copy_headers(optionsParam);
    __ntsc_http2_priority_options(options);
    const submit = (): void => {
      if (this.destroyed) return;
      this.__ntsc_update_timer();
      if (options["parent"] === this.__ntsc_id) return;
      const session = this.__ntsc_session;
      if (session === undefined || session.__ntsc_engine === null) return;
      session.__ntsc_engine.submitPriority(this.__ntsc_id!, (options["parent"] as number) | 0, (options["weight"] as number) | 0, options["exclusive"] === true);
      session.__ntsc_schedule_write();
    };
    if (this.pending) {
      this.once("ready", submit);
      return;
    }
    submit();
  }

  sendTrailers(headersParam: unknown): void {
    if (this.destroyed || this.closed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    if (this.__ntsc_sent_trailers !== undefined) throw __ntsc_http2_error("ERR_HTTP2_TRAILERS_ALREADY_SENT", "Trailing headers have already been sent");
    if (!this.__ntsc_state.trailersReady) {
      throw __ntsc_http2_error("ERR_HTTP2_TRAILERS_NOT_READY", "Trailing headers cannot be sent until after the wantTrailers event is emitted");
    }
    __ntsc_http2_assert_object(headersParam, "headers");
    const headers = __ntsc_http2_copy_headers(headersParam);
    this.__ntsc_update_timer();
    const list = __ntsc_http2_build_headers(headers, __NTSC_HTTP2_PSEUDO_TRAILER);
    this.__ntsc_sent_trailers = headers;
    __ntsc_http2_set_immediate((): void => { __ntsc_http2_finish_send_trailers(this, list); });
  }

  get closed(): boolean {
    return (this.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_CLOSED) !== 0;
  }

  close(code?: unknown, callback?: unknown): void {
    const value = code === undefined ? H2E_NO_ERROR : code;
    if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type("code", "of type number", value);
    if (Math.floor(value) !== value) throw __ntsc_errors_out_of_range("code", "an integer", value);
    if (value < 0 || value > __NTSC_HTTP2_MAX_INT) throw __ntsc_errors_out_of_range("code", ">= 0 && <= " + __NTSC_HTTP2_MAX_INT, value);
    if (callback !== undefined && typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
    if (this.closed) return;
    if (callback !== undefined) this.once("close", callback as __NtscHttp2Listener);
    __ntsc_http2_close_stream(this, value, __NTSC_HTTP2_SUBMIT_RST_STREAM);
  }

  _destroy(err: unknown, callback: __NtscHttp2Callback): void {
    const session = this.__ntsc_session!;
    const id = this.__ntsc_id;
    const state = this.__ntsc_state;
    const sessionState = session.__ntsc_state;
    const sessionCode = sessionState.goawayCode !== null && sessionState.goawayCode !== 0 ? sessionState.goawayCode : sessionState.destroyCode;
    let code = this.closed ? this.rstCode : sessionCode;
    if (err !== null && err !== undefined) {
      if (sessionCode !== 0) code = sessionCode;
      else if (__ntsc_http2_get(err, "name") === "AbortError") code = H2E_CANCEL;
      else code = H2E_INTERNAL_ERROR;
    }
    const hasHandle = this.__ntsc_has_handle;
    if (!this.closed) __ntsc_http2_close_stream(this, code, hasHandle ? __NTSC_HTTP2_FORCE_RST_STREAM : __NTSC_HTTP2_NO_RST_STREAM);
    this.push(null);
    if (hasHandle) {
      this.__ntsc_has_handle = false;
      if (id !== undefined) sessionState.removeStream(id);
    } else {
      sessionState.removePending(this);
    }
    sessionState.writeQueueSize -= state.writeQueueSize;
    state.writeQueueSize = 0;
    let error = err;
    if ((error === null || error === undefined) && code !== H2E_NO_ERROR && code !== H2E_CANCEL) {
      const name = code < __ntsc_http2_error_names.length ? __ntsc_http2_error_names[code]! : "" + code;
      error = __ntsc_http2_error("ERR_HTTP2_STREAM_ERROR", "Stream closed with error code " + name);
    }
    this.__ntsc_session = undefined;
    __ntsc_http2_set_immediate((): void => { session.__ntsc_maybe_destroy(null); });
    callback(error === undefined ? null : error);
  }

  /** kMaybeDestroy. */
  __ntsc_maybe_destroy(code: number): void {
    if (code !== H2E_NO_ERROR) {
      this.destroy();
      return;
    }
    if (this._writableState.finished) {
      if (!__ntsc_stream_is_readable(this) && this.closed) {
        this.destroy();
        return;
      }
      const state = this.__ntsc_state;
      const session = this.__ntsc_session;
      if (this.headersSent && session !== undefined && session.__ntsc_type === __NTSC_HTTP2_SESSION_SERVER &&
        (state.flags & __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS) === 0 && !state.didRead && this._readableState.flowing === null) {
        __ntsc_http2_set_immediate((): void => { this.close(); });
      }
    }
  }

  setTimeout(msecs: number, callback?: unknown): this {
    __ntsc_http2_set_stream_timeout(this, msecs, callback);
    return this;
  }
}

function __ntsc_http2_ignore(_error?: unknown): void {}

/** shutdownWritable: END_STREAM after the queued data (Http2Stream::DoShutdown finishes at once). */
function __ntsc_http2_shutdown_writable(stream: __ntsc_http2_Http2Stream, callback: __NtscHttp2Callback): void {
  const session = stream.__ntsc_session;
  if (!stream.__ntsc_has_handle || session === undefined || session.__ntsc_engine === null) {
    callback();
    return;
  }
  const state = stream.__ntsc_state;
  if (state.shutdownWritableCalled) {
    callback();
    return;
  }
  state.shutdownWritableCalled = true;
  session.__ntsc_engine.shutdownStream(stream.__ntsc_id!);
  session.__ntsc_schedule_write();
  stream.on("finish", (): void => { stream.__ntsc_maybe_destroy(H2E_NO_ERROR); });
  callback();
}

function __ntsc_http2_finish_send_trailers(stream: __ntsc_http2_Http2Stream, list: __ntsc_http2_HeaderList): void {
  if (stream.destroyed) return;
  stream.__ntsc_state.flags &= ~__NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS;
  const session = stream.__ntsc_session;
  if (session === undefined || session.__ntsc_engine === null) return;
  const result = session.__ntsc_engine.submitTrailers(stream.__ntsc_id!, list.flat, list.never);
  session.__ntsc_schedule_write();
  if (result < 0) stream.destroy(new __ntsc_http2_NghttpError(result));
  else stream.__ntsc_maybe_destroy(H2E_NO_ERROR);
}

/** Node's closeStream. */
function __ntsc_http2_close_stream(stream: __ntsc_http2_Http2Stream, code: number, rstStreamStatus: number): void {
  const state = stream.__ntsc_state;
  state.flags |= __NTSC_HTTP2_STREAM_FLAGS_CLOSED;
  state.rstCode = code;
  stream.setTimeout(0);
  stream.removeAllListeners("timeout");
  const ending = stream._writableState.ending;
  if (!ending) {
    if (!stream.aborted) {
      state.flags |= __NTSC_HTTP2_STREAM_FLAGS_ABORTED;
      stream.emit("aborted");
    }
    stream.end();
  }
  if (rstStreamStatus !== __NTSC_HTTP2_NO_RST_STREAM) {
    const finish = (): void => { __ntsc_http2_finish_close_stream(stream, code); };
    if (!ending || stream._writableState.finished || code !== H2E_NO_ERROR || rstStreamStatus === __NTSC_HTTP2_FORCE_RST_STREAM) finish();
    else stream.once("finish", finish);
  }
}

function __ntsc_http2_finish_close_stream(stream: __ntsc_http2_Http2Stream, code: number): void {
  const submit = (): void => {
    const session = stream.__ntsc_session;
    if (stream.__ntsc_has_handle && session !== undefined && session.__ntsc_engine !== null && !stream.__ntsc_handle_closed) {
      session.__ntsc_engine.submitRstStream(stream.__ntsc_id!, code);
      session.__ntsc_schedule_write();
    }
  };
  if (stream.pending) {
    stream.push(null);
    stream.once("ready", submit);
    return;
  }
  submit();
}

function __ntsc_http2_call_timeout(self: __ntsc_http2_Http2Session | __ntsc_http2_Http2Stream, session: __ntsc_http2_Http2Session | undefined): void {
  if (self.destroyed) return;
  self.emit("timeout");
}

/** setStreamTimeout of stream_base_commons, for sessions and streams. */
function __ntsc_http2_set_stream_timeout(self: __ntsc_http2_Http2Session | __ntsc_http2_Http2Stream, msecs: number, callback: unknown): void {
  if (self.destroyed) return;
  self.timeout = msecs;
  if (typeof msecs !== "number") throw __ntsc_errors_invalid_arg_type("msecs", "of type number", msecs);
  if (msecs < 0 || !(msecs === msecs) || msecs === Infinity) throw __ntsc_errors_out_of_range("msecs", "a non-negative finite number", msecs);
  if (self.__ntsc_timeout !== null) {
    __ntsc_http2_clear_timeout(self.__ntsc_timeout);
    self.__ntsc_timeout = null;
  }
  if (msecs === 0) {
    if (callback !== undefined) {
      if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
      self.removeListener("timeout", callback as __NtscHttp2Listener);
    }
    return;
  }
  const timer = __ntsc_http2_set_timeout((): void => {
    if (self instanceof __ntsc_http2_Http2Stream) self.__ntsc_on_timeout();
    else (self as __ntsc_http2_Http2Session).__ntsc_on_timeout();
  }, msecs);
  timer.unref();
  self.__ntsc_timeout = timer;
  if (self instanceof __ntsc_http2_Http2Stream && self.__ntsc_session !== undefined) self.__ntsc_session.__ntsc_update_timer();
  if (callback !== undefined) {
    if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
    self.once("timeout", callback as __NtscHttp2Listener);
  }
}

export class __ntsc_http2_ServerHttp2Stream extends __ntsc_http2_Http2Stream {
  __ntsc_protocol: unknown;
  __ntsc_authority: unknown;

  constructor(session: __ntsc_http2_Http2Session, id: number, options: __NtscHttp2Headers, headers: __NtscHttp2Headers) {
    super(session, options);
    this.__ntsc_init(id);
    this.__ntsc_protocol = headers[":scheme"];
    this.__ntsc_authority = __ntsc_http2_authority_of(headers);
  }

  __ntsc_proceed(): void {
    this.respond();
  }

  get pushAllowed(): boolean {
    const session = this.__ntsc_session;
    return !this.destroyed && !this.closed && session !== undefined && !session.closed && !session.destroyed &&
      session.remoteSettings["enablePush"] === true;
  }

  pushStream(headersParam: unknown, optionsParam?: unknown, callbackParam?: unknown): void {
    if (!this.pushAllowed) throw __ntsc_http2_error("ERR_HTTP2_PUSH_DISABLED", "HTTP/2 client has disabled push streams");
    if (this.__ntsc_id! % 2 === 0) throw __ntsc_http2_error("ERR_HTTP2_NESTED_PUSH", "A push stream cannot initiate another push stream.");
    const session = this.__ntsc_session!;
    this.__ntsc_update_timer();
    let options: unknown = optionsParam;
    let callback: unknown = callbackParam;
    if (typeof options === "function") {
      callback = options;
      options = undefined;
    }
    if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
    __ntsc_http2_assert_object(options, "options");
    const opts = __ntsc_http2_copy_headers(options);
    opts["endStream"] = opts["endStream"] === true || (opts["endStream"] !== undefined && opts["endStream"] !== false && opts["endStream"] !== null && opts["endStream"] !== 0 && opts["endStream"] !== "");
    __ntsc_http2_assert_object(headersParam, "headers");
    const headers = __ntsc_http2_copy_headers(headersParam);
    if (headers[":method"] === undefined) headers[":method"] = "GET";
    if (__ntsc_http2_authority_of(headers) === undefined) headers[":authority"] = this.__ntsc_authority;
    if (headers[":scheme"] === undefined) headers[":scheme"] = this.__ntsc_protocol;
    if (headers[":path"] === undefined) headers[":path"] = "/";
    let headRequest = false;
    if (headers[":method"] === "HEAD") {
      headRequest = true;
      opts["endStream"] = true;
    }
    const list = __ntsc_http2_build_headers(headers, __NTSC_HTTP2_PSEUDO_ANY);
    const engine = session.__ntsc_engine!;
    const result = engine.submitPushPromise(this.__ntsc_id!, list.flat, list.never, opts["endStream"] === true);
    const cb = callback as __NtscHttp2Listener;
    if (result < 0) {
      let error: Error;
      if (result === H2E_ERR_STREAM_ID_NOT_AVAILABLE) error = __ntsc_http2_error("ERR_HTTP2_OUT_OF_STREAMS", "No stream ID is available because maximum stream ID has been reached");
      else if (result === H2E_ERR_STREAM_CLOSED) error = __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
      else error = new __ntsc_http2_NghttpError(result);
      __ntsc_http2_later((): void => { cb(error); });
      return;
    }
    session.__ntsc_schedule_write();
    const stream = new __ntsc_http2_ServerHttp2Stream(session, result, opts, headers);
    stream.__ntsc_sent_headers = headers;
    stream.push(null);
    if (opts["endStream"] === true) stream.end();
    if (headRequest) stream.__ntsc_state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HEAD_REQUEST;
    __ntsc_http2_later((): void => { cb(null, stream, headers, 0); });
  }

  respond(headersParam?: unknown, optionsParam?: unknown): void {
    if (this.destroyed || this.closed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    if (this.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    const state = this.__ntsc_state;
    __ntsc_http2_assert_object(optionsParam, "options");
    const options = __ntsc_http2_copy_headers(optionsParam);
    this.__ntsc_update_timer();
    const endStream = options["endStream"] !== undefined && options["endStream"] !== false && options["endStream"] !== null &&
      options["endStream"] !== 0 && options["endStream"] !== "";
    options["endStream"] = endStream;
    const wantTrailers = options["waitForTrailers"] !== undefined && options["waitForTrailers"] !== false && options["waitForTrailers"] !== null &&
      options["waitForTrailers"] !== 0 && options["waitForTrailers"] !== "";
    if (wantTrailers) state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS;
    const prepared = __ntsc_http2_prepare_response_headers(this, headersParam, options);
    state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT;
    let ends = endStream;
    const status = prepared.statusCode;
    if (ends || status === 204 || status === 205 || status === 304 || this.headRequest) {
      ends = true;
      this.end();
    }
    const session = this.__ntsc_session!;
    const engine = session.__ntsc_engine;
    if (engine === null) return;
    const result = engine.submitResponse(this.__ntsc_id!, prepared.list.flat, prepared.list.never, ends, wantTrailers);
    session.__ntsc_schedule_write();
    if (result < 0) this.destroy(new __ntsc_http2_NghttpError(result));
  }

  respondWithFD(fd: unknown, headersParam?: unknown, optionsParam?: unknown): void {
    if (this.destroyed || this.closed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    if (this.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    __ntsc_http2_assert_object(optionsParam, "options");
    const options = __ntsc_http2_copy_headers(optionsParam);
    __ntsc_http2_check_file_options(options);
    const wantTrailers = __ntsc_http2_truthy(options["waitForTrailers"]);
    if (wantTrailers) this.__ntsc_state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS;
    if (typeof fd !== "number") throw __ntsc_errors_invalid_arg_type("fd", "of type number or an instance of FileHandle", fd);
    this.__ntsc_update_timer();
    this.ownsFd = false;
    const headers = __ntsc_http2_file_headers(this, headersParam, options);
    if (options["statCheck"] !== undefined) {
      __ntsc_fs_fstat(fd, (error: unknown, stat: unknown): void => {
        __ntsc_http2_do_send_fd(this, options, fd, headers, wantTrailers, error, stat);
      });
      return;
    }
    __ntsc_http2_process_respond_with_fd(this, fd, headers, options["offset"], options["length"], wantTrailers);
  }

  respondWithFile(path: unknown, headersParam?: unknown, optionsParam?: unknown): void {
    if (this.destroyed || this.closed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    if (this.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_SENT", "Response has already been initiated.");
    __ntsc_http2_assert_object(optionsParam, "options");
    const options = __ntsc_http2_copy_headers(optionsParam);
    __ntsc_http2_check_file_options(options);
    const wantTrailers = __ntsc_http2_truthy(options["waitForTrailers"]);
    if (wantTrailers) this.__ntsc_state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HAS_TRAILERS;
    this.__ntsc_update_timer();
    this.ownsFd = true;
    const headers = __ntsc_http2_file_headers(this, headersParam, options);
    __ntsc_fs_open(path, "r", (error: unknown, fd: unknown): void => {
      __ntsc_http2_after_open(this, options, headers, wantTrailers, error, fd as number);
    });
  }

  additionalHeaders(headersParam: unknown): void {
    if (this.destroyed || this.closed) throw __ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed");
    if (this.headersSent) throw __ntsc_http2_error("ERR_HTTP2_HEADERS_AFTER_RESPOND", "Cannot specify additional headers after response initiated");
    __ntsc_http2_assert_object(headersParam, "headers");
    const headers = __ntsc_http2_copy_headers(headersParam);
    const statusValue = headers[":status"];
    if (statusValue !== null && statusValue !== undefined) {
      const statusCode = __ntsc_http2_to_int32(statusValue);
      headers[":status"] = statusCode;
      if (statusCode === 101) throw __ntsc_http2_error("ERR_HTTP2_STATUS_101", "HTTP status code 101 (Switching Protocols) is forbidden in HTTP/2");
      if (statusCode < 100 || statusCode >= 200) {
        throw __ntsc_http2_range_error("ERR_HTTP2_INVALID_INFO_STATUS", "Invalid informational status code: " + statusCode);
      }
    }
    this.__ntsc_update_timer();
    const list = __ntsc_http2_build_headers(headers, __NTSC_HTTP2_PSEUDO_RESPONSE);
    if (this.__ntsc_info_headers === undefined) this.__ntsc_info_headers = [headers];
    else __ntsc_array_push_native(this.__ntsc_info_headers, headers);
    const session = this.__ntsc_session!;
    const engine = session.__ntsc_engine;
    if (engine === null) return;
    const result = engine.submitInfo(this.__ntsc_id!, list.flat, list.never);
    session.__ntsc_schedule_write();
    if (result < 0) this.destroy(new __ntsc_http2_NghttpError(result));
  }
}

function __ntsc_http2_to_int32(value: unknown): number {
  if (typeof value === "number") return value | 0;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") return Number(value) | 0;
  return 0;
}

class __ntsc_http2_PreparedResponse {
  list: __ntsc_http2_HeaderList;
  statusCode: number;
  constructor(list: __ntsc_http2_HeaderList, statusCode: number) {
    this.list = list;
    this.statusCode = statusCode;
  }
}

/** prepareResponseHeaders (object or raw array). */
function __ntsc_http2_prepare_response_headers(stream: __ntsc_http2_Http2Stream, headersParam: unknown, options: __NtscHttp2Headers): __ntsc_http2_PreparedResponse {
  const sendDate = options["sendDate"] === undefined || options["sendDate"] === null || options["sendDate"] === true ||
    (options["sendDate"] !== false && options["sendDate"] !== 0 && options["sendDate"] !== "");
  if (Array.isArray(headersParam)) {
    const headers = headersParam as unknown[];
    let statusCode = 0;
    let isDateSet = false;
    let index = 0;
    while (index < headers.length) {
      const header = ("" + headers[index]).toLowerCase();
      const value = headers[index + 1];
      if (header === ":status") statusCode = __ntsc_http2_to_int32(value);
      else if (header === "date") isDateSet = true;
      index += 2;
    }
    if (statusCode === 0) {
      statusCode = 200;
      headers.unshift(":status", statusCode);
    }
    if (!isDateSet && sendDate) {
      __ntsc_array_push_native(headers, "date");
      __ntsc_array_push_native(headers, __ntsc_http_utc_date());
    }
    __ntsc_http2_validate_response(statusCode, headers);
    stream.__ntsc_raw_headers = headers;
    return new __ntsc_http2_PreparedResponse(__ntsc_http2_build_headers(headers, __NTSC_HTTP2_PSEUDO_RESPONSE), statusCode);
  }
  __ntsc_http2_assert_object(headersParam, "headers", "Object,Array");
  const headers = __ntsc_http2_copy_headers(headersParam);
  let statusCode = __ntsc_http2_to_int32(headers[":status"]);
  if (statusCode === 0) statusCode = 200;
  headers[":status"] = statusCode;
  if (sendDate && (headers["date"] === undefined || headers["date"] === null)) headers["date"] = __ntsc_http_utc_date();
  __ntsc_http2_validate_response(statusCode, headers);
  stream.__ntsc_sent_headers = headers;
  return new __ntsc_http2_PreparedResponse(__ntsc_http2_build_headers(headers, __NTSC_HTTP2_PSEUDO_RESPONSE), statusCode);
}

function __ntsc_http2_validate_response(statusCode: number, headers: unknown): void {
  if (statusCode < 200 || statusCode > 599) {
    throw __ntsc_http2_range_error("ERR_HTTP2_STATUS_INVALID", "Invalid status code: " + statusCode);
  }
}

export class __ntsc_http2_ClientHttp2Stream extends __ntsc_http2_Http2Stream {
  constructor(session: __ntsc_http2_Http2Session, id: number | undefined, options: __NtscHttp2Headers) {
    super(session, options);
    this.__ntsc_state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT;
    if (id !== undefined) this.__ntsc_init(id);
    this.on("headers", (headers: unknown): void => {
      if (__ntsc_http2_get(headers, ":status") === 100) this.emit("continue");
    });
  }
}

function __ntsc_http2_truthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false && value !== 0 && value !== "";
}

function __ntsc_http2_check_file_options(options: __NtscHttp2Headers): void {
  if (options["offset"] !== undefined && typeof options["offset"] !== "number") {
    throw __ntsc_errors_invalid_arg_value("options.offset", __ntsc_util_inspect(options["offset"]));
  }
  if (options["length"] !== undefined && typeof options["length"] !== "number") {
    throw __ntsc_errors_invalid_arg_value("options.length", __ntsc_util_inspect(options["length"]));
  }
  if (options["statCheck"] !== undefined && typeof options["statCheck"] !== "function") {
    throw __ntsc_errors_invalid_arg_value("options.statCheck", __ntsc_util_inspect(options["statCheck"]));
  }
}

/** prepareResponseHeadersObject for a file response: no payload with 204, 205, 304 or HEAD. */
function __ntsc_http2_file_headers(stream: __ntsc_http2_Http2Stream, headersParam: unknown, options: __NtscHttp2Headers): __NtscHttp2Headers {
  __ntsc_http2_assert_object(headersParam, "headers", "Object,Array");
  const headers = __ntsc_http2_copy_headers(headersParam);
  let statusCode = __ntsc_http2_to_int32(headers[":status"]);
  if (statusCode === 0) statusCode = 200;
  headers[":status"] = statusCode;
  const sendDate = options["sendDate"] === undefined || options["sendDate"] === null || __ntsc_http2_truthy(options["sendDate"]);
  if (sendDate && (headers["date"] === undefined || headers["date"] === null)) headers["date"] = __ntsc_http_utc_date();
  __ntsc_http2_validate_response(statusCode, headers);
  if (statusCode === 204 || statusCode === 205 || statusCode === 304 || stream.headRequest) {
    throw __ntsc_http2_error("ERR_HTTP2_PAYLOAD_FORBIDDEN", "Responses with " + statusCode + " status must not have a payload");
  }
  return headers;
}

function __ntsc_http2_after_open(stream: __ntsc_http2_ServerHttp2Stream, options: __NtscHttp2Headers, headers: __NtscHttp2Headers,
  wantTrailers: boolean, error: unknown, fd: number): void {
  const onError = options["onError"];
  if (error !== null && error !== undefined) {
    if (typeof onError === "function") (onError as (error: unknown) => void)(error);
    else stream.destroy(error);
    return;
  }
  if (stream.destroyed || stream.closed) {
    __ntsc_http2_try_close(fd);
    return;
  }
  __ntsc_fs_fstat(fd, (statError: unknown, stat: unknown): void => {
    __ntsc_http2_do_send_file_fd(stream, options, fd, headers, wantTrailers, statError, stat);
  });
}

function __ntsc_http2_try_close(fd: number): void {
  __ntsc_fs_close(fd, (): void => {});
}

function __ntsc_http2_stat_is(stat: unknown, method: string): boolean {
  const fn = __ntsc_http2_get(stat, method);
  return typeof fn === "function" && (fn as () => boolean).call(stat) === true;
}

/** doSendFileFD: a regular file gets its content-length; a directory or an offset into a non-file fails. */
function __ntsc_http2_do_send_file_fd(stream: __ntsc_http2_ServerHttp2Stream, options: __NtscHttp2Headers, fd: number,
  headers: __NtscHttp2Headers, wantTrailers: boolean, error: unknown, stat: unknown): void {
  const onError = options["onError"];
  const fail = (failure: unknown): void => {
    __ntsc_http2_try_close(fd);
    if (typeof onError === "function") (onError as (error: unknown) => void)(failure);
    else stream.destroy(failure);
  };
  if (error !== null && error !== undefined) {
    fail(error);
    return;
  }
  const isFile = __ntsc_http2_stat_is(stat, "isFile");
  if (!isFile) {
    const isDirectory = __ntsc_http2_stat_is(stat, "isDirectory");
    if (options["offset"] !== undefined || options["length"] !== undefined || isDirectory) {
      fail(isDirectory
        ? __ntsc_http2_error("ERR_HTTP2_SEND_FILE", "Directories cannot be sent")
        : __ntsc_http2_error("ERR_HTTP2_SEND_FILE_NOSEEK", "Offset or length can only be specified for regular files"));
      return;
    }
    options["offset"] = -1;
    options["length"] = -1;
  }
  if (stream.destroyed || stream.closed) {
    __ntsc_http2_try_close(fd);
    stream.destroy(__ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed"));
    return;
  }
  const offset = options["offset"] !== undefined ? options["offset"] as number : 0;
  let length = options["length"] !== undefined ? options["length"] as number : -1;
  const statCheck = options["statCheck"];
  if (typeof statCheck === "function" && (statCheck as (this: unknown, stat: unknown, headers: unknown) => unknown).call(stream, stat, headers) === false ||
    (stream.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT) !== 0) {
    __ntsc_http2_try_close(fd);
    return;
  }
  if (isFile) {
    const size = __ntsc_http2_get(stat, "size") as number;
    length = length < 0 ? size - offset : Math.min(size - offset, length);
    headers["content-length"] = length;
  }
  __ntsc_http2_process_respond_with_fd(stream, fd, headers, __ntsc_http2_to_int32(options["offset"]), length | 0, wantTrailers);
}

/** doSendFD: respondWithFD with a statCheck. */
function __ntsc_http2_do_send_fd(stream: __ntsc_http2_ServerHttp2Stream, options: __NtscHttp2Headers, fd: number,
  headers: __NtscHttp2Headers, wantTrailers: boolean, error: unknown, stat: unknown): void {
  if (error !== null && error !== undefined) {
    stream.destroy(error);
    return;
  }
  if (stream.destroyed || stream.closed) {
    stream.destroy(__ntsc_http2_error("ERR_HTTP2_INVALID_STREAM", "The stream has been destroyed"));
    return;
  }
  const statOptions: __NtscHttp2Headers = {
    offset: options["offset"] !== undefined ? options["offset"] : 0,
    length: options["length"] !== undefined ? options["length"] : -1,
  };
  const statCheck = options["statCheck"];
  if (typeof statCheck === "function" &&
    (statCheck as (this: unknown, stat: unknown, headers: unknown, statOptions: unknown) => unknown).call(stream, stat, headers, statOptions) === false ||
    (stream.__ntsc_state.flags & __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT) !== 0) return;
  __ntsc_http2_process_respond_with_fd(stream, fd, headers, __ntsc_http2_to_int32(statOptions["offset"]), __ntsc_http2_to_int32(statOptions["length"]), wantTrailers);
}

/** processRespondWithFD: the HEADERS, then the file's bytes [offset, offset + length) as the stream's data. */
function __ntsc_http2_process_respond_with_fd(stream: __ntsc_http2_Http2Stream, fd: number, headers: __NtscHttp2Headers,
  offsetParam: unknown, lengthParam: unknown, wantTrailers: boolean): void {
  const state = stream.__ntsc_state;
  state.flags |= __NTSC_HTTP2_STREAM_FLAGS_HEADERS_SENT;
  let list: __ntsc_http2_HeaderList;
  try {
    list = __ntsc_http2_build_headers(headers, __NTSC_HTTP2_PSEUDO_RESPONSE);
  } catch (error) {
    stream.destroy(error);
    return;
  }
  stream.__ntsc_sent_headers = headers;
  stream.__ntsc_file_pipe = true;
  stream.end();
  const session = stream.__ntsc_session;
  if (session === undefined || session.__ntsc_engine === null) return;
  const engine = session.__ntsc_engine;
  const result = engine.submitResponse(stream.__ntsc_id!, list.flat, list.never, false, wantTrailers);
  session.__ntsc_schedule_write();
  if (result < 0) {
    stream.destroy(new __ntsc_http2_NghttpError(result));
    return;
  }
  const offset = typeof offsetParam === "number" && offsetParam > 0 ? offsetParam : 0;
  let left = typeof lengthParam === "number" && lengthParam >= 0 ? lengthParam : -1;
  let position = typeof offsetParam === "number" && offsetParam >= 0 ? offset : -1;
  // Node's StreamPipe: one block read at a time, the next once the stream has
  // written it (the file is never queued whole), starting after this turn.
  const owns = stream.ownsFd;
  const chunk = new __ntsc_buffer_Buffer(65536);
  let finished = false;
  const finish = (): void => {
    if (finished) return;
    finished = true;
    if (owns) __ntsc_fs_closeSync(fd);
    if (!stream.destroyed) {
      engine.shutdownStream(stream.__ntsc_id!);
      session.__ntsc_schedule_write();
    }
  };
  stream.once("close", finish);
  const pump = (): void => {
    if (finished) return;
    if (left === 0 || stream.destroyed) { finish(); return; }
    let read = 0;
    try {
      const want = left < 0 || left > 65536 ? 65536 : left;
      read = __ntsc_fs_readSync(fd, chunk, 0, want, position >= 0 ? position : null);
    } catch (error) {
      stream.close(H2E_INTERNAL_ERROR);
      finish();
      return;
    }
    if (read <= 0) { finish(); return; }
    const bytes = __ntsc_http2_chunk_bytes(read === 65536 ? chunk : chunk.subarray(0, read), "buffer");
    if (position >= 0) position += read;
    if (left > 0) left -= read;
    const request = new __ntsc_http2_WriteRequest(stream, 0, (): void => { pump(); });
    if (engine.write(stream.__ntsc_id!, bytes, session.__ntsc_add_request(request)) < 0) { finish(); return; }
    session.__ntsc_schedule_write();
  };
  __ntsc_http2_set_immediate(pump);
}
