/**
 * ReadableStream of the Streams standard with its default reader and
 * controller, the body of a Request, a Response and a Blob as one, and one as
 * the body of a Request or a Response.
 *
 * Byte streams with a reader's own buffer (BYOB), WritableStream,
 * TransformStream and pipes are not here.
 */
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api } from "native:ts";
import { __NTSC_WEB_ENDED, __NTSC_WEB_FAILED, __ntsc_web_Source, __ntsc_web_to_view, __ntsc_web_view_bytes } from "./source.ts";
import type { __NtscWebExtracted } from "./source.ts";

const __NTSC_WEB_READABLE = 0;
const __NTSC_WEB_CLOSED = 1;
const __NTSC_WEB_ERRORED = 2;

export interface __NtscWebReadResult {
  value: unknown;
  done: boolean;
}

/** A read() that waits for a chunk. */
class __NtscWebPendingRead {
  resolve: (result: __NtscWebReadResult) => void;
  reject: (reason: unknown) => void;

  constructor(resolve: (result: __NtscWebReadResult) => void, reject: (reason: unknown) => void) {
    this.resolve = resolve;
    this.reject = reject;
  }
}

function __ntsc_web_stream_state(message: string): TypeError {
  return new TypeError("Invalid state: " + message);
}

export class __ntsc_web_ReadableStreamDefaultController {
  __ntsc_stream: __ntsc_web_ReadableStream;
  /** The program's source object, `this` of its functions. */
  __ntsc_source: unknown;
  __ntsc_on_pull: ((controller: __ntsc_web_ReadableStreamDefaultController) => unknown) | undefined;
  __ntsc_on_cancel: ((reason: unknown) => unknown) | undefined;
  __ntsc_size: ((chunk: unknown) => number) | undefined;
  __ntsc_limit: number;
  __ntsc_queue: unknown[];
  __ntsc_sizes: number[];
  __ntsc_total: number;
  __ntsc_started: boolean;
  __ntsc_closing: boolean;
  __ntsc_pulling: boolean;
  __ntsc_again: boolean;

  constructor(stream: __ntsc_web_ReadableStream, source: unknown, limit: number, size: ((chunk: unknown) => number) | undefined) {
    this.__ntsc_stream = stream;
    this.__ntsc_source = source;
    this.__ntsc_on_pull = undefined;
    this.__ntsc_on_cancel = undefined;
    this.__ntsc_size = size;
    this.__ntsc_limit = limit;
    this.__ntsc_queue = [];
    this.__ntsc_sizes = [];
    this.__ntsc_total = 0;
    this.__ntsc_started = false;
    this.__ntsc_closing = false;
    this.__ntsc_pulling = false;
    this.__ntsc_again = false;
  }

  get desiredSize(): number | null {
    const state = this.__ntsc_stream.__ntsc_state;
    if (state === __NTSC_WEB_ERRORED) return null;
    return state === __NTSC_WEB_CLOSED ? 0 : this.__ntsc_limit - this.__ntsc_total;
  }

  enqueue(chunk?: unknown): void {
    const stream = this.__ntsc_stream;
    if (this.__ntsc_closing || stream.__ntsc_state !== __NTSC_WEB_READABLE) throw __ntsc_web_stream_state("Controller is already closed");
    const waiting = stream.__ntsc_reads;
    if (waiting.length > 0) {
      stream.__ntsc_reads = waiting.slice(1);
      waiting[0]!.resolve({ value: chunk, done: false });
    } else {
      let size = 1;
      if (this.__ntsc_size !== undefined) {
        try {
          size = this.__ntsc_size(chunk);
          if (!(size >= 0) || size === Infinity) throw new RangeError("The argument 'size' is invalid. Received " + size);
        } catch (error) {
          this.error(error);
          throw error;
        }
      }
      __ntsc_array_push_native(this.__ntsc_queue, chunk);
      __ntsc_array_push_native(this.__ntsc_sizes, size);
      this.__ntsc_total += size;
    }
    this.__ntsc_pull();
  }

  close(): void {
    const stream = this.__ntsc_stream;
    if (this.__ntsc_closing || stream.__ntsc_state !== __NTSC_WEB_READABLE) throw __ntsc_web_stream_state("Controller is already closed");
    this.__ntsc_closing = true;
    if (this.__ntsc_queue.length === 0) stream.__ntsc_close();
  }

  error(reason?: unknown): void {
    if (this.__ntsc_stream.__ntsc_state !== __NTSC_WEB_READABLE) return;
    this.__ntsc_clear();
    this.__ntsc_stream.__ntsc_fail(reason);
  }

  __ntsc_clear(): void {
    this.__ntsc_queue = [];
    this.__ntsc_sizes = [];
    this.__ntsc_total = 0;
  }

  /** Runs the source's start; the first pull waits for it. */
  __ntsc_start(start: ((controller: __ntsc_web_ReadableStreamDefaultController) => unknown) | undefined): void {
    const result = start === undefined ? undefined : start.call(this.__ntsc_source, this);
    Promise.resolve(result).then((): void => {
      this.__ntsc_started = true;
      this.__ntsc_pull();
    }, (error): void => { this.error(error); });
  }

  /** Asks the source for more when a read waits or the queue has room. */
  __ntsc_pull(): void {
    const stream = this.__ntsc_stream;
    const on = this.__ntsc_on_pull;
    if (on === undefined || !this.__ntsc_started || this.__ntsc_closing || stream.__ntsc_state !== __NTSC_WEB_READABLE) return;
    if (stream.__ntsc_reads.length === 0 && this.__ntsc_limit - this.__ntsc_total <= 0) return;
    if (this.__ntsc_pulling) {
      this.__ntsc_again = true;
      return;
    }
    this.__ntsc_pulling = true;
    let result: unknown = undefined;
    try {
      result = on.call(this.__ntsc_source, this);
    } catch (error) {
      this.error(error);
      return;
    }
    Promise.resolve(result).then((): void => {
      this.__ntsc_pulling = false;
      if (!this.__ntsc_again) return;
      this.__ntsc_again = false;
      this.__ntsc_pull();
    }, (error): void => { this.error(error); });
  }

  /** The next chunk for a reader. */
  __ntsc_read(): Promise<__NtscWebReadResult> {
    const stream = this.__ntsc_stream;
    if (this.__ntsc_queue.length > 0) {
      const value = this.__ntsc_queue[0];
      this.__ntsc_total -= this.__ntsc_sizes[0]!;
      this.__ntsc_queue = this.__ntsc_queue.slice(1);
      this.__ntsc_sizes = this.__ntsc_sizes.slice(1);
      if (this.__ntsc_closing && this.__ntsc_queue.length === 0) stream.__ntsc_close();
      else this.__ntsc_pull();
      return Promise.resolve({ value, done: false });
    }
    return new Promise<__NtscWebReadResult>((resolve, reject) => {
      __ntsc_array_push_native(stream.__ntsc_reads, new __NtscWebPendingRead(resolve, reject));
      this.__ntsc_pull();
    });
  }
}

export class __ntsc_web_ReadableStream {
  __ntsc_state: number;
  __ntsc_error: unknown;
  __ntsc_reader: __ntsc_web_ReadableStreamDefaultReader | null;
  __ntsc_reads: __NtscWebPendingRead[];
  __ntsc_controller: __ntsc_web_ReadableStreamDefaultController;
  /** Somebody read or cancelled it. */
  __ntsc_disturbed: boolean;
  /** The body it shows; null for a stream of the program. */
  __ntsc_body: __ntsc_web_Source | null;

  constructor(source?: unknown, strategy?: unknown) {
    this.__ntsc_state = __NTSC_WEB_READABLE;
    this.__ntsc_error = undefined;
    this.__ntsc_reader = null;
    this.__ntsc_reads = [];
    this.__ntsc_disturbed = false;
    this.__ntsc_body = null;
    let limit = 1;
    let size: ((chunk: unknown) => number) | undefined = undefined;
    if (strategy !== undefined && strategy !== null) {
      const mark = __ntsc_json_plain_get_property_api<number | undefined>(strategy, "highWaterMark");
      if (mark !== undefined) limit = Number(mark);
      if (!(limit >= 0)) throw new RangeError("The property 'strategy.highWaterMark' is invalid. Received " + mark);
      size = __ntsc_json_plain_get_property_api<((chunk: unknown) => number) | undefined>(strategy, "size");
    }
    const controller = new __ntsc_web_ReadableStreamDefaultController(this, source, limit, size);
    this.__ntsc_controller = controller;
    if (source === undefined || source === null) {
      controller.__ntsc_start(undefined);
      return;
    }
    if (__ntsc_json_plain_get_property_api<unknown>(source, "type") !== undefined) throw new TypeError("ReadableStream: byte streams are not supported");
    controller.__ntsc_on_pull = __ntsc_json_plain_get_property_api<((controller: __ntsc_web_ReadableStreamDefaultController) => unknown) | undefined>(source, "pull");
    controller.__ntsc_on_cancel = __ntsc_json_plain_get_property_api<((reason: unknown) => unknown) | undefined>(source, "cancel");
    controller.__ntsc_start(__ntsc_json_plain_get_property_api<((controller: __ntsc_web_ReadableStreamDefaultController) => unknown) | undefined>(source, "start"));
  }

  get locked(): boolean { return this.__ntsc_reader !== null || (this.__ntsc_body !== null && this.__ntsc_body.claimed); }

  getReader(): __ntsc_web_ReadableStreamDefaultReader { return new __ntsc_web_ReadableStreamDefaultReader(this); }

  cancel(reason?: unknown): Promise<void> {
    if (this.locked) return Promise.reject(__ntsc_web_stream_state("ReadableStream is locked"));
    return this.__ntsc_cancel(reason);
  }

  /** The chunks as an async iterator; leaving the loop cancels the stream, unless `preventCancel`. */
  values(options?: unknown): __ntsc_web_StreamIterator {
    const keep = options === undefined || options === null ? false : __ntsc_json_plain_get_property_api<unknown>(options, "preventCancel") === true;
    return new __ntsc_web_StreamIterator(this.getReader(), keep);
  }

  /** Two streams with the chunks of this one; the slower one's wait in memory. */
  tee(): __ntsc_web_ReadableStream[] {
    const reader = this.getReader();
    const branches: __ntsc_web_ReadableStream[] = [];
    let reading = false;
    let cancelled = 0;
    let settle: (value: undefined) => void = (): void => {};
    const left = new Promise<undefined>((resolve) => { settle = resolve; });
    const open = (index: number): boolean => branches[index]!.__ntsc_state === __NTSC_WEB_READABLE && !branches[index]!.__ntsc_controller.__ntsc_closing;
    const pull = (): void => {
      if (reading) return;
      reading = true;
      reader.read().then((result): void => {
        reading = false;
        let index = 0;
        while (index < 2) {
          if (open(index)) {
            if (result.done) branches[index]!.__ntsc_controller.close();
            else branches[index]!.__ntsc_controller.enqueue(result.value);
          }
          index += 1;
        }
        if (result.done) settle(undefined);
      }, (error): void => {
        branches[0]!.__ntsc_controller.error(error);
        branches[1]!.__ntsc_controller.error(error);
        settle(undefined);
      });
    };
    const cancel = (reason: unknown): Promise<undefined> => {
      cancelled += 1;
      if (cancelled === 2) reader.cancel(reason).then((): void => { settle(undefined); }, (): void => { settle(undefined); });
      return left;
    };
    __ntsc_array_push_native(branches, new __ntsc_web_ReadableStream({ pull, cancel }));
    __ntsc_array_push_native(branches, new __ntsc_web_ReadableStream({ pull, cancel }));
    return branches;
  }

  __ntsc_cancel(reason: unknown): Promise<void> {
    this.__ntsc_disturbed = true;
    if (this.__ntsc_state === __NTSC_WEB_CLOSED) return Promise.resolve();
    if (this.__ntsc_state === __NTSC_WEB_ERRORED) return Promise.reject(this.__ntsc_error);
    const controller = this.__ntsc_controller;
    this.__ntsc_close();
    controller.__ntsc_clear();
    const on = controller.__ntsc_on_cancel;
    if (on === undefined) return Promise.resolve();
    try {
      return Promise.resolve(on.call(controller.__ntsc_source, reason)).then((): void => {});
    } catch (error) {
      return Promise.reject(error);
    }
  }

  __ntsc_close(): void {
    this.__ntsc_state = __NTSC_WEB_CLOSED;
    const reads = this.__ntsc_reads;
    this.__ntsc_reads = [];
    let index = 0;
    while (index < reads.length) {
      reads[index]!.resolve({ value: undefined, done: true });
      index += 1;
    }
    if (this.__ntsc_reader !== null) this.__ntsc_reader.__ntsc_settle();
  }

  __ntsc_fail(reason: unknown): void {
    this.__ntsc_state = __NTSC_WEB_ERRORED;
    this.__ntsc_error = reason;
    this.__ntsc_drop_reads(reason);
    if (this.__ntsc_reader !== null) this.__ntsc_reader.__ntsc_settle();
  }

  __ntsc_drop_reads(reason: unknown): void {
    const reads = this.__ntsc_reads;
    this.__ntsc_reads = [];
    let index = 0;
    while (index < reads.length) {
      reads[index]!.reject(reason);
      index += 1;
    }
  }
}

export class __ntsc_web_ReadableStreamDefaultReader {
  __ntsc_stream: __ntsc_web_ReadableStream | null;
  __ntsc_closed: Promise<undefined> | null;
  __ntsc_resolve: ((value: undefined) => void) | null;
  __ntsc_reject: ((reason: unknown) => void) | null;

  constructor(stream: __ntsc_web_ReadableStream) {
    if (stream.locked) throw __ntsc_web_stream_state("ReadableStream is locked");
    this.__ntsc_stream = stream;
    this.__ntsc_closed = null;
    this.__ntsc_resolve = null;
    this.__ntsc_reject = null;
    stream.__ntsc_reader = this;
  }

  get closed(): Promise<undefined> {
    if (this.__ntsc_closed === null) {
      const closed = new Promise<undefined>((resolve, reject) => {
        this.__ntsc_resolve = resolve;
        this.__ntsc_reject = reject;
      });
      // Nobody has to look at it.
      closed.then(undefined, (): void => {});
      this.__ntsc_closed = closed;
      this.__ntsc_settle();
    }
    return this.__ntsc_closed!;
  }

  /** Tells `closed` what became of the stream. */
  __ntsc_settle(): void {
    if (this.__ntsc_resolve === null || this.__ntsc_reject === null) return;
    const stream = this.__ntsc_stream;
    if (stream === null) this.__ntsc_reject(__ntsc_web_stream_state("Reader released"));
    else if (stream.__ntsc_state === __NTSC_WEB_CLOSED) this.__ntsc_resolve(undefined);
    else if (stream.__ntsc_state === __NTSC_WEB_ERRORED) this.__ntsc_reject(stream.__ntsc_error);
  }

  read(): Promise<__NtscWebReadResult> {
    const stream = this.__ntsc_stream;
    if (stream === null) return Promise.reject(__ntsc_web_stream_state("The reader is not attached to a stream"));
    stream.__ntsc_disturbed = true;
    if (stream.__ntsc_state === __NTSC_WEB_CLOSED) return Promise.resolve({ value: undefined, done: true });
    if (stream.__ntsc_state === __NTSC_WEB_ERRORED) return Promise.reject(stream.__ntsc_error);
    return stream.__ntsc_controller.__ntsc_read();
  }

  cancel(reason?: unknown): Promise<void> {
    if (this.__ntsc_stream === null) return Promise.reject(__ntsc_web_stream_state("The reader is not attached to a stream"));
    return this.__ntsc_stream.__ntsc_cancel(reason);
  }

  releaseLock(): void {
    const stream = this.__ntsc_stream;
    if (stream === null) return;
    stream.__ntsc_reader = null;
    this.__ntsc_stream = null;
    if (stream.__ntsc_state === __NTSC_WEB_READABLE) this.__ntsc_settle();
    stream.__ntsc_drop_reads(__ntsc_web_stream_state("Reader released"));
  }
}

/** What `for await (const chunk of stream)` walks (parser/lower.ts). */
export class __ntsc_web_StreamIterator {
  __ntsc_reader: __ntsc_web_ReadableStreamDefaultReader;
  __ntsc_keep: boolean;
  __ntsc_over: boolean;

  constructor(reader: __ntsc_web_ReadableStreamDefaultReader, keep: boolean) {
    this.__ntsc_reader = reader;
    this.__ntsc_keep = keep;
    this.__ntsc_over = false;
  }

  next(): Promise<__NtscWebReadResult> {
    if (this.__ntsc_over) return Promise.resolve({ value: undefined, done: true });
    return this.__ntsc_reader.read().then((result): __NtscWebReadResult => {
      if (result.done) this.__ntsc_leave();
      return result;
    }, (error): __NtscWebReadResult => {
      this.__ntsc_leave();
      throw error;
    });
  }

  return(value?: unknown): Promise<__NtscWebReadResult> {
    if (this.__ntsc_over) return Promise.resolve({ value, done: true });
    const cancelled = this.__ntsc_keep ? Promise.resolve() : this.__ntsc_reader.cancel(value);
    this.__ntsc_leave();
    return cancelled.then((): __NtscWebReadResult => ({ value, done: true }));
  }

  __ntsc_leave(): void {
    if (this.__ntsc_over) return;
    this.__ntsc_over = true;
    this.__ntsc_reader.releaseLock();
  }
}

/** The stream that shows a body; reading it reads the body. */
export function __ntsc_web_stream_show(source: __ntsc_web_Source): unknown {
  const give = (controller: __ntsc_web_ReadableStreamDefaultController): Promise<undefined> => new Promise<undefined>((resolve) => {
    const look = (): void => {
      if (source.buffered > 0) controller.enqueue(source.takeView());
      else if (source.state === __NTSC_WEB_ENDED) {
        if (controller.__ntsc_stream.__ntsc_state === __NTSC_WEB_READABLE) controller.close();
      } else if (source.state === __NTSC_WEB_FAILED) controller.error(source.error);
      else {
        source.wait(look);
        return;
      }
      resolve(undefined);
    };
    look();
  });
  const stream = new __ntsc_web_ReadableStream({ pull: give, cancel: (reason: unknown): void => { source.cancel(reason); } }, { highWaterMark: 0 });
  stream.__ntsc_body = source;
  return stream;
}

export function __ntsc_web_stream_locked(stream: unknown): boolean {
  return stream instanceof __ntsc_web_ReadableStream && stream.locked;
}

export function __ntsc_web_stream_used(stream: unknown): boolean {
  return stream instanceof __ntsc_web_ReadableStream && stream.__ntsc_disturbed;
}

/** A stream of the program as a body: its chunks are Uint8Array. */
export function __ntsc_web_stream_extract(value: unknown): __NtscWebExtracted | null {
  if (!(value instanceof __ntsc_web_ReadableStream)) return null;
  if (value.locked || value.__ntsc_disturbed) throw new TypeError("Response body object should not be disturbed or locked");
  const source = new __ntsc_web_Source();
  source.stream = value;
  let reader: __ntsc_web_ReadableStreamDefaultReader | null = null;
  let reading = false;
  source.onPull = (): void => {
    if (reading) return;
    if (reader === null) reader = value.getReader();
    reading = true;
    reader.read().then((result): void => {
      reading = false;
      if (result.done) source.end();
      else if (result.value instanceof Uint8Array) {
        const bytes = __ntsc_web_view_bytes(result.value);
        if (bytes.byteLength > 0) source.push(bytes);
        else if (source.onPull !== null) source.onPull();
      } else source.fail(new TypeError("Received non-Uint8Array chunk"));
    }, (error): void => {
      reading = false;
      source.fail(error);
    });
  };
  source.onCancel = (reason: unknown): void => {
    if (reader === null) reader = value.getReader();
    reader.cancel(reason).then(undefined, (): void => {});
  };
  return { source, type: "" };
}
