/**
 * The server side of native:http (Node's _http_server): Server on top of
 * net.Server, the per-connection parser and pipelining queues, ServerResponse,
 * clientError with Node's automatic 400/431/408 replies, upgrade and CONNECT,
 * Expect: 100-continue, maxRequestsPerSocket and the header/request/keep-alive
 * timeouts (checked on an interval, as Node's connections list).
 */
import { __ntsc_array_push_native, __ntsc_time_now_native } from "native:ts";
import { __ntsc_net_Server, __ntsc_net_Socket } from "native:net";
import { __ntsc_stream_is_writable } from "native:stream";
import { clearInterval as __ntsc_http_clear_interval, setInterval as __ntsc_http_set_interval } from "native:timers";
import type { NativeTimeout } from "native:timers";
import { __ntsc_buffer_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import {
  __ntsc_http_unique_headers,
  __ntsc_http_default_insecure_parser,
  __ntsc_http_default_max_header_size,
  __ntsc_http_error,
  __ntsc_http_format_s,
  __ntsc_http_get,
  __ntsc_http_has_invalid_header_char,
  __ntsc_http_keys,
  __ntsc_http_later,
  __ntsc_http_parse_error,
  __ntsc_http_range_error,
  __ntsc_http_remove_item,
  __ntsc_http_status_text,
  __ntsc_http_to_int32,
  __ntsc_http_type_error,
} from "./common.ts";
import type { __NtscHttpCallback, __NtscHttpHeaderValue, __NtscHttpListener } from "./common.ts";
import { __ntsc_http_Parser, __NTSC_HTTP_PARSER_REQUEST, __ntsc_http_alloc_parser, __ntsc_http_release_parser } from "./parser.ts";
import { __ntsc_http_IncomingMessage, __ntsc_http_aborted_error, __ntsc_http_read_start, __ntsc_http_read_stop } from "./incoming.ts";
import { __ntsc_http_OutgoingMessage } from "./outgoing.ts";
import { __ntsc_errors_received } from "native:errors";

const __NTSC_HTTP_BAD_REQUEST = "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n";
const __NTSC_HTTP_HEADER_FIELDS_TOO_LARGE = "HTTP/1.1 431 Request Header Fields Too Large\r\nConnection: close\r\n\r\n";
/** Node's requestChunkExtensionsTooLargeResponse. */
const __NTSC_HTTP_CHUNK_EXTENSIONS_TOO_LARGE = "HTTP/1.1 413 Payload Too Large\r\nConnection: close\r\n\r\n";
const __NTSC_HTTP_REQUEST_TIMEOUT = "HTTP/1.1 408 Request Timeout\r\nConnection: close\r\n\r\n";

/**
 * An option of a user object, read by name: the object has the caller's
 * layout, and a read through a structural type here would use that type's
 * slots (KNOWN_ISSUES §61).
 */
export function __ntsc_http_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_http_get(options, key);
}

function __ntsc_http_number_option(options: unknown, key: string): number | undefined {
  const value = __ntsc_http_option(options, key);
  if (value === undefined) return undefined;
  return value as number;
}

function __ntsc_http_boolean_option(options: unknown, key: string): boolean | undefined {
  const value = __ntsc_http_option(options, key);
  if (value === undefined) return undefined;
  return value as boolean;
}

// --- ServerResponse ------------------------------------------------------------------

/** Node's linkValueRegExp: `<uri>` then `; name[=value]` parameters (value optionally quoted). */
function __ntsc_http_link_format_ok(value: string): boolean {
  if (value.byteLength === 0 || value.byteAt(0) !== 60) return false;
  const close = value.byteIndexOf(">");
  if (close < 0) return false;
  const isSpace = (code: number): boolean => code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
  const isToken = (code: number): boolean => code !== 59 && code !== 34 && !isSpace(code);
  let at = close + 1;
  while (at < value.byteLength) {
    while (at < value.byteLength && isSpace(value.byteAt(at))) at += 1;
    if (at >= value.byteLength || value.byteAt(at) !== 59) return false;
    at += 1;
    while (at < value.byteLength && isSpace(value.byteAt(at))) at += 1;
    const nameStart = at;
    while (at < value.byteLength && isToken(value.byteAt(at)) && value.byteAt(at) !== 61) at += 1;
    if (at === nameStart) return false;
    if (at < value.byteLength && value.byteAt(at) === 61) {
      at += 1;
      const quoted = at < value.byteLength && value.byteAt(at) === 34;
      if (quoted) at += 1;
      while (at < value.byteLength && isToken(value.byteAt(at))) at += 1;
      if (quoted) {
        if (at >= value.byteLength || value.byteAt(at) !== 34) return false;
        at += 1;
      }
    }
  }
  return true;
}

function __ntsc_http_link_invalid(value: unknown): Error {
  const shown = typeof value === "string" ? "'" + value + "'" : __ntsc_http_format_s(value);
  return __ntsc_http_type_error("ERR_INVALID_ARG_VALUE", "The argument 'hints' must be an array or string of format \"</styles.css>; rel=preload; as=style\". Received " + shown);
}

/** Node's validateLinkHeaderValue. */
function __ntsc_http_link_header_value(hints: unknown): string {
  if (typeof hints === "string") {
    if (!__ntsc_http_link_format_ok(hints)) throw __ntsc_http_link_invalid(hints);
    return hints;
  }
  if (Array.isArray(hints)) {
    const list = hints as unknown[];
    let result = "";
    let index = 0;
    while (index < list.length) {
      const link = list[index];
      if (typeof link !== "string" || !__ntsc_http_link_format_ok(link)) throw __ntsc_http_link_invalid(link);
      result += link;
      if (index !== list.length - 1) result += ", ";
      index += 1;
    }
    return result;
  }
  throw __ntsc_http_link_invalid(hints);
}

export class __ntsc_http_ServerResponse extends __ntsc_http_OutgoingMessage {
  req: __ntsc_http_IncomingMessage;
  statusCode: number;
  statusMessage: string | undefined;
  _sent100: boolean;
  _expect_continue: boolean;

  constructor(req: __ntsc_http_IncomingMessage, options?: { highWaterMark?: number; rejectNonStandardBodyWrites?: boolean }) {
    super(options);
    if (req.method === "HEAD") this._hasBody = false;
    this.req = req;
    this.sendDate = true;
    this._sent100 = false;
    this._expect_continue = false;
    this.statusCode = 200;
    this.statusMessage = undefined;
    const major = req.httpVersionMajor ?? 1;
    const minor = req.httpVersionMinor ?? 1;
    if (major < 1 || minor < 1) {
      const te = req.headers["te"];
      this.useChunkedEncodingByDefault = typeof te === "string" && __ntsc_http_has_chunked(te);
      this.shouldKeepAlive = false;
    }
  }

  assignSocket(socket: __ntsc_net_Socket): void {
    if (socket._httpMessage !== null) throw __ntsc_http_error("ERR_HTTP_SOCKET_ASSIGNED", "ServerResponse has an already assigned socket");
    socket._httpMessage = this;
    socket.on("close", __ntsc_http_on_server_response_close);
    this.socket = socket;
    this.emit("socket", socket);
    this._flush();
  }

  detachSocket(socket: __ntsc_net_Socket): void {
    socket.removeListener("close", __ntsc_http_on_server_response_close);
    socket._httpMessage = null;
    this.socket = null;
  }

  writeContinue(callback?: __NtscHttpCallback): void {
    this._writeRaw("HTTP/1.1 100 Continue\r\n\r\n", "ascii", callback ?? null);
    this._sent100 = true;
  }

  writeProcessing(callback?: __NtscHttpCallback): void {
    this._writeRaw("HTTP/1.1 102 Processing\r\n\r\n", "ascii", callback ?? null);
  }

  /**
   * Node 22: `hints.link` (a string, or an array joined with ", ") is validated
   * and sent as one Link line; the other hints follow. No link, or an empty
   * array, sends nothing (KNOWN_ISSUES §123).
   */
  writeEarlyHints(hints: unknown, callback?: __NtscHttpCallback): void {
    if (typeof hints !== "object" || hints === null || Array.isArray(hints)) {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"hints\" argument must be of type object. Received " + __ntsc_errors_received(hints));
    }
    const record = hints as Record<string, unknown>;
    const linkValue = __ntsc_http_get(record, "link");
    if (linkValue === null || linkValue === undefined) return;
    const link = __ntsc_http_link_header_value(linkValue);
    if (link.byteLength === 0) return;
    let head = "HTTP/1.1 103 Early Hints\r\nLink: " + link + "\r\n";
    const keys = __ntsc_http_keys(record);
    let index = 0;
    while (index < keys.length) {
      if (keys[index] !== "link") head += keys[index]! + ": " + __ntsc_http_get(record, keys[index]!) + "\r\n";
      index += 1;
    }
    this._writeRaw(head + "\r\n", "ascii", callback ?? null);
  }

  _implicitHeader(): void {
    this.writeHead(this.statusCode);
  }

  __ntsc_status_code(): number {
    return this.statusCode;
  }

  writeHead(statusCodeArg: unknown, reasonOrHeaders?: unknown, headersArg?: unknown): this {
    if (this._header !== null) throw __ntsc_http_error("ERR_HTTP_HEADERS_SENT", "Cannot write headers after they are sent to the client");
    // Node takes any value here (`statusCode |= 0`) and reports the original.
    const statusCode = __ntsc_http_to_int32(statusCodeArg);
    if (statusCode < 100 || statusCode > 999) {
      throw __ntsc_http_range_error("ERR_HTTP_INVALID_STATUS_CODE", "Invalid status code: " + __ntsc_http_format_s(statusCodeArg));
    }
    let obj = headersArg;
    if (typeof reasonOrHeaders === "string") {
      this.statusMessage = reasonOrHeaders;
    } else {
      if (this.statusMessage === undefined || this.statusMessage.byteLength === 0) this.statusMessage = __ntsc_http_status_text(statusCode) ?? "unknown";
      if (obj === undefined || obj === null) obj = reasonOrHeaders;
    }
    this.statusCode = statusCode;
    let headers: unknown;
    if (this.__ntsc_has_headers) {
      // Progressive headers plus these: these override, explicit duplicates stay.
      if (Array.isArray(obj)) {
        const list = obj as unknown[];
        if (list.length % 2 !== 0) throw __ntsc_http_type_error("ERR_INVALID_ARG_VALUE", "The argument 'headers' is invalid.");
        let index = 0;
        while (index < list.length) {
          this.removeHeader(list[index] as string);
          index += 2;
        }
        index = 0;
        while (index < list.length) {
          if (list[index]) this.appendHeader(list[index] as string, list[index + 1] as __NtscHttpHeaderValue);
          index += 2;
        }
      } else if (obj !== undefined && obj !== null) {
        const keys = __ntsc_http_keys(obj);
        let index = 0;
        while (index < keys.length) {
          if (keys[index]!.byteLength > 0) this.setHeader(keys[index]!, __ntsc_http_get(obj, keys[index]!) as __NtscHttpHeaderValue);
          index += 1;
        }
      }
      headers = this.__ntsc_outgoing_headers_marker();
    } else {
      headers = obj;
    }
    if (__ntsc_http_has_invalid_header_char(this.statusMessage!)) {
      throw __ntsc_http_type_error("ERR_INVALID_CHAR", "Invalid character in statusMessage");
    }
    const statusLine = "HTTP/1.1 " + statusCode + " " + this.statusMessage + "\r\n";
    if (statusCode === 204 || statusCode === 304 || (statusCode >= 100 && statusCode <= 199)) this._hasBody = false;
    // A client expecting 100-continue that got a final status may send extra bytes.
    if (this._expect_continue && !this._sent100) this.shouldKeepAlive = false;
    this._storeHeader(statusLine, headers);
    return this;
  }

  writeHeader(statusCode: number, reasonOrHeaders?: unknown, headers?: unknown): this {
    return this.writeHead(statusCode, reasonOrHeaders, headers);
  }
}

function __ntsc_http_has_chunked(value: string): boolean {
  return value.toLowerCase().byteIndexOf("chunked") >= 0;
}

/** Node's emitCloseNT for a response. */
export function __ntsc_http_emit_close(message: __ntsc_http_OutgoingMessage): void {
  if (!message._closed) {
    message.destroyed = true;
    message._closed = true;
    message.emit("close");
  }
}

function __ntsc_http_on_server_response_close(this: __ntsc_net_Socket): void {
  const message = this._httpMessage as __ntsc_http_OutgoingMessage | null;
  if (message !== null) __ntsc_http_emit_close(message);
}

// --- Server --------------------------------------------------------------------------

/** What a connection keeps (Node's connectionListenerInternal state). */
class __NtscHttpConnection {
  socket: __ntsc_net_Socket;
  parser: __ntsc_http_Parser | null;
  incoming: __ntsc_http_IncomingMessage[];
  outgoing: __ntsc_http_ServerResponse[];
  outgoingData: number;
  requestsCount: number;
  keepAliveTimeoutSet: boolean;
  /** The parsing message: when it began (0 between messages) and whether its head is in. */
  messageStart: number;
  headersCompleted: boolean;
  current: __ntsc_http_IncomingMessage | null;
  onData: __NtscHttpListener;
  onEnd: __NtscHttpListener;
  onClose: __NtscHttpListener;
  onDrain: __NtscHttpListener;
  onError: __NtscHttpListener;
  onTimeout: __NtscHttpListener;

  constructor(socket: __ntsc_net_Socket) {
    this.socket = socket;
    this.parser = null;
    this.incoming = [];
    this.outgoing = [];
    this.outgoingData = 0;
    this.requestsCount = 0;
    this.keepAliveTimeoutSet = false;
    this.messageStart = 0;
    this.headersCompleted = false;
    this.current = null;
    this.onData = (..._args: unknown[]): void => {};
    this.onEnd = (..._args: unknown[]): void => {};
    this.onClose = (..._args: unknown[]): void => {};
    this.onDrain = (..._args: unknown[]): void => {};
    this.onError = (..._args: unknown[]): void => {};
    this.onTimeout = (..._args: unknown[]): void => {};
  }
}

export class __ntsc_http_Server extends __ntsc_net_Server {
  maxHeaderSize: number | undefined;
  insecureHTTPParser: boolean | undefined;
  requestTimeout: number;
  headersTimeout: number;
  keepAliveTimeout: number;
  /** Added to keepAliveTimeout for the idle socket's own timeout (Node 22, default 1000). */
  keepAliveTimeoutBuffer: number;
  connectionsCheckingInterval: number;
  requireHostHeader: boolean;
  joinDuplicateHeaders: boolean | undefined;
  rejectNonStandardBodyWrites: boolean;
  httpAllowHalfOpen: boolean;
  timeout: number;
  maxHeadersCount: number | null;
  maxRequestsPerSocket: number;
  __ntsc_incoming_class: unknown;
  __ntsc_response_class: unknown;
  /** Node 22: whether an Upgrade request becomes 'upgrade' (default: there is an 'upgrade' listener). */
  shouldUpgradeCallback: (this: __ntsc_http_Server, req: __ntsc_http_IncomingMessage) => boolean;
  __ntsc_unique_headers: string[] | null;
  __ntsc_http_connections: __NtscHttpConnection[];
  __ntsc_checking: NativeTimeout | null;

  constructor(optionsOrListener?: unknown, requestListener?: __NtscHttpListener) {
    let options: unknown = undefined;
    let listener = requestListener;
    if (typeof optionsOrListener === "function") listener = optionsOrListener as __NtscHttpListener;
    else if (optionsOrListener !== undefined && optionsOrListener !== null) {
      if (typeof optionsOrListener !== "object") {
        throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options\" argument must be of type object. Received " + typeof optionsOrListener);
      }
      options = optionsOrListener;
    }
    super({ allowHalfOpen: true });
    this.__ntsc_incoming_class = __ntsc_http_option(options, "IncomingMessage") ?? null;
    this.__ntsc_response_class = __ntsc_http_option(options, "ServerResponse") ?? null;
    const shouldUpgrade = __ntsc_http_option(options, "shouldUpgradeCallback");
    if (shouldUpgrade !== undefined && typeof shouldUpgrade !== "function") {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options.shouldUpgradeCallback\" property must be of type function. Received " + __ntsc_errors_received(shouldUpgrade));
    }
    this.shouldUpgradeCallback = shouldUpgrade !== undefined
      ? shouldUpgrade as (this: __ntsc_http_Server, req: __ntsc_http_IncomingMessage) => boolean
      : function (this: __ntsc_http_Server): boolean {
        return this.listenerCount("upgrade") > 0;
      };
    const maxHeaderSize = __ntsc_http_number_option(options, "maxHeaderSize");
    if (maxHeaderSize !== undefined) __ntsc_http_validate_integer(maxHeaderSize, "maxHeaderSize", 0);
    this.maxHeaderSize = maxHeaderSize;
    const insecure = __ntsc_http_boolean_option(options, "insecureHTTPParser");
    if (insecure !== undefined) __ntsc_http_validate_boolean(insecure, "options.insecureHTTPParser");
    this.insecureHTTPParser = insecure;
    const requestTimeout = __ntsc_http_number_option(options, "requestTimeout");
    if (requestTimeout !== undefined) __ntsc_http_validate_integer(requestTimeout, "requestTimeout", 0);
    this.requestTimeout = requestTimeout ?? 300000;
    const headersTimeout = __ntsc_http_number_option(options, "headersTimeout");
    if (headersTimeout !== undefined) __ntsc_http_validate_integer(headersTimeout, "headersTimeout", 0);
    this.headersTimeout = headersTimeout ?? (this.requestTimeout < 60000 ? this.requestTimeout : 60000);
    if (this.requestTimeout > 0 && this.headersTimeout > 0 && this.headersTimeout > this.requestTimeout) {
      throw __ntsc_http_range_error("ERR_OUT_OF_RANGE", "The value of \"headersTimeout\" is out of range. It must be <= requestTimeout. Received " + this.headersTimeout);
    }
    const keepAliveTimeout = __ntsc_http_number_option(options, "keepAliveTimeout");
    if (keepAliveTimeout !== undefined) __ntsc_http_validate_integer(keepAliveTimeout, "keepAliveTimeout", 0);
    this.keepAliveTimeout = keepAliveTimeout ?? 5000;
    const keepAliveTimeoutBuffer = __ntsc_http_number_option(options, "keepAliveTimeoutBuffer");
    if (keepAliveTimeoutBuffer !== undefined) __ntsc_http_validate_integer(keepAliveTimeoutBuffer, "keepAliveTimeoutBuffer", 0);
    this.keepAliveTimeoutBuffer = keepAliveTimeoutBuffer ?? 1000;
    const checking = __ntsc_http_number_option(options, "connectionsCheckingInterval");
    if (checking !== undefined) __ntsc_http_validate_integer(checking, "connectionsCheckingInterval", 0);
    this.connectionsCheckingInterval = checking ?? 30000;
    const requireHost = __ntsc_http_boolean_option(options, "requireHostHeader");
    if (requireHost !== undefined) __ntsc_http_validate_boolean(requireHost, "options.requireHostHeader");
    this.requireHostHeader = requireHost ?? true;
    const joinDuplicates = __ntsc_http_boolean_option(options, "joinDuplicateHeaders");
    if (joinDuplicates !== undefined) __ntsc_http_validate_boolean(joinDuplicates, "options.joinDuplicateHeaders");
    this.joinDuplicateHeaders = joinDuplicates;
    this.rejectNonStandardBodyWrites = __ntsc_http_boolean_option(options, "rejectNonStandardBodyWrites") ?? false;
    this.__ntsc_unique_headers = __ntsc_http_unique_headers(__ntsc_http_option(options, "uniqueHeaders") as unknown[] | undefined);
    this.httpAllowHalfOpen = false;
    this.timeout = 0;
    this.maxHeadersCount = null;
    this.maxRequestsPerSocket = 0;
    this.__ntsc_http_connections = [];
    this.__ntsc_checking = null;
    if (listener !== undefined) this.on("request", listener);
    this.on("connection", (socket: __ntsc_net_Socket): void => {
      this.__ntsc_on_connection(socket);
    });
    this.on("listening", (): void => {
      this.__ntsc_start_checking();
    });
  }

  /** A TCP connection; native:https's Server wraps it in TLS and serves HTTP on 'secureConnection'. */
  __ntsc_on_connection(socket: __ntsc_net_Socket): void {
    __ntsc_http_connection_listener(this, socket);
  }

  __ntsc_start_checking(): void {
    if (this.__ntsc_checking !== null) __ntsc_http_clear_interval(this.__ntsc_checking);
    const timer = __ntsc_http_set_interval((): void => {
      __ntsc_http_check_connections(this);
    }, this.connectionsCheckingInterval > 0 ? this.connectionsCheckingInterval : 30000);
    timer.unref();
    this.__ntsc_checking = timer;
  }

  /** Node's httpServerPreClose. */
  __ntsc_pre_close(): void {
    this.closeIdleConnections();
    if (this.__ntsc_checking !== null) {
      __ntsc_http_clear_interval(this.__ntsc_checking);
      this.__ntsc_checking = null;
    }
  }

  close(callback?: (error?: unknown) => void): this {
    this.__ntsc_pre_close();
    super.close(callback);
    return this;
  }

  closeAllConnections(): void {
    const connections = this.__ntsc_http_connections;
    let index = 0;
    while (index < connections.length) {
      connections[index]!.socket.destroy();
      index += 1;
    }
  }

  closeIdleConnections(): void {
    const connections = this.__ntsc_http_connections;
    let index = 0;
    while (index < connections.length) {
      const connection = connections[index]!;
      index += 1;
      if (connection.messageStart !== 0) continue;
      const message = connection.socket._httpMessage as __ntsc_http_OutgoingMessage | null;
      if (message !== null && !message.finished) continue;
      connection.socket.destroy();
    }
  }

  /**
   * captureRejections (Node's Server[Symbol.for('nodejs.rejection')]): a
   * 'request' listener whose promise rejected gets a 500 with no headers of
   * its own, or a destroyed response once it started; any other event, 'error'.
   */
  __ntsc_capture_rejection(error: unknown, eventName: string, ...args: unknown[]): void {
    if (eventName === "request" && args.length > 1) {
      const res = args[1] as __ntsc_http_ServerResponse;
      if (!res.headersSent && !res.writableEnded) {
        const names = res.getHeaderNames();
        let index = 0;
        while (index < names.length) {
          res.removeHeader(names[index]!);
          index += 1;
        }
        res.statusCode = 500;
        res.end(__ntsc_http_status_text(500) ?? "Internal Server Error");
      } else {
        res.destroy();
      }
      return;
    }
    this.emit("error", error);
  }

  setTimeout(msecs: number, callback?: () => void): this {
    this.timeout = msecs;
    if (callback !== undefined) this.on("timeout", callback);
    return this;
  }
}

function __ntsc_http_validate_integer(value: unknown, name: string, min: number): void {
  if (typeof value !== "number") throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" argument must be of type number. Received " + __ntsc_errors_received(value));
  if (Math.floor(value) !== value || value < min) {
    throw __ntsc_http_range_error("ERR_OUT_OF_RANGE", "The value of \"" + name + "\" is out of range. It must be >= " + min + " && <= 9007199254740991. Received " + value);
  }
}

function __ntsc_http_validate_boolean(value: unknown, name: string): void {
  if (typeof value !== "boolean") throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" property must be of type boolean. Received " + typeof value);
}

/** Node's checkConnections: requests whose head or whole took longer than the server's timeouts. */
function __ntsc_http_check_connections(server: __ntsc_http_Server): void {
  if (server.headersTimeout === 0 && server.requestTimeout === 0) return;
  const now = __ntsc_time_now_native();
  const connections = server.__ntsc_http_connections;
  const expired: __NtscHttpConnection[] = [];
  let index = 0;
  while (index < connections.length) {
    const connection = connections[index]!;
    index += 1;
    if (connection.messageStart === 0) continue;
    const elapsed = now - connection.messageStart;
    if ((!connection.headersCompleted && server.headersTimeout > 0 && elapsed > server.headersTimeout) ||
      (server.requestTimeout > 0 && elapsed > server.requestTimeout)) {
      __ntsc_array_push_native(expired, connection);
    }
  }
  index = 0;
  while (index < expired.length) {
    const connection = expired[index]!;
    connection.messageStart = 0;
    __ntsc_http_socket_on_error(server, connection, __ntsc_http_error("ERR_HTTP_REQUEST_TIMEOUT", "Request timeout"));
    index += 1;
  }
}

/** Node's connectionListenerInternal. */
export function __ntsc_http_connection_listener(server: __ntsc_http_Server, socket: __ntsc_net_Socket): void {
  socket.server = server;
  if (server.timeout > 0) socket.setTimeout(server.timeout);
  const connection = new __NtscHttpConnection(socket);
  const parser = __ntsc_http_alloc_parser(__NTSC_HTTP_PARSER_REQUEST);
  parser.initialize(__NTSC_HTTP_PARSER_REQUEST, server.maxHeaderSize ?? __ntsc_http_default_max_header_size(), server.insecureHTTPParser ?? __ntsc_http_default_insecure_parser());
  connection.parser = parser;
  socket.parser = parser;
  // Node starts the head's clock when the parser is initialized, not at the
  // first byte: a connection that never sends a request also times out (408).
  connection.messageStart = __ntsc_time_now_native();
  __ntsc_array_push_native(server.__ntsc_http_connections, connection);

  parser.onMessageBegin = (): void => {
    connection.messageStart = __ntsc_time_now_native();
    connection.headersCompleted = false;
  };
  parser.onHeadersComplete = (): number => __ntsc_http_parser_on_headers_complete(server, connection, parser);
  parser.onBody = (bytes: string): void => {
    const stream = connection.current;
    if (stream === null || stream._dumped) return;
    if (!stream.push(__ntsc_http_buffer_from(bytes))) __ntsc_http_read_stop(socket);
  };
  parser.onMessageComplete = (): void => {
    const stream = connection.current;
    connection.messageStart = 0;
    connection.headersCompleted = false;
    if (stream !== null) {
      stream.complete = true;
      if (parser.trailers.length > 0) stream._addHeaderLines(parser.trailers, parser.trailers.length);
      stream.push(null);
    }
    __ntsc_http_read_start(socket);
  };

  connection.onData = (chunk: unknown): void => {
    __ntsc_http_socket_on_data(server, connection, chunk);
  };
  connection.onEnd = (): void => {
    __ntsc_http_socket_on_end(server, connection);
  };
  connection.onClose = (): void => {
    __ntsc_http_socket_on_close(server, connection);
  };
  connection.onDrain = (): void => {
    __ntsc_http_socket_on_drain(connection);
  };
  connection.onError = (error: unknown): void => {
    __ntsc_http_socket_on_error(server, connection, error);
  };
  connection.onTimeout = (): void => {
    __ntsc_http_socket_on_timeout(server, connection);
  };
  socket.on("data", connection.onData);
  socket.__ntsc_consume(connection.onData, (bytes: string): void => {
    __ntsc_http_socket_on_bytes(server, connection, bytes);
  });
  socket.on("error", connection.onError);
  socket.on("end", connection.onEnd);
  socket.on("close", connection.onClose);
  socket.on("drain", connection.onDrain);
  socket.on("timeout", connection.onTimeout);
  // RFC 7230 3: the socket encoding cannot change under HTTP.
  socket.setEncoding = (_encoding?: string): unknown => {
    throw __ntsc_http_error("ERR_HTTP_SOCKET_ENCODING", "Changing the socket encoding is not allowed per RFC7230 Section 3.");
  };
  socket._paused = false;
}

function __ntsc_http_buffer_from(bytes: string): unknown {
  return __ntsc_buffer_from_byte_string(bytes);
}

/** Node's parserOnHeadersComplete + parserOnIncoming for the server. */
function __ntsc_http_parser_on_headers_complete(server: __ntsc_http_Server, connection: __NtscHttpConnection, parser: __ntsc_http_Parser): number {
  const socket = connection.socket;
  connection.headersCompleted = true;
  // The IncomingMessage of the options when given (a subclass), as Node's parserOnIncoming.
  const IncomingClass = (server.__ntsc_incoming_class === null ? __ntsc_http_IncomingMessage : server.__ntsc_incoming_class) as typeof __ntsc_http_IncomingMessage;
  const req = new IncomingClass(socket);
  req.httpVersionMajor = parser.versionMajor;
  req.httpVersionMinor = parser.versionMinor;
  req.httpVersion = parser.versionMajor + "." + parser.versionMinor;
  req.joinDuplicateHeaders = server.joinDuplicateHeaders === true;
  req.url = parser.url;
  req.upgrade = parser.upgrade;
  let count = parser.headers.length;
  if (typeof server.maxHeadersCount === "number" && server.maxHeadersCount > 0 && count > server.maxHeadersCount * 2) count = server.maxHeadersCount * 2;
  req._addHeaderLines(parser.headers, count);
  req.method = parser.method;
  connection.current = req;
  return __ntsc_http_parser_on_incoming(server, connection, parser, req, parser.shouldKeepAlive);
}

function __ntsc_http_reset_socket_timeout(server: __ntsc_http_Server, connection: __NtscHttpConnection): void {
  if (!connection.keepAliveTimeoutSet) return;
  connection.socket.setTimeout(server.timeout > 0 ? server.timeout : 0);
  connection.keepAliveTimeoutSet = false;
}

function __ntsc_http_parser_on_incoming(server: __ntsc_http_Server, connection: __NtscHttpConnection, parser: __ntsc_http_Parser, req: __ntsc_http_IncomingMessage, keepAlive: boolean): number {
  const socket = connection.socket;
  __ntsc_http_reset_socket_timeout(server, connection);
  if (req.upgrade === true) {
    req.upgrade = req.method === "CONNECT" || server.shouldUpgradeCallback(req) === true;
    parser.upgrade = req.upgrade;
    if (req.upgrade) return 2;
  }
  __ntsc_array_push_native(connection.incoming, req);
  // Stop reading while the responses do not drain (pipelined floods).
  if (!socket._paused) {
    const ws = socket._writableState;
    if (ws.needDrain || connection.outgoingData >= ws.highWaterMark) {
      socket._paused = true;
      socket.pause();
    }
  }
  const ResponseClass = (server.__ntsc_response_class === null ? __ntsc_http_ServerResponse : server.__ntsc_response_class) as typeof __ntsc_http_ServerResponse;
  const res = new ResponseClass(req, { highWaterMark: socket._writableState.highWaterMark, rejectNonStandardBodyWrites: server.rejectNonStandardBodyWrites });
  res._keepAliveTimeout = server.keepAliveTimeout;
  res._maxRequestsPerSocket = server.maxRequestsPerSocket;
  res._onPendingData = (delta: number): void => {
    connection.outgoingData += delta;
    __ntsc_http_socket_on_drain(connection);
  };
  res.shouldKeepAlive = keepAlive;
  res.__ntsc_unique_headers = server.__ntsc_unique_headers;
  if (socket._httpMessage !== null) __ntsc_array_push_native(connection.outgoing, res);
  else res.assignSocket(socket);
  res.on("finish", (): void => {
    __ntsc_http_res_on_finish(server, connection, req, res);
  });
  let handled = false;
  if (req.httpVersionMajor === 1 && req.httpVersionMinor === 1) {
    if (server.requireHostHeader && req.headers["host"] === undefined) {
      res.writeHead(400, ["Connection", "close"]);
      res.end();
      return 0;
    }
    const limited = server.maxRequestsPerSocket > 0;
    if (limited) {
      connection.requestsCount += 1;
      res.maxRequestsOnConnectionReached = server.maxRequestsPerSocket <= connection.requestsCount;
    }
    if (limited && server.maxRequestsPerSocket < connection.requestsCount) {
      handled = true;
      server.emit("dropRequest", req, socket);
      res.writeHead(503);
      res.end();
    } else if (req.headers["expect"] !== undefined) {
      handled = true;
      const expect = "" + req.headers["expect"];
      if (__ntsc_http_is_continue_expectation(expect)) {
        res._expect_continue = true;
        if (server.listenerCount("checkContinue") > 0) {
          server.emit("checkContinue", req, res);
        } else {
          res.writeContinue();
          server.emit("request", req, res);
        }
      } else if (server.listenerCount("checkExpectation") > 0) {
        server.emit("checkExpectation", req, res);
      } else {
        res.writeHead(417);
        res.end();
      }
    }
  }
  if (!handled) server.emit("request", req, res);
  return 0;
}

/** /^100-continue$/i */
function __ntsc_http_is_continue_expectation(value: string): boolean {
  return value.toLowerCase() === "100-continue";
}

function __ntsc_http_res_on_finish(server: __ntsc_http_Server, connection: __NtscHttpConnection, req: __ntsc_http_IncomingMessage, res: __ntsc_http_ServerResponse): void {
  const socket = connection.socket;
  connection.incoming = __ntsc_http_remove_first(connection.incoming, req);
  // An unread body is drained so the connection can go on.
  if (!req._consuming && !req._readableState.resumeScheduled) req._dump();
  res.detachSocket(socket);
  __ntsc_http_clear_incoming(connection, req);
  __ntsc_http_later((): void => {
    __ntsc_http_emit_close(res);
  }, []);
  if (res._last) {
    if (typeof __ntsc_http_get(socket, "destroySoon") === "function") socket.destroySoon();
    else socket.end();
  } else if (connection.outgoing.length === 0) {
    if (server.keepAliveTimeout > 0) {
      // As Node: the socket's own timeout is the advertised one plus a buffer,
      // so a request already on its way is not cut by ECONNRESET.
      socket.setTimeout(server.keepAliveTimeout + server.keepAliveTimeoutBuffer);
      connection.keepAliveTimeoutSet = true;
    }
  } else {
    const next = connection.outgoing[0]!;
    connection.outgoing = __ntsc_http_remove_first(connection.outgoing, next);
    next.assignSocket(socket);
  }
}

function __ntsc_http_remove_first<T>(items: T[], item: T): T[] {
  if (items.length > 0 && items[0] === item) {
    const rest: T[] = [];
    let index = 1;
    while (index < items.length) {
      __ntsc_array_push_native(rest, items[index]);
      index += 1;
    }
    return rest;
  }
  return __ntsc_http_remove_item(items, item);
}

/** Node's clearIncoming: the parser lets go of a request once it ended. */
function __ntsc_http_clear_incoming(connection: __NtscHttpConnection, req: __ntsc_http_IncomingMessage): void {
  if (connection.current !== req) return;
  if (req._readableState.endEmitted) connection.current = null;
  else req.once("end", (): void => {
    __ntsc_http_clear_incoming(connection, req);
  });
}

function __ntsc_http_socket_on_data(server: __ntsc_http_Server, connection: __NtscHttpConnection, chunk: unknown): void {
  // Annotated: native:buffer's raw functions are untyped from this runtime (a `.slice` on them was a dynamic read).
  const bytes: string = typeof chunk === "string" ? chunk : __ntsc_buffer_byte_string(chunk as Uint8Array);
  __ntsc_http_socket_on_bytes(server, connection, bytes);
}

function __ntsc_http_socket_on_bytes(server: __ntsc_http_Server, connection: __NtscHttpConnection, bytes: string): void {
  const parser = connection.parser;
  if (parser === null) return;
  const used = parser.execute(bytes);
  // Data does not reset the keep-alive timeout: Node resets it only in
  // parserOnIncoming, when a new request's head is complete. An empty line
  // after a request (Node #58140) and the body of a request being dumped after
  // its response finished leave it armed, so the idle connection still closes.
  if (used < 0) {
    const error = __ntsc_http_parse_error(parser.errorCode, parser.errorReason, parser.errorBytes, __ntsc_buffer_from_byte_string(bytes));
    __ntsc_http_socket_on_error(server, connection, error);
    return;
  }
  const req = connection.current;
  if (parser.upgraded && req !== null && req.upgrade === true) {
    const socket = connection.socket;
    __ntsc_http_detach_connection(server, connection);
    const eventName = req.method === "CONNECT" ? "connect" : "upgrade";
    // An upgrade nobody handles (shouldUpgradeCallback said yes) loses its socket, as in Node.
    if (server.listenerCount(eventName) > 0) {
      const head = __ntsc_buffer_from_byte_string(bytes.byteSlice(used));
      socket._readableState.flowing = null;
      server.emit(eventName, req, socket, head);
    } else {
      socket.destroy();
    }
  }
}

/** The connection leaves HTTP (upgrade): its listeners and its parser go. */
function __ntsc_http_detach_connection(server: __ntsc_http_Server, connection: __NtscHttpConnection): void {
  const socket = connection.socket;
  socket.removeListener("data", connection.onData);
  socket.removeListener("end", connection.onEnd);
  socket.removeListener("close", connection.onClose);
  socket.removeListener("drain", connection.onDrain);
  socket.removeListener("error", connection.onError);
  socket.removeListener("timeout", connection.onTimeout);
  __ntsc_http_release_parser(connection.parser);
  connection.parser = null;
  socket.parser = null;
  server.__ntsc_http_connections = __ntsc_http_remove_item(server.__ntsc_http_connections, connection);
}

function __ntsc_http_socket_on_end(server: __ntsc_http_Server, connection: __NtscHttpConnection): void {
  const socket = connection.socket;
  const parser = connection.parser;
  if (parser !== null && !parser.finish()) {
    __ntsc_http_socket_on_error(server, connection, __ntsc_http_parse_error(parser.errorCode, parser.errorReason, parser.errorBytes, __ntsc_buffer_from_byte_string("")));
    return;
  }
  if (!server.httpAllowHalfOpen) {
    socket.end();
  } else if (connection.outgoing.length > 0) {
    connection.outgoing[connection.outgoing.length - 1]!._last = true;
  } else if (socket._httpMessage !== null) {
    (socket._httpMessage as __ntsc_http_OutgoingMessage)._last = true;
  } else {
    socket.end();
  }
}

function __ntsc_http_socket_on_close(server: __ntsc_http_Server, connection: __NtscHttpConnection): void {
  __ntsc_http_release_parser(connection.parser);
  connection.parser = null;
  connection.socket.parser = null;
  server.__ntsc_http_connections = __ntsc_http_remove_item(server.__ntsc_http_connections, connection);
  // Requests cut by the close: destroyed with 'aborted' (ECONNRESET).
  const incoming = connection.incoming;
  connection.incoming = [];
  let index = 0;
  while (index < incoming.length) {
    incoming[index]!.destroy(__ntsc_http_aborted_error());
    index += 1;
  }
}

function __ntsc_http_socket_on_drain(connection: __NtscHttpConnection): void {
  const socket = connection.socket;
  const needPause = connection.outgoingData > socket._writableState.highWaterMark;
  if (socket._paused && !needPause) {
    socket._paused = false;
    socket.resume();
  }
  const message = socket._httpMessage as __ntsc_http_OutgoingMessage | null;
  if (message !== null && !message.finished && message.__ntsc_need_drain) {
    message.__ntsc_need_drain = false;
    message.emit("drain");
  }
}

function __ntsc_http_socket_on_timeout(server: __ntsc_http_Server, connection: __NtscHttpConnection): void {
  const socket = connection.socket;
  const req = connection.current;
  const reqTimeout = req !== null && !req.complete && req.emit("timeout", socket);
  const res = socket._httpMessage as __ntsc_http_OutgoingMessage | null;
  const resTimeout = res !== null && res.emit("timeout", socket);
  const serverTimeout = server.emit("timeout", socket);
  if (!reqTimeout && !resTimeout && !serverTimeout) socket.destroy();
}

/** Node's socketOnError: 'clientError', or Node's own reply and destroy. */
function __ntsc_http_socket_on_error(server: __ntsc_http_Server, connection: __NtscHttpConnection, error: unknown): void {
  const socket = connection.socket;
  socket.removeListener("error", connection.onError);
  socket.on("error", __ntsc_http_ignore_error);
  if (server.emit("clientError", error, socket)) return;
  const message = socket._httpMessage as __ntsc_http_OutgoingMessage | null;
  if (__ntsc_stream_is_writable(socket) && (message === null || !message._headerSent)) {
    const code = __ntsc_http_option(error, "code");
    let response = __NTSC_HTTP_BAD_REQUEST;
    if (code === "HPE_HEADER_OVERFLOW") response = __NTSC_HTTP_HEADER_FIELDS_TOO_LARGE;
    else if (code === "HPE_CHUNK_EXTENSIONS_OVERFLOW") response = __NTSC_HTTP_CHUNK_EXTENSIONS_TOO_LARGE;
    else if (code === "ERR_HTTP_REQUEST_TIMEOUT") response = __NTSC_HTTP_REQUEST_TIMEOUT;
    socket.write(response);
  }
  socket.destroy(error);
}

function __ntsc_http_ignore_error(_error: unknown): void {}
