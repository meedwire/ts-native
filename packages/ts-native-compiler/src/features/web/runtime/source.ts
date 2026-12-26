/**
 * The bytes of a body on their way to one reader. A chunk is a byte string (any
 * byte value), which the garbage collector frees by itself; a typed array is
 * only made when the program asks for one.
 */
import { mem } from "native:mem";
import {
  __ntsc_array_push_native, __ntsc_string_byte_length_native, __ntsc_string_data_address_native, __ntsc_string_from_bytes_native,
  __ntsc_string_seal_native,
} from "native:ts";
import "native:string";
import { __ntsc_string_well_formed_utf8 } from "native:string";
import { foreign } from "native:ffi";
import type { ptr, usize } from "native:ffi";
import "./pages.ts";

const __ntsc_web_page_c = foreign.lib("c");
const __ntsc_web_page_new = __ntsc_web_page_c.fn<(bytes: usize) => ptr>("ntsc_web_page_new");
const __ntsc_web_page_free = __ntsc_web_page_c.fn<(address: ptr, bytes: usize) => void>("ntsc_web_page_free");

/** Zeroed memory of the system, or 0. */
export function __ntsc_web_room(bytes: number): number {
  return mem.addr(__ntsc_web_page_new(bytes));
}

export function __ntsc_web_room_free(address: number, bytes: number): void {
  __ntsc_web_page_free(address, bytes);
}

interface __NtscWebMemory {
  __ntsc_address: number;
}

/** Where the bytes of an ArrayBuffer or of a view start. */
export function __ntsc_web_address(view: ArrayBuffer | ArrayBufferView): number {
  return (view as unknown as __NtscWebMemory).__ntsc_address;
}

export function __ntsc_web_view_bytes(view: ArrayBuffer | ArrayBufferView): string {
  return view.byteLength === 0 ? "" : __ntsc_string_from_bytes_native(__ntsc_web_address(view), view.byteLength);
}

export function __ntsc_web_to_view(bytes: string): Uint8Array {
  const length = __ntsc_string_byte_length_native(bytes);
  const view = new Uint8Array(length);
  if (length > 0) mem.copy(__ntsc_web_address(view), __ntsc_string_data_address_native(bytes), length);
  return view;
}

export function __ntsc_web_join(chunks: string[]): string {
  if (chunks.length === 0) return "";
  if (chunks.length === 1) return chunks[0]!;
  let total = 0;
  let index = 0;
  while (index < chunks.length) {
    total += __ntsc_string_byte_length_native(chunks[index]!);
    index += 1;
  }
  if (total === 0) return "";
  const joined = __ntsc_string_from_bytes_native(0, total);
  __ntsc_web_lay(chunks, __ntsc_string_data_address_native(joined));
  return __ntsc_string_seal_native(joined);
}

/** The chunks one after the other at `to`. */
function __ntsc_web_lay(chunks: string[], to: number): void {
  let at = to;
  let index = 0;
  while (index < chunks.length) {
    const length = __ntsc_string_byte_length_native(chunks[index]!);
    if (length > 0) mem.copy(at, __ntsc_string_data_address_native(chunks[index]!), length);
    at += length;
    index += 1;
  }
}

export const __NTSC_WEB_OPEN = 0;
export const __NTSC_WEB_ENDED = 1;
export const __NTSC_WEB_FAILED = 2;

export class __ntsc_web_Source {
  chunks: string[];
  buffered: number;
  state: number;
  error: unknown;
  /** Something read from it (the standard's "disturbed"). */
  taken: boolean;
  /** Read by something other than that stream, which is locked then. */
  claimed: boolean;
  /** The ReadableStream that shows it, once the program asked for one. */
  stream: unknown;
  /** Called once when something comes: a chunk, the end or the error. */
  waiter: (() => void) | null;
  /** Asks for more than what comes by itself. */
  onPull: (() => void) | null;
  onCancel: ((reason: unknown) => void) | null;

  constructor() {
    this.chunks = [];
    this.buffered = 0;
    this.state = __NTSC_WEB_OPEN;
    this.error = undefined;
    this.taken = false;
    this.claimed = false;
    this.stream = null;
    this.waiter = null;
    this.onPull = null;
    this.onCancel = null;
  }

  wake(): void {
    const waiter = this.waiter;
    this.waiter = null;
    if (waiter !== null) waiter();
  }

  push(chunk: string): void {
    if (this.state !== __NTSC_WEB_OPEN) return;
    this.buffered += __ntsc_string_byte_length_native(chunk);
    __ntsc_array_push_native(this.chunks, chunk);
    this.wake();
  }

  end(): void {
    if (this.state !== __NTSC_WEB_OPEN) return;
    this.state = __NTSC_WEB_ENDED;
    this.wake();
  }

  fail(error: unknown): void {
    if (this.state !== __NTSC_WEB_OPEN) return;
    this.state = __NTSC_WEB_FAILED;
    this.error = error;
    this.chunks = [];
    this.buffered = 0;
    this.wake();
  }

  /** Waits for something new; what waits already is the caller's to take first. */
  wait(waiter: () => void): void {
    this.waiter = waiter;
    if (this.onPull !== null) this.onPull();
  }

  /** What arrived, in one byte string. */
  takeArrived(): string {
    const bytes = __ntsc_web_join(this.chunks);
    this.chunks = [];
    this.buffered = 0;
    return bytes;
  }

  /** What arrived, straight into the memory of a typed array. */
  takeView(): Uint8Array {
    const view = new Uint8Array(this.buffered);
    __ntsc_web_lay(this.chunks, __ntsc_web_address(view));
    this.chunks = [];
    this.buffered = 0;
    return view;
  }

  cancel(reason: unknown): void {
    if (this.state !== __NTSC_WEB_OPEN) return;
    this.state = __NTSC_WEB_ENDED;
    this.chunks = [];
    this.buffered = 0;
    if (this.onCancel !== null) this.onCancel(reason);
    this.wake();
  }

  /** When the last byte arrives; takeArrived() or takeView() has them all then. */
  whole(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const look = (): void => {
        if (this.state === __NTSC_WEB_OPEN) this.wait(look);
        else if (this.state === __NTSC_WEB_FAILED) reject(this.error);
        else resolve();
      };
      look();
    });
  }
}

/** A body that is already here. */
export function __ntsc_web_source_of(bytes: string): __ntsc_web_Source {
  const source = new __ntsc_web_Source();
  if (__ntsc_string_byte_length_native(bytes) > 0) source.push(bytes);
  source.end();
  return source;
}

/** Two sources with the bytes of one (Response.clone): the slower reader's half waits in memory, as the standard says. */
export function __ntsc_web_tee(from: __ntsc_web_Source): __ntsc_web_Source[] {
  const left = new __ntsc_web_Source();
  const right = new __ntsc_web_Source();
  let waiting = false;
  let cancelled = 0;
  from.claimed = true;
  const pull = (): void => {
    if (waiting) return;
    if (from.buffered > 0) {
      const bytes = from.takeArrived();
      left.push(bytes);
      right.push(bytes);
      return;
    }
    if (from.state === __NTSC_WEB_ENDED) {
      left.end();
      right.end();
      return;
    }
    if (from.state === __NTSC_WEB_FAILED) {
      left.fail(from.error);
      right.fail(from.error);
      return;
    }
    waiting = true;
    from.wait((): void => {
      waiting = false;
      pull();
    });
  };
  const cancel = (reason: unknown): void => {
    cancelled += 1;
    if (cancelled === 2) from.cancel(reason);
  };
  left.onPull = pull;
  right.onPull = pull;
  left.onCancel = cancel;
  right.onCancel = cancel;
  // What is here already needs no turn of the network.
  if (from.buffered > 0) pull();
  if (from.state !== __NTSC_WEB_OPEN) pull();
  return [left, right];
}

/** A body as the program gave it. */
export interface __NtscWebExtracted {
  source: __ntsc_web_Source;
  /** The content type it implies, or "". */
  type: string;
}

/** UTF-8 decode of the standard: without the byte order mark, a bad sequence as U+FFFD. */
export function __ntsc_web_decode(bytes: string): string {
  if (__ntsc_string_byte_length_native(bytes) >= 3) {
    const start = __ntsc_string_data_address_native(bytes);
    if (mem.readU8(start, 0) === 0xef && mem.readU8(start, 1) === 0xbb && mem.readU8(start, 2) === 0xbf) return __ntsc_string_well_formed_utf8(bytes.byteSlice(3));
  }
  return __ntsc_string_well_formed_utf8(bytes);
}
