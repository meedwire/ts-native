/**
 * IncomingMessage (Node's _http_incoming): a Readable the parser pushes the
 * body into, with the request/response line, headers (duplicates joined as
 * Node does), trailers, `complete`, `aborted` and the socket's timeout.
 */
import { __ntsc_array_push_native } from "native:ts";
import { __ntsc_stream_Readable, __ntsc_stream_finished, __ntsc_stream_is_readable } from "native:stream";
import { __ntsc_net_Socket } from "native:net";
import { __ntsc_http_conn_reset, __ntsc_http_get, __ntsc_http_latin1_decode, __ntsc_http_later, __ntsc_http_lower } from "./common.ts";

// Sockets are only reached through `__ntsc_net_Socket` (untyped here, so every
// field is read by name): a structural type would be read at its own fixed
// slots, not the socket's.

/** How a duplicate header joins (Node's matchKnownFields): 0 ", " list, 1 drop, 2 "; " list, 3 array. */
function __ntsc_http_header_join(lower: string): number {
  if (lower === "set-cookie") return 3;
  if (lower === "cookie") return 2;
  if (
    lower === "age" || lower === "host" || lower === "from" || lower === "etag" || lower === "server" ||
    lower === "referer" || lower === "expires" || lower === "location" || lower === "user-agent" ||
    lower === "retry-after" || lower === "content-type" || lower === "max-forwards" || lower === "authorization" ||
    lower === "last-modified" || lower === "content-length" || lower === "if-modified-since" ||
    lower === "proxy-authorization" || lower === "if-unmodified-since"
  ) {
    return 1;
  }
  return 0;
}

/** Node's readStart: let the socket flow again (unless the server paused it for pipelining). */
export function __ntsc_http_read_start(socket: __ntsc_net_Socket | null | undefined): void {
  if (socket !== null && socket !== undefined && !socket._paused && __ntsc_stream_is_readable(socket)) socket.resume();
}

/** Node's readStop. */
export function __ntsc_http_read_stop(socket: __ntsc_net_Socket | null | undefined): void {
  if (socket !== null && socket !== undefined) socket.pause();
}

export class __ntsc_http_IncomingMessage extends __ntsc_stream_Readable {
  /** As given to the constructor (undefined without one), as in Node. */
  socket: __ntsc_net_Socket | null | undefined;
  client: __ntsc_net_Socket | null | undefined;
  httpVersionMajor: number | null;
  httpVersionMinor: number | null;
  httpVersion: string | null;
  complete: boolean;
  headers: Record<string, string | string[]>;
  rawHeaders: string[];
  trailers: Record<string, string | string[]>;
  rawTrailers: string[];
  joinDuplicateHeaders: boolean;
  aborted: boolean;
  upgrade: boolean | null;
  url: string;
  method: string | null;
  statusCode: number | null;
  statusMessage: string | null;
  /** The request of a client response (Node's res.req). */
  req: unknown;
  _consuming: boolean;
  _dumped: boolean;

  constructor(socket?: __ntsc_net_Socket | null) {
    super(socket !== undefined && socket !== null ? { highWaterMark: socket._readableState.highWaterMark } : undefined);
    this._readableState.readingMore = true;
    this.socket = socket;
    this.client = socket;
    this.httpVersionMajor = null;
    this.httpVersionMinor = null;
    this.httpVersion = null;
    this.complete = false;
    this.headers = {};
    this.rawHeaders = [];
    this.trailers = {};
    this.rawTrailers = [];
    this.joinDuplicateHeaders = false;
    this.aborted = false;
    this.upgrade = null;
    this.url = "";
    this.method = null;
    this.statusCode = null;
    this.statusMessage = null;
    this.req = null;
    this._consuming = false;
    this._dumped = false;
  }

  get headersDistinct(): Record<string, string[]> {
    return __ntsc_http_distinct(this.rawHeaders);
  }

  get trailersDistinct(): Record<string, string[]> {
    return __ntsc_http_distinct(this.rawTrailers);
  }

  setTimeout(msecs: number, callback?: () => void): this {
    if (callback !== undefined) this.on("timeout", callback);
    if (this.socket !== null && this.socket !== undefined) this.socket.setTimeout(msecs);
    return this;
  }

  /** Node's `connection`: the socket, through an accessor (setting it sets `socket`). */
  get connection(): __ntsc_net_Socket | null | undefined {
    return this.socket;
  }

  set connection(value: __ntsc_net_Socket | null | undefined) {
    this.socket = value;
  }

  /**
   * A read (resume, the flow, `read()`) means the user consumes the body. Node
   * marks it in `_read`, which the first read reaches as long as the body is
   * still arriving; when head, body and end come in one socket read, `_read`
   * never runs (the stream has ended), and the response's finish would dump a
   * body the user did read.
   */
  read(size?: number): unknown {
    if (!this._consuming) {
      this._readableState.readingMore = false;
      this._consuming = true;
    }
    return super.read(size);
  }

  _read(_size: number): void {
    if (!this._consuming) {
      this._readableState.readingMore = false;
      this._consuming = true;
    }
    // The parser fills the buffer; the socket only has to flow.
    __ntsc_http_read_start(this.socket);
  }

  _destroy(error: unknown, callback: (error?: unknown) => void): void {
    if (!this._readableState.endEmitted || !this.complete) {
      this.aborted = true;
      this.emit("aborted");
    }
    const socket = this.socket;
    if (socket !== null && !socket.destroyed && this.aborted) {
      socket.destroy(error);
      const cleanup = __ntsc_stream_finished(socket, (failure?: unknown): void => {
        let reported = failure;
        if (reported !== undefined && reported !== null && __ntsc_http_get(reported, "code") === "ERR_STREAM_PREMATURE_CLOSE") reported = null;
        cleanup();
        const final = reported !== undefined && reported !== null ? reported : error;
        __ntsc_http_later((): void => {
          __ntsc_http_destroy_done(this, final, callback);
        }, []);
      });
    } else {
      __ntsc_http_later((): void => {
        __ntsc_http_destroy_done(this, error, callback);
      }, []);
    }
  }

  /** Node's _addHeaderLines: into `headers`, or `trailers` once the message is complete. */
  _addHeaderLines(lines: string[], count: number): void {
    if (lines.length === 0) return;
    const complete = this.complete;
    const raw = complete ? this.rawTrailers : this.rawHeaders;
    const dest = complete ? this.trailers : this.headers;
    let index = 0;
    while (index < count) {
      // Node reads header bytes as latin1.
      const field = __ntsc_http_latin1_decode(lines[index]!);
      const value = __ntsc_http_latin1_decode(lines[index + 1]!);
      __ntsc_array_push_native(raw, field);
      __ntsc_array_push_native(raw, value);
      this._addHeaderLine(field, value, dest);
      index += 2;
    }
  }

  _addHeaderLine(field: string, value: string, dest: Record<string, string | string[]>): void {
    const lower = __ntsc_http_lower(field);
    const join = __ntsc_http_header_join(lower);
    const previous = dest[lower];
    if (join === 3) {
      if (previous !== undefined && typeof previous !== "string") __ntsc_array_push_native(previous, value);
      else dest[lower] = [value];
    } else if (join === 1 && !this.joinDuplicateHeaders) {
      if (previous === undefined) dest[lower] = value;
    } else if (typeof previous === "string") {
      dest[lower] = previous + (join === 2 ? "; " : ", ") + value;
    } else {
      dest[lower] = value;
    }
  }

  /** Node's _dump: discard the body so the connection can go on. */
  _dump(): void {
    if (!this._dumped) {
      this._dumped = true;
      // Unpipe and drop the 'data' listeners.
      this.removeAllListeners("data");
      this.resume();
    }
  }
}

function __ntsc_http_destroy_done(message: __ntsc_http_IncomingMessage, error: unknown, callback: (error?: unknown) => void): void {
  // Node's onError: an aborted request without listeners is not an error.
  if (message.listenerCount("error") === 0) callback();
  else callback(error);
}

function __ntsc_http_distinct(raw: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let index = 0;
  while (index < raw.length) {
    const key = __ntsc_http_lower(raw[index]!);
    const previous = out[key];
    if (previous !== undefined) __ntsc_array_push_native(previous, raw[index + 1]!);
    else out[key] = [raw[index + 1]!];
    index += 2;
  }
  return out;
}

/** Node's connResetException('aborted') for requests cut by the socket closing. */
export function __ntsc_http_aborted_error(): Error {
  return __ntsc_http_conn_reset("aborted");
}
