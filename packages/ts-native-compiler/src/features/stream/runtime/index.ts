/**
 * native:stream — Node's streams with Node's state machines: Stream (legacy
 * pipe), Readable (push/read/_read, flowing and paused modes, 'readable',
 * setEncoding with a StringDecoder, pipe/unpipe with backpressure, unshift),
 * Writable (write/_write/_writev, buffering while writing or corked, 'drain',
 * end/_final/'prefinish'/'finish'), Duplex (both sides, allowHalfOpen),
 * Transform and PassThrough, destroy with _destroy and 'error'/'close', and
 * finished/pipeline. Callbacks and events run on the native:process nextTick
 * queue where Node defers them.
 *
 * Top-level names carry the __ntsc_stream_ prefix and are exported as Node's.
 * Not yet: async iteration (for await), Readable.from, compose, the web
 * stream adapters.
 */
import { EventEmitter } from "native:events";
import { __ntsc_process_queue_tick } from "native:process";
import { __ntsc_buffer_Buffer, __ntsc_buffer_StringDecoder } from "native:buffer";
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_errors_abort_error, __ntsc_errors_invalid_arg_type } from "native:errors";

type __NtscStreamCallback = (error?: unknown) => void;
type __NtscStreamListener = (...args: unknown[]) => void;
type __NtscStreamChunk = unknown;

function __ntsc_stream_tick(callback: __NtscStreamListener, args: unknown[]): void {
  __ntsc_process_queue_tick(callback, args);
}

function __ntsc_stream_error(constructorKind: string, code: string, message: string): Error {
  const error = constructorKind === "TypeError" ? new TypeError(message) : constructorKind === "RangeError" ? new RangeError(message) : new Error(message);
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}

function __ntsc_stream_chunk_length(chunk: __NtscStreamChunk, objectMode: boolean): number {
  if (objectMode) return 1;
  if (typeof chunk === "string") return chunk.length;
  if (chunk instanceof Uint8Array) return chunk.length;
  return 1;
}

// --- options ---------------------------------------------------------------------------

interface __NtscStreamOptions {
  highWaterMark?: number;
  objectMode?: boolean;
  readableObjectMode?: boolean;
  writableObjectMode?: boolean;
  readableHighWaterMark?: number;
  writableHighWaterMark?: number;
  encoding?: string;
  defaultEncoding?: string;
  decodeStrings?: boolean;
  emitClose?: boolean;
  autoDestroy?: boolean;
  allowHalfOpen?: boolean;
  read?: (this: unknown, size: number) => void;
  write?: (this: unknown, chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback) => void;
  writev?: (this: unknown, chunks: { chunk: __NtscStreamChunk; encoding: string }[], callback: __NtscStreamCallback) => void;
  final?: (this: unknown, callback: __NtscStreamCallback) => void;
  destroy?: (this: unknown, error: unknown, callback: __NtscStreamCallback) => void;
  transform?: (this: unknown, chunk: __NtscStreamChunk, encoding: string, callback: (error?: unknown, data?: __NtscStreamChunk) => void) => void;
  flush?: (this: unknown, callback: (error?: unknown, data?: __NtscStreamChunk) => void) => void;
}

// --- AbortSignal (Node's internal/streams/add-abort-signal) -----------------------------

// Weak hooks: the events feature gives them bodies when the EventTarget runtime
// is woven, the only way an AbortSignal can exist (KNOWN_ISSUES §201).
/** -1: `signal` is no AbortSignal; 0: not aborted; 1: aborted. */
function __ntsc_stream_hook_signal_state(signal: unknown): number {
  return -1;
}
function __ntsc_stream_hook_signal_reason(signal: unknown): unknown {
  return undefined;
}
/** A once 'abort' listener on a signal not yet aborted; the function that removes it. */
function __ntsc_stream_hook_on_abort(signal: unknown, listener: () => void): () => void {
  return (): void => {};
}

/** For native:net and native:http: what a `signal` option is (-1 none, 0 live, 1 aborted). */
export function __ntsc_stream_signal_state(signal: unknown): number {
  return __ntsc_stream_hook_signal_state(signal);
}
export function __ntsc_stream_signal_reason(signal: unknown): unknown {
  return __ntsc_stream_hook_signal_reason(signal);
}
export function __ntsc_stream_on_abort(signal: unknown, listener: () => void): () => void {
  return __ntsc_stream_hook_on_abort(signal, listener);
}

/** Node's validateAbortSignal(signal, name): ERR_INVALID_ARG_TYPE unless it is an AbortSignal. */
export function __ntsc_stream_validate_signal(signal: unknown, name: string): void {
  if (__ntsc_stream_hook_signal_state(signal) < 0) throw __ntsc_errors_invalid_arg_type(name, "an instance of AbortSignal", signal);
}

/**
 * Node's addAbortSignalNoValidate(signal, stream): `destroy(AbortError)`, with
 * the signal's reason as cause, once it aborts (now when it already has); the
 * listener goes when the stream closes (Node: end-of-stream).
 */
export function __ntsc_stream_add_abort_signal(signal: unknown, emitter: EventEmitter, destroy: (error: unknown) => void): void {
  const state = __ntsc_stream_hook_signal_state(signal);
  if (state < 0) return;
  const onAbort = (): void => { destroy(__ntsc_errors_abort_error(__ntsc_stream_hook_signal_reason(signal))); };
  if (state > 0) {
    onAbort();
    return;
  }
  const remove = __ntsc_stream_hook_on_abort(signal, onAbort);
  emitter.once("close", (): void => { remove(); });
}

/** A stream's `signal` option (Node's Readable/Writable/Duplex constructors): checked, then bound. */
function __ntsc_stream_bind_signal(options: unknown, stream: __ntsc_stream_Stream, destroy: (error: unknown) => void): void {
  if (options === undefined || options === null || typeof options !== "object") return;
  const signal = __ntsc_json_plain_get_property_api<unknown>(options, "signal");
  if (!signal) return;
  __ntsc_stream_validate_signal(signal, "signal");
  __ntsc_stream_add_abort_signal(signal, stream, destroy);
}

// --- Stream (legacy) --------------------------------------------------------------------

class __ntsc_stream_Stream extends EventEmitter {
  constructor(_options?: __NtscStreamOptions) {
    super();
  }

  /**
   * The old pipe: data events into dest.write, pause on false, end at 'end'.
   * Node takes any destination with write/end (an http OutgoingMessage is a
   * Stream, not a Writable): its members are read by name, not at a Writable's
   * fixed slots (KNOWN_ISSUES §111).
   */
  pipe<T extends __ntsc_stream_Writable>(dest: T, options?: { end?: boolean }): T {
    const source = this;
    const target: unknown = dest;
    const ondata = (chunk: unknown): void => {
      if (__ntsc_json_plain_get_property_api(target, "writable") && __ntsc_stream_call_member(target, "write", [chunk]) === false) {
        const pause = __ntsc_stream_legacy_method(source, "pause");
        if (pause !== null) pause();
      }
    };
    source.on("data", ondata);
    __ntsc_stream_call_member(target, "on", ["drain", (): void => {
      const resume = __ntsc_stream_legacy_method(source, "resume");
      if (resume !== null) resume();
    }]);
    if (options === undefined || options.end !== false) {
      source.on("end", (): void => {
        __ntsc_stream_call_member(target, "end", []);
      });
    }
    __ntsc_stream_call_member(target, "emit", ["pipe", source]);
    return dest;
  }
}

/** `target[name](...args)` read by name (a destination of any class); undefined when it has no such method. */
function __ntsc_stream_call_member(target: unknown, name: string, args: unknown[]): unknown {
  const method = __ntsc_json_plain_get_property_api(target, name);
  if (typeof method !== "function") return undefined;
  return (method as (...values: unknown[]) => unknown).apply(target, args);
}

/** A method of an object, bound, or null (legacy streams may lack pause/resume). */
function __ntsc_stream_legacy_method(target: __ntsc_stream_Stream, name: string): (() => void) | null {
  if (name === "pause" && target instanceof __ntsc_stream_Readable) return (): void => { target.pause(); };
  if (name === "resume" && target instanceof __ntsc_stream_Readable) return (): void => { target.resume(); };
  return null;
}

// --- shared destroy ----------------------------------------------------------------------

// --- Readable ----------------------------------------------------------------------------

class __ntsc_stream_ReadableState {
  objectMode: boolean;
  highWaterMark: number;
  buffer: __NtscStreamChunk[];
  bufferHead: number;
  length: number;
  pipes: __ntsc_stream_Writable[];
  flowing: boolean | null;
  ended: boolean;
  endEmitted: boolean;
  reading: boolean;
  constructed: boolean;
  sync: boolean;
  needReadable: boolean;
  emittedReadable: boolean;
  readableListening: boolean;
  resumeScheduled: boolean;
  errorEmitted: boolean;
  emitClose: boolean;
  autoDestroy: boolean;
  destroyed: boolean;
  errored: unknown;
  closed: boolean;
  closeEmitted: boolean;
  defaultEncoding: string;
  awaitDrainWriters: number;
  multiAwaitDrain: boolean;
  readingMore: boolean;
  dataEmitted: boolean;
  decoder: __ntsc_buffer_StringDecoder | null;
  encoding: string | null;
  paused: boolean;

  constructor(options: __NtscStreamOptions | undefined, isDuplex: boolean) {
    this.objectMode = options !== undefined && (options.objectMode === true || isDuplex && options.readableObjectMode === true);
    const hwm = options === undefined ? undefined : (isDuplex && options.readableHighWaterMark !== undefined ? options.readableHighWaterMark : options.highWaterMark);
    this.highWaterMark = hwm === undefined ? __ntsc_stream_getDefaultHighWaterMark(this.objectMode) : __ntsc_stream_check_hwm(hwm);
    this.buffer = [];
    this.bufferHead = 0;
    this.length = 0;
    this.pipes = [];
    this.flowing = null;
    this.ended = false;
    this.endEmitted = false;
    this.reading = false;
    this.constructed = true;
    this.sync = true;
    this.needReadable = false;
    this.emittedReadable = false;
    this.readableListening = false;
    this.resumeScheduled = false;
    this.errorEmitted = false;
    this.emitClose = options === undefined || options.emitClose !== false;
    this.autoDestroy = options === undefined || options.autoDestroy !== false;
    this.destroyed = false;
    this.errored = null;
    this.closed = false;
    this.closeEmitted = false;
    this.defaultEncoding = options !== undefined && options.defaultEncoding !== undefined ? options.defaultEncoding : "utf8";
    this.awaitDrainWriters = 0;
    this.multiAwaitDrain = false;
    this.readingMore = false;
    this.dataEmitted = false;
    this.decoder = null;
    this.encoding = null;
    this.paused = false;
    if (options !== undefined && options.encoding !== undefined) {
      this.decoder = new __ntsc_buffer_StringDecoder(options.encoding);
      this.encoding = this.decoder.encoding;
    }
  }

  bufferedCount(): number {
    return this.buffer.length - this.bufferHead;
  }

  first(): __NtscStreamChunk {
    return this.buffer[this.bufferHead];
  }

  shift(): __NtscStreamChunk {
    const chunk = this.buffer[this.bufferHead];
    this.buffer[this.bufferHead] = undefined;
    this.bufferHead += 1;
    if (this.bufferHead > 64 && this.bufferHead * 2 > this.buffer.length) this.compact();
    return chunk;
  }

  compact(): void {
    const rest: __NtscStreamChunk[] = [];
    let index = this.bufferHead;
    while (index < this.buffer.length) {
      __ntsc_array_push_native(rest, this.buffer[index]);
      index += 1;
    }
    this.buffer = rest;
    this.bufferHead = 0;
  }

  clear(): void {
    this.buffer = [];
    this.bufferHead = 0;
    this.length = 0;
  }
}

function __ntsc_stream_check_hwm(value: number): number {
  if (!(value >= 0) || Math.floor(value) !== value) {
    throw __ntsc_stream_error("TypeError", "ERR_INVALID_ARG_VALUE", "The property 'options.highWaterMark' is invalid. Received " + value);
  }
  return value;
}

class __ntsc_stream_Readable extends __ntsc_stream_Stream {
  _readableState: __ntsc_stream_ReadableState;
  destroyed: boolean;
  __ntsc_read_option: ((this: unknown, size: number) => void) | null;
  __ntsc_destroy_option: ((this: unknown, error: unknown, callback: __NtscStreamCallback) => void) | null;
  __ntsc_is_duplex: boolean;

  /** `deferSignal`: a Duplex binds its `signal` once its writable side exists too. */
  constructor(options?: __NtscStreamOptions, deferSignal?: boolean) {
    super(options);
    this.__ntsc_is_duplex = false;
    this._readableState = new __ntsc_stream_ReadableState(options, false);
    this.destroyed = false;
    this.__ntsc_read_option = options !== undefined && options.read !== undefined ? options.read : null;
    this.__ntsc_destroy_option = options !== undefined && options.destroy !== undefined ? options.destroy : null;
    if (deferSignal !== true) __ntsc_stream_bind_signal(options, this, (error: unknown): void => { this.destroy(error); });
  }

  get readable(): boolean {
    const state = this._readableState;
    return !state.destroyed && !state.errorEmitted && !state.endEmitted && state.errored === null;
  }

  get readableEnded(): boolean {
    return this._readableState.endEmitted;
  }

  get readableFlowing(): boolean | null {
    return this._readableState.flowing;
  }

  set readableFlowing(value: boolean | null) {
    this._readableState.flowing = value;
  }

  get readableLength(): number {
    return this._readableState.length;
  }

  get readableHighWaterMark(): number {
    return this._readableState.highWaterMark;
  }

  get readableObjectMode(): boolean {
    return this._readableState.objectMode;
  }

  get readableEncoding(): string | null {
    return this._readableState.encoding;
  }

  get readableAborted(): boolean {
    const state = this._readableState;
    return (state.destroyed || state.errored !== null) && !state.endEmitted;
  }

  get readableDidRead(): boolean {
    return this._readableState.dataEmitted;
  }

  get closed(): boolean {
    return this._readableState.closed;
  }

  get errored(): unknown {
    return this._readableState.errored;
  }

  _read(_size: number): void {
    if (this.__ntsc_read_option !== null) {
      this.__ntsc_read_option.call(this, _size);
      return;
    }
    throw __ntsc_stream_error("Error", "ERR_METHOD_NOT_IMPLEMENTED", "The _read() method is not implemented");
  }

  push(chunk: __NtscStreamChunk, encoding?: string): boolean {
    return __ntsc_stream_readable_add_chunk(this, chunk, encoding, false);
  }

  unshift(chunk: __NtscStreamChunk, encoding?: string): boolean {
    return __ntsc_stream_readable_add_chunk(this, chunk, encoding, true);
  }

  isPaused(): boolean {
    const state = this._readableState;
    return state.paused || state.flowing === false;
  }

  setEncoding(encoding: string): this {
    const state = this._readableState;
    const decoder = new __ntsc_buffer_StringDecoder(encoding);
    state.decoder = decoder;
    state.encoding = decoder.encoding;
    // Already buffered data is decoded now.
    let content = "";
    while (state.bufferedCount() > 0) {
      const chunk = state.shift();
      content = content + (typeof chunk === "string" ? chunk : decoder.write(chunk as Uint8Array));
    }
    state.clear();
    if (content.length > 0) {
      __ntsc_array_push_native(state.buffer, content);
      state.length = content.length;
    }
    return this;
  }

  read(n?: number): __NtscStreamChunk {
    return __ntsc_stream_read(this, n);
  }

  on(event: string, listener: __NtscStreamListener): this {
    super.on(event, listener);
    __ntsc_stream_readable_on(this, event);
    return this;
  }

  addListener(event: string, listener: __NtscStreamListener): this {
    return this.on(event, listener);
  }

  /** Node's once goes through `this.on`: `once('data')` also starts the flow. */
  once(event: string, listener: __NtscStreamListener): this {
    super.once(event, listener);
    __ntsc_stream_readable_on(this, event);
    return this;
  }

  removeListener(event: string, listener: __NtscStreamListener): this {
    super.removeListener(event, listener);
    if (event === "readable") __ntsc_stream_tick((): void => { __ntsc_stream_update_readable_listening(this); }, []);
    return this;
  }

  off(event: string, listener: __NtscStreamListener): this {
    return this.removeListener(event, listener);
  }

  resume(): this {
    const state = this._readableState;
    if (state.flowing !== true) {
      // Not flowing while 'readable' listeners are attached.
      state.flowing = !state.readableListening;
      if (!state.resumeScheduled) {
        state.resumeScheduled = true;
        __ntsc_stream_tick((): void => { __ntsc_stream_resume_tick(this); }, []);
      }
    }
    state.paused = false;
    return this;
  }

  pause(): this {
    const state = this._readableState;
    if (state.flowing !== false) {
      state.flowing = false;
      this.emit("pause");
    }
    state.paused = true;
    return this;
  }

  pipe<T extends __ntsc_stream_Writable>(dest: T, options?: { end?: boolean }): T {
    return __ntsc_stream_pipe(this, dest, options);
  }

  unpipe(dest?: __ntsc_stream_Writable): this {
    const state = this._readableState;
    if (state.pipes.length === 0) return this;
    if (dest === undefined) {
      const dests = state.pipes;
      state.pipes = [];
      this.pause();
      let index = 0;
      while (index < dests.length) {
        dests[index]!.emit("unpipe", this, { hasUnpiped: false });
        index += 1;
      }
      return this;
    }
    const kept: __ntsc_stream_Writable[] = [];
    let found = false;
    let index = 0;
    while (index < state.pipes.length) {
      if (state.pipes[index] === dest && !found) found = true;
      else __ntsc_array_push_native(kept, state.pipes[index]!);
      index += 1;
    }
    if (!found) return this;
    state.pipes = kept;
    if (kept.length === 0) this.pause();
    dest.emit("unpipe", this, { hasUnpiped: false });
    return this;
  }

  destroy(error?: unknown, callback?: __NtscStreamCallback): this {
    __ntsc_stream_destroy(this, error, callback);
    return this;
  }

  _destroy(error: unknown, callback: __NtscStreamCallback): void {
    if (this.__ntsc_destroy_option !== null) {
      this.__ntsc_destroy_option.call(this, error, callback);
      return;
    }
    callback(error);
  }
}

function __ntsc_stream_readable_on(stream: __ntsc_stream_Readable, event: string): void {
  const state = stream._readableState;
  if (event === "data") {
    state.readableListening = stream.listenerCount("readable") > 0;
    if (state.flowing !== false) stream.resume();
  } else if (event === "readable") {
    if (!state.endEmitted && !state.readableListening) {
      state.readableListening = true;
      state.needReadable = true;
      state.flowing = false;
      state.emittedReadable = false;
      if (state.length > 0) __ntsc_stream_emit_readable(stream);
      else if (!state.reading) __ntsc_stream_tick((): void => { stream.read(0); }, []);
    }
  }
}

function __ntsc_stream_update_readable_listening(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  state.readableListening = stream.listenerCount("readable") > 0;
  if (state.resumeScheduled && !state.paused) state.flowing = true;
  else if (stream.listenerCount("data") > 0) stream.resume();
  else if (!state.readableListening) state.flowing = null;
}

function __ntsc_stream_resume_tick(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  if (!state.reading) stream.read(0);
  state.resumeScheduled = false;
  stream.emit("resume");
  __ntsc_stream_flow(stream);
  if (state.flowing === true && !state.reading) stream.read(0);
}

function __ntsc_stream_flow(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  while (state.flowing === true && stream.read() !== null) {
    // read() emits 'data'.
  }
}

function __ntsc_stream_readable_add_chunk(stream: __ntsc_stream_Readable, chunkArg: __NtscStreamChunk, encodingArg: string | undefined, addToFront: boolean): boolean {
  const state = stream._readableState;
  let chunk = chunkArg;
  if (chunk === null) {
    state.reading = false;
    __ntsc_stream_on_eof_chunk(stream);
    return false;
  }
  if (!state.objectMode) {
    if (typeof chunk === "string") {
      const encoding = encodingArg === undefined ? state.defaultEncoding : encodingArg;
      if (state.encoding !== encoding) {
        // Kept as bytes unless it already is in the readable's encoding.
        chunk = __ntsc_buffer_Buffer.from(chunk, encoding as "utf8");
        if (state.decoder !== null) chunk = state.decoder.write(chunk as Uint8Array);
      }
    } else if (chunk instanceof Uint8Array) {
      if (!(chunk instanceof __ntsc_buffer_Buffer)) chunk = __ntsc_buffer_Buffer.from(chunk);
    } else if (chunk !== undefined) {
      __ntsc_stream_error_or_destroy(stream, __ntsc_errors_invalid_arg_type("chunk", "of type string or an instance of Buffer, TypedArray, or DataView", chunk));
      return false;
    }
  }
  if (chunk === undefined) return false;
  if (addToFront) {
    if (state.endEmitted) {
      __ntsc_stream_error_or_destroy(stream, __ntsc_stream_error("Error", "ERR_STREAM_UNSHIFT_AFTER_END_EVENT", "stream.unshift() after end event"));
      return false;
    }
    if (state.destroyed || state.errored !== null) return false;
    __ntsc_stream_add_chunk(stream, chunk, true);
  } else if (state.ended) {
    __ntsc_stream_error_or_destroy(stream, __ntsc_stream_error("Error", "ERR_STREAM_PUSH_AFTER_EOF", "stream.push() after EOF"));
    return false;
  } else if (state.destroyed || state.errored !== null) {
    return false;
  } else {
    state.reading = false;
    if (state.decoder !== null && !(typeof chunk === "string")) {
      const text = state.decoder.write(chunk as Uint8Array);
      if (state.objectMode || text.length > 0) __ntsc_stream_add_chunk(stream, text, false);
      else __ntsc_stream_maybe_read_more(stream);
    } else {
      __ntsc_stream_add_chunk(stream, chunk, false);
    }
  }
  return !state.ended && (state.length < state.highWaterMark || state.length === 0);
}

function __ntsc_stream_add_chunk(stream: __ntsc_stream_Readable, chunk: __NtscStreamChunk, addToFront: boolean): void {
  const state = stream._readableState;
  if (state.flowing === true && state.length === 0 && !state.sync && stream.listenerCount("data") > 0) {
    // Straight to 'data': nothing buffered and someone is consuming.
    state.dataEmitted = true;
    stream.emit("data", chunk);
  } else {
    state.length += __ntsc_stream_chunk_length(chunk, state.objectMode);
    if (addToFront) {
      const front: __NtscStreamChunk[] = [chunk];
      let index = state.bufferHead;
      while (index < state.buffer.length) {
        __ntsc_array_push_native(front, state.buffer[index]);
        index += 1;
      }
      state.buffer = front;
      state.bufferHead = 0;
    } else {
      __ntsc_array_push_native(state.buffer, chunk);
    }
    if (state.needReadable) __ntsc_stream_emit_readable(stream);
  }
  __ntsc_stream_maybe_read_more(stream);
}

function __ntsc_stream_on_eof_chunk(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  if (state.ended) return;
  if (state.decoder !== null) {
    const rest = state.decoder.end();
    if (rest.length > 0) {
      __ntsc_array_push_native(state.buffer, rest);
      state.length += state.objectMode ? 1 : rest.length;
    }
  }
  state.ended = true;
  if (state.sync) {
    __ntsc_stream_emit_readable(stream);
  } else {
    state.needReadable = false;
    state.emittedReadable = true;
    __ntsc_stream_emit_readable_now(stream);
  }
}

function __ntsc_stream_emit_readable(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  state.needReadable = false;
  if (!state.emittedReadable) {
    state.emittedReadable = true;
    __ntsc_stream_tick((): void => { __ntsc_stream_emit_readable_now(stream); }, []);
  }
}

function __ntsc_stream_emit_readable_now(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  if (!state.destroyed && state.errored === null && (state.length > 0 || state.ended)) {
    stream.emit("readable");
    state.emittedReadable = false;
  }
  state.needReadable = state.flowing !== true && !state.ended && state.length <= state.highWaterMark;
  __ntsc_stream_flow(stream);
}

function __ntsc_stream_maybe_read_more(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  if (!state.readingMore && state.constructed) {
    state.readingMore = true;
    __ntsc_stream_tick((): void => {
      while (!state.reading && !state.ended && (state.length < state.highWaterMark || state.flowing === true && state.length === 0)) {
        const before = state.length;
        stream.read(0);
        if (before === state.length) break;
      }
      state.readingMore = false;
    }, []);
  }
}

function __ntsc_stream_how_much_to_read(n: number, state: __ntsc_stream_ReadableState): number {
  if (n <= 0 || state.length === 0 && state.ended) return 0;
  if (state.objectMode) return 1;
  if (n !== n) {
    // NaN: the first chunk when flowing, else everything.
    if (state.flowing === true && state.length > 0) return __ntsc_stream_chunk_length(state.first(), false);
    return state.length;
  }
  if (n <= state.length) return n;
  return state.ended ? state.length : 0;
}

function __ntsc_stream_read(stream: __ntsc_stream_Readable, nArg: number | undefined): __NtscStreamChunk {
  const state = stream._readableState;
  let n = nArg === undefined ? NaN : nArg;
  if (n > state.highWaterMark) state.highWaterMark = __ntsc_stream_compute_hwm(n);
  const original = n;
  if (n !== 0) state.emittedReadable = false;
  // read(0) with enough data, or after the end, only triggers 'readable'/'end'.
  if (n === 0 && state.needReadable && ((state.highWaterMark !== 0 ? state.length >= state.highWaterMark : state.length > 0) || state.ended)) {
    if (state.length === 0 && state.ended) __ntsc_stream_end_readable(stream);
    else __ntsc_stream_emit_readable(stream);
    return null;
  }
  n = __ntsc_stream_how_much_to_read(n, state);
  if (n === 0 && state.ended) {
    if (state.length === 0) __ntsc_stream_end_readable(stream);
    return null;
  }
  let doRead = state.needReadable;
  if (state.length === 0 || state.length - n < state.highWaterMark) doRead = true;
  if (state.ended || state.reading || state.destroyed || state.errored !== null || !state.constructed) doRead = false;
  else if (doRead) {
    state.reading = true;
    state.sync = true;
    if (state.length === 0) state.needReadable = true;
    try {
      stream._read(state.highWaterMark);
    } catch (error) {
      __ntsc_stream_error_or_destroy(stream, error);
    }
    state.sync = false;
    if (!state.reading) n = __ntsc_stream_how_much_to_read(original, state);
  }
  let ret: __NtscStreamChunk = null;
  if (n > 0) ret = __ntsc_stream_from_list(n, state);
  if (ret === null) {
    state.needReadable = state.length <= state.highWaterMark;
    n = 0;
  } else {
    state.length -= n;
    if (state.multiAwaitDrain) state.awaitDrainWriters = 0;
    else state.awaitDrainWriters = 0;
  }
  if (state.length === 0) {
    if (!state.ended) state.needReadable = true;
    if (original !== n && state.ended) __ntsc_stream_end_readable(stream);
  }
  if (ret !== null && !state.errorEmitted && !state.closeEmitted) {
    state.dataEmitted = true;
    stream.emit("data", ret);
  }
  return ret;
}

function __ntsc_stream_compute_hwm(n: number): number {
  let value = 1;
  while (value < n) value = value * 2;
  return value;
}

/** n bytes (or one object) from the buffer: whole chunks, a split chunk, or a concatenation. */
function __ntsc_stream_from_list(n: number, state: __ntsc_stream_ReadableState): __NtscStreamChunk {
  if (state.bufferedCount() === 0) return null;
  if (state.objectMode) return state.shift();
  const first = state.first();
  const firstLength = __ntsc_stream_chunk_length(first, false);
  if (n === state.length && state.bufferedCount() === 1) return state.shift();
  if (n === firstLength) return state.shift();
  if (n < firstLength) {
    if (typeof first === "string") {
      state.buffer[state.bufferHead] = first.slice(n);
      return first.slice(0, n);
    }
    const bytes = first as __ntsc_buffer_Buffer;
    state.buffer[state.bufferHead] = bytes.subarray(n);
    return bytes.subarray(0, n);
  }
  // Across chunks.
  if (typeof first === "string") {
    let text = "";
    while (text.length < n && state.bufferedCount() > 0) {
      const chunk = state.first() as string;
      const need = n - text.length;
      if (chunk.length <= need) {
        text = text + chunk;
        state.shift();
      } else {
        text = text + chunk.slice(0, need);
        state.buffer[state.bufferHead] = chunk.slice(need);
      }
    }
    return text;
  }
  const out = __ntsc_buffer_Buffer.allocUnsafe(n);
  let filled = 0;
  while (filled < n && state.bufferedCount() > 0) {
    const chunk = state.first() as __ntsc_buffer_Buffer;
    const need = n - filled;
    if (chunk.length <= need) {
      out.set(chunk, filled);
      filled += chunk.length;
      state.shift();
    } else {
      out.set(chunk.subarray(0, need), filled);
      filled += need;
      state.buffer[state.bufferHead] = chunk.subarray(need);
    }
  }
  return out;
}

function __ntsc_stream_end_readable(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  if (!state.endEmitted) {
    state.ended = true;
    __ntsc_stream_tick((): void => { __ntsc_stream_end_readable_tick(stream); }, []);
  }
}

function __ntsc_stream_end_readable_tick(stream: __ntsc_stream_Readable): void {
  const state = stream._readableState;
  if (state.errored === null && !state.closeEmitted && !state.endEmitted && state.length === 0) {
    state.endEmitted = true;
    stream.emit("end");
    const duplex = stream.__ntsc_is_duplex ? stream as unknown as __ntsc_stream_Duplex : null;
    if (duplex !== null && duplex.writable && duplex.allowHalfOpen === false) {
      // Node's endWritableNT: the writable side ends on the next tick, so a
      // write queued by an 'end' listener still goes out.
      __ntsc_stream_tick((): void => {
        if (duplex.writable && !duplex._writableState.ending && !duplex.destroyed) duplex.end();
      }, []);
    } else if (state.autoDestroy) {
      const writable = duplex !== null ? duplex._writableState : null;
      if (writable === null || (writable.autoDestroy && (writable.finished || !duplex!.__ntsc_writable_side))) stream.destroy();
    }
  }
}

// --- pipe ------------------------------------------------------------------------------

function __ntsc_stream_pipe<T extends __ntsc_stream_Writable>(source: __ntsc_stream_Readable, dest: T, options: { end?: boolean } | undefined): T {
  const state = source._readableState;
  __ntsc_array_push_native(state.pipes, dest as __ntsc_stream_Writable);
  // Node: `dest !== process.stdout && dest !== process.stderr` (they are never ended by a pipe).
  const doEnd = (options === undefined || options.end !== false) &&
    __ntsc_json_plain_get_property_api<unknown>(dest, "__ntsc_process_stdio") !== true;
  let cleanedUp = false;
  const onend = (): void => {
    dest.end();
  };
  const ondrain = (): void => {
    if (state.awaitDrainWriters > 0) state.awaitDrainWriters -= 1;
    if (state.awaitDrainWriters === 0 && source.listenerCount("data") > 0) {
      state.flowing = true;
      __ntsc_stream_flow(source);
    }
  };
  const ondata = (chunk: unknown): void => {
    const ret = dest.write(chunk);
    if (ret === false) {
      if (!cleanedUp) {
        state.awaitDrainWriters += 1;
      }
      source.pause();
    }
  };
  const cleanup = (): void => {
    cleanedUp = true;
    dest.removeListener("close", onclose);
    dest.removeListener("finish", onfinish);
    dest.removeListener("drain", ondrain);
    dest.removeListener("error", onerror);
    dest.removeListener("unpipe", onunpipe);
    source.removeListener("end", onend);
    source.removeListener("end", unpipe);
    source.removeListener("data", ondata);
  };
  const unpipe = (): void => {
    source.unpipe(dest as __ntsc_stream_Writable);
  };
  const onerror = (error: unknown): void => {
    unpipe();
    dest.removeListener("error", onerror);
    if (dest.listenerCount("error") === 0) {
      // A destination may be no Writable (an http OutgoingMessage): no state to look at.
      const state = __ntsc_json_plain_get_property_api<unknown>(dest, "_writableState");
      const emitted = state !== undefined && state !== null ? __ntsc_json_plain_get_property_api<unknown>(state, "errorEmitted") : true;
      if (emitted === false) __ntsc_stream_error_or_destroy(dest, error);
      else dest.emit("error", error);
    }
  };
  const onclose = (): void => {
    dest.removeListener("finish", onfinish);
    unpipe();
  };
  const onfinish = (): void => {
    dest.removeListener("close", onclose);
    unpipe();
  };
  const onunpipe = (readable: unknown): void => {
    if (readable === source) cleanup();
  };
  source.on("data", ondata);
  dest.on("unpipe", onunpipe);
  if (doEnd) source.on("end", onend);
  else source.on("end", unpipe);
  dest.on("drain", ondrain);
  dest.prependListener("error", onerror);
  dest.once("close", onclose);
  dest.once("finish", onfinish);
  dest.emit("pipe", source);
  // Node reads the getter: any writable-like destination has it.
  if (__ntsc_json_plain_get_property_api<unknown>(dest, "__ntsc_get_writableNeedDrain") !== undefined && dest.writableNeedDrain === true) source.pause();
  else if (state.flowing !== true) source.resume();
  return dest;
}

// --- Writable ----------------------------------------------------------------------------

// Node 22's defaults (64 KiB for bytes, 16 objects), changeable per process.
let __ntsc_stream_default_hwm = 65536;
let __ntsc_stream_default_object_hwm = 16;

function __ntsc_stream_getDefaultHighWaterMark(objectMode?: boolean): number {
  return objectMode ? __ntsc_stream_default_object_hwm : __ntsc_stream_default_hwm;
}

function __ntsc_stream_setDefaultHighWaterMark(objectMode: boolean, value: number): void {
  if (typeof value !== "number" || value !== value || value < 0) {
    const error = new TypeError("The \"value\" argument must be of type number. Received " + typeof value);
    (error as unknown as Record<string, unknown>)["code"] = "ERR_INVALID_ARG_VALUE";
    throw error;
  }
  if (objectMode) __ntsc_stream_default_object_hwm = value;
  else __ntsc_stream_default_hwm = value;
}

class __ntsc_stream_WriteRequest {
  chunk: __NtscStreamChunk;
  encoding: string;
  callback: __NtscStreamCallback;
  constructor(chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback) {
    this.chunk = chunk;
    this.encoding = encoding;
    this.callback = callback;
  }
}

class __ntsc_stream_WritableState {
  objectMode: boolean;
  highWaterMark: number;
  finalCalled: boolean;
  needDrain: boolean;
  ending: boolean;
  ended: boolean;
  finished: boolean;
  destroyed: boolean;
  decodeStrings: boolean;
  defaultEncoding: string;
  length: number;
  writing: boolean;
  corked: number;
  sync: boolean;
  bufferProcessing: boolean;
  writecb: __NtscStreamCallback | null;
  writelen: number;
  buffered: __ntsc_stream_WriteRequest[];
  bufferedIndex: number;
  pendingcb: number;
  constructed: boolean;
  prefinished: boolean;
  errorEmitted: boolean;
  emitClose: boolean;
  autoDestroy: boolean;
  errored: unknown;
  closed: boolean;
  closeEmitted: boolean;
  onFinished: __NtscStreamCallback[];

  constructor(options: __NtscStreamOptions | undefined, isDuplex: boolean) {
    this.objectMode = options !== undefined && (options.objectMode === true || isDuplex && options.writableObjectMode === true);
    const hwm = options === undefined ? undefined : (isDuplex && options.writableHighWaterMark !== undefined ? options.writableHighWaterMark : options.highWaterMark);
    this.highWaterMark = hwm === undefined ? __ntsc_stream_getDefaultHighWaterMark(this.objectMode) : __ntsc_stream_check_hwm(hwm);
    this.finalCalled = false;
    this.needDrain = false;
    this.ending = false;
    this.ended = false;
    this.finished = false;
    this.destroyed = false;
    this.decodeStrings = options === undefined || options.decodeStrings !== false;
    this.defaultEncoding = options !== undefined && options.defaultEncoding !== undefined ? options.defaultEncoding : "utf8";
    this.length = 0;
    this.writing = false;
    this.corked = 0;
    this.sync = true;
    this.bufferProcessing = false;
    this.writecb = null;
    this.writelen = 0;
    this.buffered = [];
    this.bufferedIndex = 0;
    this.pendingcb = 0;
    this.constructed = true;
    this.prefinished = false;
    this.errorEmitted = false;
    this.emitClose = options === undefined || options.emitClose !== false;
    this.autoDestroy = options === undefined || options.autoDestroy !== false;
    this.errored = null;
    this.closed = false;
    this.closeEmitted = false;
    this.onFinished = [];
  }

  bufferedRequestCount(): number {
    return this.buffered.length - this.bufferedIndex;
  }
}

/** What a writable stream is to these functions (Writable, or Duplex's writable side). */
interface __NtscWritableLike {
  _writableState: __ntsc_stream_WritableState;
  destroyed: boolean;
  emit(event: string, ...args: unknown[]): boolean;
  _write(chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback): void;
  __ntsc_writev_option: __NtscStreamWritev | null;
  __ntsc_final_option: __NtscStreamFinal | null;
  destroy(error?: unknown, callback?: __NtscStreamCallback): unknown;
}

function __ntsc_stream_nop(): void {}

type __NtscStreamWritev = (this: unknown, chunks: { chunk: __NtscStreamChunk; encoding: string }[], callback: __NtscStreamCallback) => void;
type __NtscStreamFinal = (this: unknown, callback: __NtscStreamCallback) => void;

/**
 * `_writev`/`_final` as Node sees them: the option given to the constructor, or
 * a method of the stream's class (a subclass, a Transform, net.Socket). Writable
 * itself has neither (Node: `Writable.prototype._writev = null`, no `_final`),
 * so the lookup is by name at run time, not a method of the base.
 */
function __ntsc_stream_writev_of(stream: __NtscWritableLike): __NtscStreamWritev | null {
  if (stream.__ntsc_writev_option !== null) return stream.__ntsc_writev_option;
  const own = __ntsc_json_plain_get_property_api<unknown>(stream, "_writev");
  return typeof own === "function" ? own as __NtscStreamWritev : null;
}

function __ntsc_stream_final_of(stream: __NtscWritableLike): __NtscStreamFinal | null {
  if (stream.__ntsc_final_option !== null) return stream.__ntsc_final_option;
  const own = __ntsc_json_plain_get_property_api<unknown>(stream, "_final");
  return typeof own === "function" ? own as __NtscStreamFinal : null;
}

function __ntsc_stream_write(stream: __NtscWritableLike, chunkArg: __NtscStreamChunk, encodingArg: string | __NtscStreamCallback | undefined, callbackArg: __NtscStreamCallback | undefined): boolean {
  const state = stream._writableState;
  let encoding = state.defaultEncoding;
  let callback: __NtscStreamCallback = __ntsc_stream_nop;
  if (typeof encodingArg === "function") callback = encodingArg;
  else {
    if (encodingArg !== undefined && encodingArg !== null) encoding = encodingArg;
    if (callbackArg !== undefined) callback = callbackArg;
  }
  let chunk = chunkArg;
  if (chunk === null) {
    throw __ntsc_stream_error("TypeError", "ERR_STREAM_NULL_VALUES", "May not write null values to stream");
  }
  if (!state.objectMode) {
    if (typeof chunk === "string") {
      if (state.decodeStrings) {
        chunk = __ntsc_buffer_Buffer.from(chunk, encoding as "utf8");
        encoding = "buffer";
      }
    } else if (chunk instanceof Uint8Array) {
      if (!(chunk instanceof __ntsc_buffer_Buffer)) chunk = __ntsc_buffer_Buffer.from(chunk);
      encoding = "buffer";
    } else {
      throw __ntsc_errors_invalid_arg_type("chunk", "of type string or an instance of Buffer, TypedArray, or DataView", chunk);
    }
  }
  let error: Error | null = null;
  if (state.ending) error = __ntsc_stream_error("Error", "ERR_STREAM_WRITE_AFTER_END", "write after end");
  else if (state.destroyed) error = __ntsc_stream_error("Error", "ERR_STREAM_DESTROYED", "Cannot call write after a stream was destroyed");
  if (error !== null) {
    const failure = error;
    __ntsc_stream_tick((): void => { callback(failure); }, []);
    __ntsc_stream_error_or_destroy(stream, failure, true);
    return false;
  }
  state.pendingcb += 1;
  return __ntsc_stream_write_or_buffer(stream, state, chunk, encoding, callback);
}

function __ntsc_stream_write_or_buffer(stream: __NtscWritableLike, state: __ntsc_stream_WritableState, chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback): boolean {
  const length = __ntsc_stream_chunk_length(chunk, state.objectMode);
  state.length += length;
  const ret = state.length < state.highWaterMark;
  if (!ret) state.needDrain = true;
  if (state.writing || state.corked > 0 || state.errored !== null || !state.constructed) {
    __ntsc_array_push_native(state.buffered, new __ntsc_stream_WriteRequest(chunk, encoding, callback));
  } else {
    state.writelen = length;
    state.writecb = callback;
    state.writing = true;
    state.sync = true;
    stream._write(chunk, encoding, (error?: unknown): void => { __ntsc_stream_on_write(stream, error); });
    state.sync = false;
  }
  return ret && state.errored === null && !state.destroyed;
}

function __ntsc_stream_on_write(stream: __NtscWritableLike, error: unknown): void {
  const state = stream._writableState;
  const sync = state.sync;
  const callback = state.writecb;
  if (callback === null) {
    __ntsc_stream_error_or_destroy(stream, __ntsc_stream_error("Error", "ERR_MULTIPLE_CALLBACK", "Callback called multiple times"));
    return;
  }
  state.writing = false;
  state.writecb = null;
  state.length -= state.writelen;
  state.writelen = 0;
  if (error !== undefined && error !== null) {
    if (state.errored === null) state.errored = error;
    if (sync) __ntsc_stream_tick((): void => { __ntsc_stream_on_write_error(stream, state, error, callback); }, []);
    else __ntsc_stream_on_write_error(stream, state, error, callback);
    return;
  }
  if (state.bufferedRequestCount() > 0) __ntsc_stream_clear_buffer(stream, state);
  if (sync) {
    __ntsc_stream_tick((): void => { __ntsc_stream_after_write(stream, state, callback); }, []);
  } else {
    __ntsc_stream_after_write(stream, state, callback);
  }
}

function __ntsc_stream_on_write_error(stream: __NtscWritableLike, state: __ntsc_stream_WritableState, error: unknown, callback: __NtscStreamCallback): void {
  state.pendingcb -= 1;
  callback(error);
  __ntsc_stream_error_buffer(state);
  __ntsc_stream_error_or_destroy(stream, error);
}

function __ntsc_stream_after_write(stream: __NtscWritableLike, state: __ntsc_stream_WritableState, callback: __NtscStreamCallback): void {
  const needDrain = !state.ending && !stream.destroyed && state.length === 0 && state.needDrain;
  if (needDrain) {
    state.needDrain = false;
    stream.emit("drain");
  }
  state.pendingcb -= 1;
  callback();
  if (state.destroyed) __ntsc_stream_error_buffer(state);
  __ntsc_stream_finish_maybe(stream, state, false);
}

function __ntsc_stream_error_buffer(state: __ntsc_stream_WritableState): void {
  if (state.writing) return;
  let index = state.bufferedIndex;
  while (index < state.buffered.length) {
    const request = state.buffered[index]!;
    state.length -= __ntsc_stream_chunk_length(request.chunk, state.objectMode);
    const error = state.errored !== null ? state.errored : __ntsc_stream_error("Error", "ERR_STREAM_DESTROYED", "Cannot call write after a stream was destroyed");
    request.callback(error);
    index += 1;
  }
  const callbacks = state.onFinished;
  state.onFinished = [];
  let at = 0;
  while (at < callbacks.length) {
    callbacks[at]!(state.errored !== null ? state.errored : __ntsc_stream_error("Error", "ERR_STREAM_DESTROYED", "Cannot call end after a stream was destroyed"));
    at += 1;
  }
  state.buffered = [];
  state.bufferedIndex = 0;
}

function __ntsc_stream_clear_buffer(stream: __NtscWritableLike, state: __ntsc_stream_WritableState): void {
  if (state.corked > 0 || state.bufferProcessing || state.destroyed || !state.constructed) return;
  state.bufferProcessing = true;
  const count = state.bufferedRequestCount();
  const writev = count > 1 ? __ntsc_stream_writev_of(stream) : null;
  if (writev !== null) {
    state.pendingcb -= count - 1;
    const requests: __ntsc_stream_WriteRequest[] = [];
    let index = state.bufferedIndex;
    while (index < state.buffered.length) {
      __ntsc_array_push_native(requests, state.buffered[index]!);
      index += 1;
    }
    const chunks: { chunk: __NtscStreamChunk; encoding: string }[] = [];
    let length = 0;
    let at = 0;
    while (at < requests.length) {
      __ntsc_array_push_native(chunks, { chunk: requests[at]!.chunk, encoding: requests[at]!.encoding });
      length += __ntsc_stream_chunk_length(requests[at]!.chunk, state.objectMode);
      at += 1;
    }
    const callback = (error?: unknown): void => {
      let call = 0;
      while (call < requests.length) {
        requests[call]!.callback(error);
        call += 1;
      }
    };
    state.buffered = [];
    state.bufferedIndex = 0;
    state.writelen = length;
    state.writecb = callback;
    state.writing = true;
    state.sync = true;
    writev.call(stream, chunks, (error?: unknown): void => { __ntsc_stream_on_write(stream, error); });
    state.sync = false;
  } else {
    while (state.bufferedIndex < state.buffered.length && !state.writing) {
      const request = state.buffered[state.bufferedIndex]!;
      state.bufferedIndex += 1;
      state.writelen = __ntsc_stream_chunk_length(request.chunk, state.objectMode);
      state.writecb = request.callback;
      state.writing = true;
      state.sync = true;
      stream._write(request.chunk, request.encoding, (error?: unknown): void => { __ntsc_stream_on_write(stream, error); });
      state.sync = false;
    }
    if (state.bufferedIndex >= state.buffered.length) {
      state.buffered = [];
      state.bufferedIndex = 0;
    }
  }
  state.bufferProcessing = false;
}

function __ntsc_stream_end(stream: __NtscWritableLike, chunk: __NtscStreamChunk, encodingArg: string | __NtscStreamCallback | undefined, callbackArg: __NtscStreamCallback | undefined): void {
  const state = stream._writableState;
  let callback: __NtscStreamCallback | undefined = undefined;
  let encoding: string | undefined = undefined;
  if (typeof chunk === "function") {
    callback = chunk as __NtscStreamCallback;
    chunk = null;
  } else if (typeof encodingArg === "function") {
    callback = encodingArg;
  } else {
    encoding = encodingArg;
    callback = callbackArg;
  }
  if (chunk !== null && chunk !== undefined) __ntsc_stream_write(stream, chunk, encoding, undefined);
  if (state.corked > 0) {
    state.corked = 1;
    __ntsc_stream_uncork(stream);
  }
  let error: Error | null = null;
  if (state.errored === null && !state.ending) {
    state.ending = true;
    __ntsc_stream_finish_maybe(stream, state, true);
    state.ended = true;
  } else if (state.finished) {
    error = __ntsc_stream_error("Error", "ERR_STREAM_ALREADY_FINISHED", "Cannot call end after a stream was finished");
  } else if (state.destroyed) {
    error = __ntsc_stream_error("Error", "ERR_STREAM_DESTROYED", "Cannot call end after a stream was destroyed");
  }
  if (callback !== undefined) {
    const done = callback;
    if (error !== null) {
      const failure = error;
      __ntsc_stream_tick((): void => { done(failure); }, []);
    } else if (state.finished) {
      __ntsc_stream_tick((): void => { done(); }, []);
    } else {
      __ntsc_array_push_native(state.onFinished, done);
    }
  }
}

function __ntsc_stream_uncork(stream: __NtscWritableLike): void {
  const state = stream._writableState;
  if (state.corked > 0) {
    state.corked -= 1;
    if (!state.writing) __ntsc_stream_clear_buffer(stream, state);
  }
}

function __ntsc_stream_need_finish(state: __ntsc_stream_WritableState): boolean {
  return state.ending && !state.destroyed && state.constructed && state.length === 0 && state.errored === null &&
    state.bufferedRequestCount() === 0 && !state.finished && !state.writing && !state.errorEmitted && !state.closeEmitted;
}

function __ntsc_stream_prefinish(stream: __NtscWritableLike, state: __ntsc_stream_WritableState): void {
  if (!state.prefinished && !state.finalCalled) {
    const final = __ntsc_stream_final_of(stream);
    if (final !== null && !state.destroyed) {
      state.finalCalled = true;
      state.sync = true;
      state.pendingcb += 1;
      let called = false;
      try {
        final.call(stream, (error?: unknown): void => {
          if (called) {
            __ntsc_stream_error_or_destroy(stream, __ntsc_stream_error("Error", "ERR_MULTIPLE_CALLBACK", "Callback called multiple times"));
            return;
          }
          called = true;
          state.pendingcb -= 1;
          if (error !== undefined && error !== null) {
            const callbacks = state.onFinished;
            state.onFinished = [];
            let index = 0;
            while (index < callbacks.length) {
              callbacks[index]!(error);
              index += 1;
            }
            __ntsc_stream_error_or_destroy(stream, error, state.sync);
          } else if (__ntsc_stream_need_finish(state)) {
            state.prefinished = true;
            stream.emit("prefinish");
            state.pendingcb += 1;
            __ntsc_stream_tick((): void => { __ntsc_stream_finish(stream, state); }, []);
          }
        });
      } catch (error) {
        __ntsc_stream_error_or_destroy(stream, error, true);
      }
      state.sync = false;
    } else {
      state.prefinished = true;
      stream.emit("prefinish");
    }
  }
}

function __ntsc_stream_finish_maybe(stream: __NtscWritableLike, state: __ntsc_stream_WritableState, sync: boolean): void {
  if (__ntsc_stream_need_finish(state)) {
    __ntsc_stream_prefinish(stream, state);
    if (state.pendingcb === 0) {
      if (sync) {
        state.pendingcb += 1;
        __ntsc_stream_tick((): void => {
          if (__ntsc_stream_need_finish(state)) __ntsc_stream_finish(stream, state);
          else state.pendingcb -= 1;
        }, []);
      } else if (__ntsc_stream_need_finish(state)) {
        state.pendingcb += 1;
        __ntsc_stream_finish(stream, state);
      }
    }
  }
}

function __ntsc_stream_finish(stream: __NtscWritableLike, state: __ntsc_stream_WritableState): void {
  state.pendingcb -= 1;
  state.finished = true;
  const callbacks = state.onFinished;
  state.onFinished = [];
  let index = 0;
  while (index < callbacks.length) {
    callbacks[index]!();
    index += 1;
  }
  stream.emit("finish");
  if (state.autoDestroy) {
    if (stream instanceof __ntsc_stream_Duplex) {
      const readable = stream._readableState;
      if (readable.endEmitted || !stream.__ntsc_readable_side) stream.destroy();
    } else {
      stream.destroy();
    }
  }
}

class __ntsc_stream_Writable extends __ntsc_stream_Stream {
  _writableState: __ntsc_stream_WritableState;
  destroyed: boolean;
  __ntsc_write_option: ((this: unknown, chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback) => void) | null;
  __ntsc_writev_option: __NtscStreamWritev | null;
  __ntsc_final_option: __NtscStreamFinal | null;
  __ntsc_destroy_option: ((this: unknown, error: unknown, callback: __NtscStreamCallback) => void) | null;

  constructor(options?: __NtscStreamOptions) {
    super(options);
    this._writableState = new __ntsc_stream_WritableState(options, false);
    this.destroyed = false;
    this.__ntsc_write_option = options !== undefined && options.write !== undefined ? options.write : null;
    this.__ntsc_writev_option = options !== undefined && options.writev !== undefined ? options.writev : null;
    this.__ntsc_final_option = options !== undefined && options.final !== undefined ? options.final : null;
    this.__ntsc_destroy_option = options !== undefined && options.destroy !== undefined ? options.destroy : null;
    __ntsc_stream_bind_signal(options, this, (error: unknown): void => { this.destroy(error); });
  }

  get writable(): boolean {
    const state = this._writableState;
    return !state.destroyed && state.errored === null && !state.ending && !state.ended;
  }

  get writableEnded(): boolean {
    return this._writableState.ending;
  }

  get writableFinished(): boolean {
    return this._writableState.finished;
  }

  get writableLength(): number {
    return this._writableState.length;
  }

  get writableHighWaterMark(): number {
    return this._writableState.highWaterMark;
  }

  get writableObjectMode(): boolean {
    return this._writableState.objectMode;
  }

  get writableCorked(): number {
    return this._writableState.corked;
  }

  get writableNeedDrain(): boolean {
    const state = this._writableState;
    return !state.destroyed && !state.ending && state.needDrain;
  }

  get closed(): boolean {
    return this._writableState.closed;
  }

  get errored(): unknown {
    return this._writableState.errored;
  }

  _write(chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback): void {
    if (this.__ntsc_write_option !== null) {
      this.__ntsc_write_option.call(this, chunk, encoding, callback);
      return;
    }
    if (this.__ntsc_writev_option !== null) {
      this.__ntsc_writev_option.call(this, [{ chunk: chunk, encoding: encoding }], callback);
      return;
    }
    throw __ntsc_stream_error("Error", "ERR_METHOD_NOT_IMPLEMENTED", "The _write() method is not implemented");
  }

  write(chunk: __NtscStreamChunk, encoding?: string | __NtscStreamCallback, callback?: __NtscStreamCallback): boolean {
    return __ntsc_stream_write(this, chunk, encoding, callback);
  }

  end(chunk?: __NtscStreamChunk, encoding?: string | __NtscStreamCallback, callback?: __NtscStreamCallback): this {
    __ntsc_stream_end(this, chunk === undefined ? null : chunk, encoding, callback);
    return this;
  }

  cork(): void {
    this._writableState.corked += 1;
  }

  uncork(): void {
    __ntsc_stream_uncork(this);
  }

  setDefaultEncoding(encoding: string): this {
    this._writableState.defaultEncoding = ("" + encoding).toLowerCase();
    return this;
  }

  destroy(error?: unknown, callback?: __NtscStreamCallback): this {
    __ntsc_stream_destroy(this, error, callback);
    return this;
  }

  _destroy(error: unknown, callback: __NtscStreamCallback): void {
    if (this.__ntsc_destroy_option !== null) {
      this.__ntsc_destroy_option.call(this, error, callback);
      return;
    }
    callback(error);
  }
}

// --- Duplex, Transform, PassThrough ---------------------------------------------------------

class __ntsc_stream_Duplex extends __ntsc_stream_Readable {
  _writableState: __ntsc_stream_WritableState;
  allowHalfOpen: boolean;
  __ntsc_readable_side: boolean;
  __ntsc_writable_side: boolean;
  __ntsc_write_option: ((this: unknown, chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback) => void) | null;
  __ntsc_writev_option: __NtscStreamWritev | null;
  __ntsc_final_option: __NtscStreamFinal | null;

  constructor(options?: __NtscStreamOptions & { readable?: boolean; writable?: boolean }) {
    super(options, true);
    this.__ntsc_is_duplex = true;
    this._readableState = new __ntsc_stream_ReadableState(options, true);
    this._writableState = new __ntsc_stream_WritableState(options, true);
    this.allowHalfOpen = options === undefined || options.allowHalfOpen !== false;
    this.__ntsc_readable_side = options === undefined || options.readable !== false;
    this.__ntsc_writable_side = options === undefined || options.writable !== false;
    if (!this.__ntsc_readable_side) {
      this._readableState.readableListening = true;
      this._readableState.ended = true;
      this._readableState.endEmitted = true;
    }
    if (!this.__ntsc_writable_side) {
      this._writableState.ending = true;
      this._writableState.ended = true;
      this._writableState.finished = true;
    }
    this.__ntsc_write_option = options !== undefined && options.write !== undefined ? options.write : null;
    this.__ntsc_writev_option = options !== undefined && options.writev !== undefined ? options.writev : null;
    this.__ntsc_final_option = options !== undefined && options.final !== undefined ? options.final : null;
    __ntsc_stream_bind_signal(options, this, (error: unknown): void => { this.destroy(error); });
  }

  get writable(): boolean {
    const state = this._writableState;
    return this.__ntsc_writable_side && !state.destroyed && state.errored === null && !state.ending && !state.ended;
  }

  get writableEnded(): boolean {
    return this._writableState.ending;
  }

  get writableFinished(): boolean {
    return this._writableState.finished;
  }

  get writableLength(): number {
    return this._writableState.length;
  }

  get writableHighWaterMark(): number {
    return this._writableState.highWaterMark;
  }

  get writableObjectMode(): boolean {
    return this._writableState.objectMode;
  }

  get writableCorked(): number {
    return this._writableState.corked;
  }

  get writableNeedDrain(): boolean {
    const state = this._writableState;
    return !state.destroyed && !state.ending && state.needDrain;
  }

  _write(chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback): void {
    if (this.__ntsc_write_option !== null) {
      this.__ntsc_write_option.call(this, chunk, encoding, callback);
      return;
    }
    if (this.__ntsc_writev_option !== null) {
      this.__ntsc_writev_option.call(this, [{ chunk: chunk, encoding: encoding }], callback);
      return;
    }
    throw __ntsc_stream_error("Error", "ERR_METHOD_NOT_IMPLEMENTED", "The _write() method is not implemented");
  }

  write(chunk: __NtscStreamChunk, encoding?: string | __NtscStreamCallback, callback?: __NtscStreamCallback): boolean {
    return __ntsc_stream_write(this, chunk, encoding, callback);
  }

  end(chunk?: __NtscStreamChunk, encoding?: string | __NtscStreamCallback, callback?: __NtscStreamCallback): this {
    __ntsc_stream_end(this, chunk === undefined ? null : chunk, encoding, callback);
    return this;
  }

  cork(): void {
    this._writableState.corked += 1;
  }

  uncork(): void {
    __ntsc_stream_uncork(this);
  }

  setDefaultEncoding(encoding: string): this {
    this._writableState.defaultEncoding = ("" + encoding).toLowerCase();
    return this;
  }
}

class __ntsc_stream_Transform extends __ntsc_stream_Duplex {
  __ntsc_transform_option: ((this: unknown, chunk: __NtscStreamChunk, encoding: string, callback: (error?: unknown, data?: __NtscStreamChunk) => void) => void) | null;
  __ntsc_flush_option: ((this: unknown, callback: (error?: unknown, data?: __NtscStreamChunk) => void) => void) | null;
  __ntsc_pending_callback: __NtscStreamCallback | null;

  constructor(options?: __NtscStreamOptions) {
    super(options);
    this._readableState.sync = false;
    this.__ntsc_transform_option = options !== undefined && options.transform !== undefined ? options.transform : null;
    this.__ntsc_flush_option = options !== undefined && options.flush !== undefined ? options.flush : null;
    this.__ntsc_pending_callback = null;
  }

  _transform(chunk: __NtscStreamChunk, encoding: string, callback: (error?: unknown, data?: __NtscStreamChunk) => void): void {
    if (this.__ntsc_transform_option !== null) {
      this.__ntsc_transform_option.call(this, chunk, encoding, callback);
      return;
    }
    throw __ntsc_stream_error("Error", "ERR_METHOD_NOT_IMPLEMENTED", "The _transform() method is not implemented");
  }

  _flush(callback: (error?: unknown, data?: __NtscStreamChunk) => void): void {
    if (this.__ntsc_flush_option !== null) this.__ntsc_flush_option.call(this, callback);
    else callback();
  }

  _write(chunk: __NtscStreamChunk, encoding: string, callback: __NtscStreamCallback): void {
    const readable = this._readableState;
    const writable = this._writableState;
    const length = readable.length;
    this._transform(chunk, encoding, (error?: unknown, value?: __NtscStreamChunk): void => {
      if (error !== undefined && error !== null) {
        callback(error);
        return;
      }
      if (value !== undefined && value !== null) this.push(value);
      if (writable.ended || length === readable.length || readable.length < readable.highWaterMark) {
        callback();
      } else {
        this.__ntsc_pending_callback = callback;
      }
    });
  }

  _read(_size: number): void {
    const pending = this.__ntsc_pending_callback;
    if (pending !== null) {
      this.__ntsc_pending_callback = null;
      pending();
    }
  }

  _final(callback: __NtscStreamCallback): void {
    this._flush((error?: unknown, data?: __NtscStreamChunk): void => {
      if (error !== undefined && error !== null) {
        callback(error);
        return;
      }
      if (data !== undefined && data !== null) this.push(data);
      this.push(null);
      callback();
    });
  }
}

class __ntsc_stream_PassThrough extends __ntsc_stream_Transform {
  constructor(options?: __NtscStreamOptions) {
    super(options);
  }

  _transform(chunk: __NtscStreamChunk, _encoding: string, callback: (error?: unknown, data?: __NtscStreamChunk) => void): void {
    callback(null, chunk);
  }
}

// --- destroy ---------------------------------------------------------------------------------

type __NtscAnyStream = __ntsc_stream_Readable | __ntsc_stream_Writable;

function __ntsc_stream_states(stream: __NtscAnyStream): { readable: __ntsc_stream_ReadableState | null; writable: __ntsc_stream_WritableState | null } {
  if (stream instanceof __ntsc_stream_Duplex) return { readable: stream._readableState, writable: stream._writableState };
  if (stream instanceof __ntsc_stream_Readable) return { readable: stream._readableState, writable: null };
  return { readable: null, writable: (stream as __ntsc_stream_Writable)._writableState };
}

function __ntsc_stream_destroy(stream: __NtscAnyStream, error: unknown, callback: __NtscStreamCallback | undefined): void {
  const states = __ntsc_stream_states(stream);
  const readable = states.readable;
  const writable = states.writable;
  if ((writable !== null && writable.destroyed) || (readable !== null && readable.destroyed)) {
    if (callback !== undefined) callback(error);
    return;
  }
  if (error !== undefined && error !== null) {
    if (writable !== null && writable.errored === null) writable.errored = error;
    if (readable !== null && readable.errored === null) readable.errored = error;
  }
  if (writable !== null) writable.destroyed = true;
  if (readable !== null) readable.destroyed = true;
  stream.destroyed = true;
  let called = false;
  const onDestroy = (failure?: unknown): void => {
    if (called) return;
    called = true;
    if (failure !== undefined && failure !== null) {
      if (writable !== null && writable.errored === null) writable.errored = failure;
      if (readable !== null && readable.errored === null) readable.errored = failure;
    }
    if (writable !== null) writable.closed = true;
    if (readable !== null) readable.closed = true;
    if (callback !== undefined) callback(failure);
    if (failure !== undefined && failure !== null) {
      __ntsc_stream_tick((): void => { __ntsc_stream_emit_error_close(stream, failure); }, []);
    } else {
      __ntsc_stream_tick((): void => { __ntsc_stream_emit_close(stream); }, []);
    }
  };
  try {
    stream._destroy(error === undefined ? null : error, onDestroy);
  } catch (failure) {
    onDestroy(failure);
  }
}

function __ntsc_stream_emit_error_close(stream: __NtscAnyStream, error: unknown): void {
  __ntsc_stream_emit_error(stream, error);
  __ntsc_stream_emit_close(stream);
}

function __ntsc_stream_emit_close(stream: __NtscAnyStream): void {
  const states = __ntsc_stream_states(stream);
  if (states.writable !== null) states.writable.closeEmitted = true;
  if (states.readable !== null) states.readable.closeEmitted = true;
  const emitClose = (states.writable !== null && states.writable.emitClose) || (states.readable !== null && states.readable.emitClose);
  if (emitClose) stream.emit("close");
}

function __ntsc_stream_emit_error(stream: __NtscAnyStream, error: unknown): void {
  const states = __ntsc_stream_states(stream);
  if ((states.writable !== null && states.writable.errorEmitted) || (states.readable !== null && states.readable.errorEmitted)) return;
  if (states.writable !== null) states.writable.errorEmitted = true;
  if (states.readable !== null) states.readable.errorEmitted = true;
  stream.emit("error", error);
}

function __ntsc_stream_error_or_destroy(stream: unknown, error: unknown, sync?: boolean): void {
  const target = stream as __NtscAnyStream;
  const states = __ntsc_stream_states(target);
  if ((states.writable !== null && states.writable.destroyed) || (states.readable !== null && states.readable.destroyed)) return;
  const autoDestroy = (states.readable !== null && states.readable.autoDestroy) || (states.writable !== null && states.writable.autoDestroy);
  if (autoDestroy) {
    target.destroy(error);
    return;
  }
  if (states.writable !== null && states.writable.errored === null) states.writable.errored = error;
  if (states.readable !== null && states.readable.errored === null) states.readable.errored = error;
  if (sync === true) __ntsc_stream_tick((): void => { __ntsc_stream_emit_error(target, error); }, []);
  else __ntsc_stream_emit_error(target, error);
}

// --- finished / pipeline ---------------------------------------------------------------------

/**
 * finished() on a stream that is neither a Readable nor a Writable (an http
 * OutgoingMessage is a Stream): its members by name, never a Writable's fixed
 * slots (KNOWN_ISSUES §113). It ends with 'close' (now when already closed) or
 * with an 'error'.
 */
function __ntsc_stream_finished_legacy(stream: unknown, callback: __NtscStreamCallback): () => void {
  let done = false;
  const emitter = stream as __ntsc_stream_Stream;
  const onclose = (): void => {
    if (done) return;
    done = true;
    cleanup();
    callback();
  };
  const onerror = (error?: unknown): void => {
    if (done) return;
    done = true;
    cleanup();
    callback(error);
  };
  const cleanup = (): void => {
    emitter.removeListener("close", onclose);
    emitter.removeListener("error", onerror);
  };
  if (__ntsc_json_plain_get_property_api(stream, "closed") === true || __ntsc_json_plain_get_property_api(stream, "destroyed") === true) {
    __ntsc_stream_tick(onclose, []);
    return cleanup;
  }
  emitter.on("close", onclose);
  emitter.on("error", onerror);
  return cleanup;
}

function __ntsc_stream_finished(stream: __NtscAnyStream, optionsOrCallback: { readable?: boolean; writable?: boolean; error?: boolean } | __NtscStreamCallback, callbackArg?: __NtscStreamCallback): () => void {
  const callback = typeof optionsOrCallback === "function" ? optionsOrCallback : callbackArg!;
  if (!(stream instanceof __ntsc_stream_Readable) && !(stream instanceof __ntsc_stream_Writable)) {
    return __ntsc_stream_finished_legacy(stream, callback);
  }
  const options = typeof optionsOrCallback === "function" ? {} : optionsOrCallback;
  const states = __ntsc_stream_states(stream);
  const wantReadable = options.readable !== false && states.readable !== null;
  const wantWritable = options.writable !== false && states.writable !== null;
  let done = false;
  let readableEnded = states.readable !== null && states.readable.endEmitted;
  let writableFinished = states.writable !== null && states.writable.finished;
  const call = (error?: unknown): void => {
    if (done) return;
    done = true;
    callback(error);
  };
  const onend = (): void => {
    readableEnded = true;
    if (!wantWritable || writableFinished) call();
  };
  const onfinish = (): void => {
    writableFinished = true;
    if (!wantReadable || readableEnded) call();
  };
  const onerror = (error: unknown): void => {
    call(error);
  };
  const onclose = (): void => {
    if ((wantReadable && !readableEnded) || (wantWritable && !writableFinished)) {
      call(__ntsc_stream_error("Error", "ERR_STREAM_PREMATURE_CLOSE", "Premature close"));
    } else {
      call();
    }
  };
  stream.on("end", onend);
  stream.on("finish", onfinish);
  if (options.error !== false) stream.on("error", onerror);
  stream.on("close", onclose);
  if ((states.readable !== null && states.readable.closed) || (states.writable !== null && states.writable.closed)) {
    __ntsc_stream_tick((): void => { onclose(); }, []);
  } else if ((!wantReadable || readableEnded) && (!wantWritable || writableFinished)) {
    __ntsc_stream_tick((): void => { call(); }, []);
  }
  return (): void => {
    stream.removeListener("end", onend);
    stream.removeListener("finish", onfinish);
    stream.removeListener("error", onerror);
    stream.removeListener("close", onclose);
  };
}

/** pipeline(a, b, ..., callback): pipes each into the next; the first error destroys them all. */
function __ntsc_stream_pipeline(...items: unknown[]): __NtscAnyStream {
  const last = items[items.length - 1];
  const callback = typeof last === "function" ? last as __NtscStreamCallback : null;
  const streams: __NtscAnyStream[] = [];
  let index = 0;
  while (index < items.length - (callback !== null ? 1 : 0)) {
    __ntsc_array_push_native(streams, items[index] as __NtscAnyStream);
    index += 1;
  }
  if (streams.length < 2) throw __ntsc_stream_error("TypeError", "ERR_MISSING_ARGS", "The \"streams\" argument must be specified");
  let finishedCount = 0;
  let failed = false;
  const destroyAll = (error: unknown): void => {
    let at = 0;
    while (at < streams.length) {
      streams[at]!.destroy(error);
      at += 1;
    }
  };
  let at = 0;
  while (at < streams.length) {
    const stream = streams[at]!;
    const isLast = at === streams.length - 1;
    __ntsc_stream_finished(stream, { readable: !isLast || !(stream instanceof __ntsc_stream_Writable), writable: at > 0 }, (error?: unknown): void => {
      if (failed) return;
      if (error !== undefined && error !== null) {
        failed = true;
        destroyAll(error);
        if (callback !== null) callback(error);
        return;
      }
      finishedCount += 1;
      if (finishedCount === streams.length && callback !== null) callback();
    });
    if (at > 0) (streams[at - 1] as __ntsc_stream_Readable).pipe(stream as __ntsc_stream_Writable);
    at += 1;
  }
  return streams[streams.length - 1]!;
}

/**
 * Node's duplexPair: two Duplex sides wired to each other — what one writes,
 * the other reads; a write completes when the other side reads it; ending one
 * ends the other's readable side.
 */
class __ntsc_stream_DuplexSide extends __ntsc_stream_Duplex {
  __ntsc_other: __ntsc_stream_DuplexSide | null;
  __ntsc_callback: (() => void) | null;

  constructor(options?: unknown) {
    super(options);
    this.__ntsc_other = null;
    this.__ntsc_callback = null;
  }

  _read(_size: number): void {
    const other = this.__ntsc_other!;
    const callback = other.__ntsc_callback;
    if (callback !== null) {
      other.__ntsc_callback = null;
      callback();
    }
  }

  _write(chunk: __NtscStreamChunk, _encoding: string, callback: (error?: unknown) => void): void {
    const length = typeof chunk === "string" ? chunk.length : (chunk as Uint8Array).length;
    if (length === 0) {
      __ntsc_stream_tick((): void => { callback(); }, []);
      return;
    }
    this.__ntsc_other!.push(chunk);
    this.__ntsc_callback = (): void => { callback(); };
  }

  _final(callback: (error?: unknown) => void): void {
    const other = this.__ntsc_other!;
    other.on("end", (): void => { callback(); });
    other.push(null);
  }
}

function __ntsc_stream_duplexPair(options?: unknown): [__ntsc_stream_DuplexSide, __ntsc_stream_DuplexSide] {
  const side0 = new __ntsc_stream_DuplexSide(options);
  const side1 = new __ntsc_stream_DuplexSide(options);
  side0.__ntsc_other = side1;
  side1.__ntsc_other = side0;
  return [side0, side1];
}

/**
 * The stream getters for the other runtimes (native:net, native:http). A runtime
 * sees another runtime's classes through ts-native-types, where the raw classes do
 * not exist: there the receiver is untyped and `socket.readable` is a plain
 * property read that misses the getter (undefined). These functions read them
 * here, where the classes are typed.
 */
export function __ntsc_stream_is_readable(stream: __ntsc_stream_Readable): boolean {
  return stream.readable;
}

/**
 * Node's destroyImpl.undestroy: a destroyed Duplex (a net.Socket connecting
 * again after 'close') gets fresh readable and writable states.
 */
export function __ntsc_stream_undestroy(stream: __ntsc_stream_Duplex): void {
  stream.destroyed = false;
  const r = stream._readableState;
  r.constructed = true;
  r.closed = false;
  r.closeEmitted = false;
  r.destroyed = false;
  r.errored = null;
  r.errorEmitted = false;
  r.reading = false;
  r.ended = false;
  r.endEmitted = false;
  const w = stream._writableState;
  w.constructed = true;
  w.destroyed = false;
  w.closed = false;
  w.closeEmitted = false;
  w.errored = null;
  w.errorEmitted = false;
  w.finalCalled = false;
  w.prefinished = false;
  w.ended = false;
  w.ending = false;
  w.finished = false;
}

export function __ntsc_stream_is_writable(stream: __ntsc_stream_Duplex | __ntsc_stream_Writable): boolean {
  return stream.writable;
}

const __ntsc_stream = {
  Stream: __ntsc_stream_Stream,
  Readable: __ntsc_stream_Readable,
  Writable: __ntsc_stream_Writable,
  Duplex: __ntsc_stream_Duplex,
  Transform: __ntsc_stream_Transform,
  PassThrough: __ntsc_stream_PassThrough,
  finished: __ntsc_stream_finished,
  pipeline: __ntsc_stream_pipeline,
  duplexPair: __ntsc_stream_duplexPair,
  getDefaultHighWaterMark: __ntsc_stream_getDefaultHighWaterMark,
  setDefaultHighWaterMark: __ntsc_stream_setDefaultHighWaterMark,
};

export {
  __ntsc_stream_Duplex as Duplex,
  __ntsc_stream_PassThrough as PassThrough,
  __ntsc_stream_Readable as Readable,
  __ntsc_stream_Stream as Stream,
  __ntsc_stream_Transform as Transform,
  __ntsc_stream_Writable as Writable,
  __ntsc_stream_duplexPair as duplexPair,
  __ntsc_stream_finished as finished,
  __ntsc_stream_getDefaultHighWaterMark as getDefaultHighWaterMark,
  __ntsc_stream_pipeline as pipeline,
  __ntsc_stream_setDefaultHighWaterMark as setDefaultHighWaterMark,
  // Raw names for the other runtimes (native:net, native:http).
  __ntsc_stream_Duplex,
  __ntsc_stream_Readable,
  __ntsc_stream_Stream,
  __ntsc_stream_Writable,
  __ntsc_stream_destroy,
  __ntsc_stream_finished,
};
export default __ntsc_stream;
