/**
 * ClientRequest (Node's _http_client): request options from a URL string, URL
 * or options object; method/path/protocol checks; Host and Authorization;
 * the Agent pool or createConnection; the response parser (1xx information,
 * upgrade and CONNECT, HEAD/304 bodies); keep-alive and the socket's 'free';
 * 'socket hang up', abort/destroy and timeouts.
 */
import { __ntsc_net_Socket, __ntsc_net_connect } from "native:net";
import { __ntsc_stream_add_abort_signal, __ntsc_stream_finished, __ntsc_stream_is_readable, __ntsc_stream_is_writable, __ntsc_stream_validate_signal } from "native:stream";
import { __ntsc_url_URL, __ntsc_url_urlToHttpOptions } from "native:url";
import { __ntsc_buffer_Buffer, __ntsc_buffer_byte_string, __ntsc_buffer_from_byte_string } from "native:buffer";
import {
  __ntsc_http_default_insecure_parser,
  __ntsc_http_default_max_header_size,
  __ntsc_http_conn_reset,
  __ntsc_http_error,
  __ntsc_http_get,
  __ntsc_http_is_token,
  __ntsc_http_keys,
  __ntsc_http_latin1_decode,
  __ntsc_http_later,
  __ntsc_http_parse_error,
  __ntsc_http_range_error,
  __ntsc_http_type_error,
  __ntsc_http_unique_headers,
} from "./common.ts";
import type { __NtscHttpHeaderValue, __NtscHttpListener } from "./common.ts";
import { __ntsc_http_Parser, __NTSC_HTTP_PARSER_RESPONSE, __ntsc_http_alloc_parser, __ntsc_http_release_parser } from "./parser.ts";
import { __ntsc_http_IncomingMessage, __ntsc_http_read_start, __ntsc_http_read_stop } from "./incoming.ts";
import { __ntsc_http_OutgoingMessage } from "./outgoing.ts";
import { __ntsc_http_Agent, __ntsc_http_copy_options, __ntsc_http_current_global_agent } from "./agent.ts";
import { __ntsc_errors_received } from "native:errors";

/** Node's INVALID_PATH_REGEX /[^!-ÿ]/ over the UTF-8 bytes of the path. */
function __ntsc_http_valid_path(path: string): boolean {
  let index = 0;
  while (index < path.byteLength) {
    const byte = path.byteAt(index);
    // Below 0x21, or the lead byte of a code point above U+00FF.
    if (byte <= 0x20 || byte >= 0xc4) return false;
    index += 1;
  }
  return true;
}

function __ntsc_http_status_is_informational(status: number): boolean {
  return status < 200 && status >= 100 && status !== 101;
}

function __ntsc_http_timer_duration(value: unknown, name: string): number {
  if (typeof value !== "number") {
    throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"" + name + "\" argument must be of type number. Received " + __ntsc_errors_received(value));
  }
  if (value < 0 || value !== value) {
    throw __ntsc_http_range_error("ERR_OUT_OF_RANGE", "The value of \"" + name + "\" is out of range. It must be a non-negative finite number. Received " + value);
  }
  return value;
}

export class __ntsc_http_ClientRequest extends __ntsc_http_OutgoingMessage {
  agent: __ntsc_http_Agent | null;
  socketPath: unknown;
  timeout: number | undefined;
  method: string;
  maxHeaderSize: number | undefined;
  insecureHTTPParser: boolean | undefined;
  joinDuplicateHeaders: boolean | undefined;
  path: string;
  _ended: boolean;
  res: __ntsc_http_IncomingMessage | null;
  aborted: boolean;
  timeoutCb: (() => void) | null;
  upgradeOrConnect: boolean;
  parser: __ntsc_http_Parser | null;
  maxHeadersCount: number | null;
  reusedSocket: boolean;
  host: string;
  protocol: string;
  __ntsc_error: unknown;
  __ntsc_request_options: Record<string, unknown> | null;
  __ntsc_response_current: __ntsc_http_IncomingMessage | null;

  constructor(inputArg: unknown, optionsArg?: unknown, callbackArg?: unknown) {
    super();
    let input: unknown = inputArg;
    let options: unknown = optionsArg;
    let cb: unknown = callbackArg;
    if (typeof input === "string") {
      input = __ntsc_url_urlToHttpOptions(new __ntsc_url_URL(input));
    } else if (input instanceof __ntsc_url_URL) {
      input = __ntsc_url_urlToHttpOptions(input);
    } else {
      cb = options;
      options = input;
      input = null;
    }
    let merged: Record<string, unknown>;
    if (typeof options === "function") {
      cb = options;
      merged = __ntsc_http_copy_options(input);
    } else {
      merged = __ntsc_http_copy_options(options, __ntsc_http_copy_options(input));
    }
    let agentOption = merged["agent"];
    const defaultAgentOption = merged["_defaultAgent"];
    const defaultAgent = defaultAgentOption instanceof __ntsc_http_Agent ? defaultAgentOption : __ntsc_http_current_global_agent();
    let agent: __ntsc_http_Agent | null = null;
    if (agentOption === false) {
      // Node: `new defaultAgent.constructor()` (an https.Agent for https.request).
      agent = defaultAgent.__ntsc_new_agent();
    } else if (agentOption === null || agentOption === undefined) {
      // With createConnection there is no agent, so no agent default port either:
      // the Host header then carries the port (Node: "foo:80").
      if (typeof merged["createConnection"] !== "function") agent = defaultAgent;
    } else if (typeof __ntsc_http_get(agentOption, "addRequest") !== "function") {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options.agent\" property must be one of Agent-like Object, undefined, or false. Received " + __ntsc_errors_received(agentOption));
    } else {
      agent = agentOption as __ntsc_http_Agent;
    }
    this.agent = agent;
    const protocolOption = merged["protocol"];
    const protocol = typeof protocolOption === "string" && protocolOption.byteLength > 0 ? protocolOption : defaultAgent.protocol;
    let expectedProtocol = defaultAgent.protocol;
    if (agent !== null && agent.protocol) expectedProtocol = agent.protocol;
    const pathOption = merged["path"];
    if (pathOption !== undefined && pathOption !== null && pathOption !== "") {
      if (!__ntsc_http_valid_path("" + pathOption)) {
        throw __ntsc_http_type_error("ERR_UNESCAPED_CHARACTERS", "Request path contains unescaped characters");
      }
    }
    if (protocol !== expectedProtocol) {
      throw __ntsc_http_type_error("ERR_INVALID_PROTOCOL", "Protocol \"" + protocol + "\" not supported. Expected \"" + expectedProtocol + "\"");
    }
    const defaultPortOption = merged["defaultPort"];
    const defaultPort = defaultPortOption ? defaultPortOption : (agent !== null ? agent.defaultPort : undefined);
    const portOption = merged["port"];
    const port = portOption ? portOption : (defaultPort ? defaultPort : 80);
    merged["port"] = port;
    const hostname = __ntsc_http_validate_host(merged["hostname"], "hostname");
    const hostOption = __ntsc_http_validate_host(merged["host"], "host");
    const host = hostname ? hostname : (hostOption ? hostOption : "localhost");
    merged["host"] = host;
    // `setDefaultHeaders: false`: no Host, Connection, Content-Length or Transfer-Encoding of its own.
    const setDefaultHeaders = merged["setDefaultHeaders"] !== false;
    const setHostOption = merged["setHost"];
    const setHost = setHostOption !== undefined
      ? setHostOption === true || (setHostOption !== false && setHostOption !== 0 && setHostOption !== null && setHostOption !== "")
      : setDefaultHeaders;
    this._removedConnection = !setDefaultHeaders;
    this._removedContLen = !setDefaultHeaders;
    this._removedTE = !setDefaultHeaders;
    this.socketPath = merged["socketPath"];
    this.timeout = undefined;
    if (merged["timeout"] !== undefined) this.timeout = __ntsc_http_timer_duration(merged["timeout"], "timeout");
    let method = merged["method"];
    if (method !== null && method !== undefined && typeof method !== "string") {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options.method\" property must be of type string. Received " + __ntsc_errors_received(method));
    }
    if (typeof method === "string" && method.byteLength > 0) {
      if (!__ntsc_http_is_token(method)) throw __ntsc_http_type_error("ERR_INVALID_HTTP_TOKEN", "Method must be a valid HTTP token [\"" + method + "\"]");
      method = method.toUpperCase();
    } else {
      method = "GET";
    }
    this.method = method as string;
    const maxHeaderSize = merged["maxHeaderSize"];
    this.maxHeaderSize = typeof maxHeaderSize === "number" ? maxHeaderSize : undefined;
    const insecure = merged["insecureHTTPParser"];
    if (insecure !== undefined && typeof insecure !== "boolean") {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options.insecureHTTPParser\" property must be of type boolean. Received " + __ntsc_errors_received(insecure));
    }
    this.insecureHTTPParser = insecure as boolean | undefined;
    const joinDuplicates = merged["joinDuplicateHeaders"];
    this.joinDuplicateHeaders = typeof joinDuplicates === "boolean" ? joinDuplicates : undefined;
    this.path = pathOption ? "" + pathOption : "/";
    if (typeof cb === "function") this.once("response", cb as __NtscHttpListener);
    const m = this.method;
    this.useChunkedEncodingByDefault = !(m === "GET" || m === "HEAD" || m === "DELETE" || m === "OPTIONS" || m === "TRACE" || m === "CONNECT");
    this._ended = false;
    this.res = null;
    this.aborted = false;
    this.timeoutCb = null;
    this.upgradeOrConnect = false;
    this.parser = null;
    this.maxHeadersCount = null;
    this.reusedSocket = false;
    this.host = "" + host;
    this.protocol = protocol;
    this.__ntsc_error = undefined;
    this.__ntsc_request_options = null;
    this.__ntsc_response_current = null;
    // Node: addAbortSignal(signal, this) destroys the request with an AbortError;
    // the options the socket is made from leave the signal out (optsWithoutSignal).
    const signal = merged["signal"];
    if (signal) {
      __ntsc_stream_validate_signal(signal, "signal");
      __ntsc_stream_add_abort_signal(signal, this, (error: unknown): void => { this.destroy(error); });
      merged["signal"] = undefined;
    }
    if (agent !== null) {
      // A keep-alive Connection only when the agent reuses connections.
      if (!agent.keepAlive && !(agent.maxSockets !== Infinity && agent.maxSockets === agent.maxSockets)) {
        this._last = true;
        this.shouldKeepAlive = false;
      } else {
        this._last = false;
        this.shouldKeepAlive = true;
      }
    }
    this.__ntsc_unique_headers = __ntsc_http_unique_headers(merged["uniqueHeaders"] as unknown[] | undefined);
    const headers = merged["headers"];
    if (!Array.isArray(headers)) {
      if (headers !== null && headers !== undefined) {
        const keys = __ntsc_http_keys(headers);
        let index = 0;
        while (index < keys.length) {
          this.setHeader(keys[index]!, __ntsc_http_get(headers, keys[index]!) as __NtscHttpHeaderValue);
          index += 1;
        }
      }
      if (host && this.getHeader("host") === undefined && setHost) {
        let hostHeader = "" + host;
        const colon = hostHeader.byteIndexOf(":");
        if (colon !== -1 && hostHeader.byteIndexOf(":", colon + 1) !== -1 && hostHeader.byteAt(0) !== 91) hostHeader = "[" + hostHeader + "]";
        if (port && +("" + port) !== defaultPort) hostHeader += ":" + port;
        this.setHeader("Host", hostHeader);
      }
      const auth = merged["auth"];
      if (auth && this.getHeader("Authorization") === undefined) {
        this.setHeader("Authorization", "Basic " + __ntsc_buffer_Buffer.from("" + auth).toString("base64"));
      }
      if (this.getHeader("expect") !== undefined) {
        if (this._header !== null) throw __ntsc_http_error("ERR_HTTP_HEADERS_SENT", "Cannot render headers after they are sent to the client");
        this._storeHeader(this.method + " " + this.path + " HTTP/1.1\r\n", this.__ntsc_outgoing_headers_marker());
      }
    } else {
      this._storeHeader(this.method + " " + this.path + " HTTP/1.1\r\n", headers);
    }
    // Start the connection.
    if (agent !== null) {
      agent.addRequest(this, merged);
    } else {
      this._last = true;
      this.shouldKeepAlive = false;
      const opts = __ntsc_http_copy_options(merged);
      if (opts["socketPath"]) opts["path"] = opts["socketPath"];
      else if (opts["path"]) opts["path"] = undefined;
      const createConnection = opts["createConnection"];
      if (typeof createConnection === "function") {
        let called = false;
        const oncreate = (error?: unknown, socket?: __ntsc_net_Socket): void => {
          if (called) return;
          called = true;
          if (error !== null && error !== undefined) {
            __ntsc_http_later((): void => {
              this.emit("error", error);
            }, []);
            return;
          }
          this.onSocket(socket!);
          this._deferToConnect(null, [], (): void => {
            this._flush();
          });
        };
        const socket = (createConnection as (options: unknown, callback: (error?: unknown, socket?: __ntsc_net_Socket) => void) => __ntsc_net_Socket | undefined)(opts, oncreate);
        if (socket !== undefined && socket !== null && !called) {
          called = true;
          this.onSocket(socket);
        } else {
          return;
        }
      } else {
        this.onSocket(__ntsc_net_connect(opts));
      }
    }
    this._deferToConnect(null, [], (): void => {
      this._flush();
    });
  }

  __ntsc_has_agent(): boolean {
    return this.agent !== null;
  }

  _implicitHeader(): void {
    if (this._header !== null) throw __ntsc_http_error("ERR_HTTP_HEADERS_SENT", "Cannot render headers after they are sent to the client");
    this._storeHeader(this.method + " " + this.path + " HTTP/1.1\r\n", this.__ntsc_outgoing_headers_marker());
  }

  abort(): void {
    if (this.aborted) return;
    this.aborted = true;
    __ntsc_http_later((): void => {
      this.emit("abort");
    }, []);
    this.destroy();
  }

  destroy(error?: unknown): this {
    if (this.destroyed) return this;
    this.destroyed = true;
    // Aborting: the rest of the response does not matter.
    if (this.res !== null) this.res._dump();
    this.__ntsc_error = error;
    if (this.socket !== null) this.socket.destroy(error);
    return this;
  }

  onSocket(socket: __ntsc_net_Socket | null, error?: unknown): void {
    __ntsc_http_later((): void => {
      __ntsc_http_on_socket_nt(this, socket, error);
    }, []);
  }

  _deferToConnect(method: string | null, args: unknown[], callback?: () => void): void {
    const call = (): void => {
      const socket = this.socket!;
      if (method === "setNoDelay") socket.setNoDelay(args[0] as boolean | undefined);
      else if (method === "setKeepAlive") socket.setKeepAlive(args[0] as boolean | undefined, args[1] as number | undefined);
      if (callback !== undefined) callback();
    };
    const onSocket = (): void => {
      const socket = this.socket!;
      if (__ntsc_stream_is_writable(socket) && !socket.connecting) call();
      else socket.once("connect", call);
    };
    if (this.socket === null) this.once("socket", onSocket);
    else onSocket();
  }

  setTimeout(msecs: number, callback?: () => void): this {
    if (this._ended) return this;
    __ntsc_http_listen_socket_timeout(this);
    const duration = __ntsc_http_timer_duration(msecs, "msecs");
    if (callback !== undefined) this.once("timeout", callback);
    if (this.socket !== null) __ntsc_http_set_socket_timeout(this.socket, duration);
    else this.once("socket", (socket: __ntsc_net_Socket): void => {
      __ntsc_http_set_socket_timeout(socket, duration);
    });
    return this;
  }

  setNoDelay(noDelay?: boolean): void {
    this._deferToConnect("setNoDelay", [noDelay]);
  }

  setSocketKeepAlive(enable?: boolean, initialDelay?: number): void {
    this._deferToConnect("setKeepAlive", [enable, initialDelay]);
  }

  clearTimeout(callback?: () => void): void {
    this.setTimeout(0, callback);
  }
}

function __ntsc_http_validate_host(host: unknown, name: string): unknown {
  if (host !== null && host !== undefined && typeof host !== "string") {
    throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options." + name + "\" property must be of type string or one of undefined or null. Received " + __ntsc_errors_received(host));
  }
  return host;
}

function __ntsc_http_set_socket_timeout(socket: __ntsc_net_Socket, msecs: number): void {
  if (socket.connecting) {
    socket.once("connect", (): void => {
      socket.setTimeout(msecs);
    });
  } else {
    socket.setTimeout(msecs);
  }
}

function __ntsc_http_emit_request_timeout(this: __ntsc_net_Socket): void {
  const req = this._httpMessage as __ntsc_http_ClientRequest | null;
  if (req !== null) req.emit("timeout");
}

function __ntsc_http_listen_socket_timeout(req: __ntsc_http_ClientRequest): void {
  if (req.timeoutCb !== null) return;
  req.timeoutCb = __ntsc_http_emit_request_timeout as unknown as () => void;
  if (req.socket !== null) req.socket.once("timeout", __ntsc_http_emit_request_timeout);
  else req.on("socket", (socket: __ntsc_net_Socket): void => {
    socket.once("timeout", __ntsc_http_emit_request_timeout);
  });
}

function __ntsc_http_on_socket_nt(req: __ntsc_http_ClientRequest, socket: __ntsc_net_Socket | null, error: unknown): void {
  if (req.destroyed || (error !== undefined && error !== null)) {
    req.destroyed = true;
    const destroyRequest = (failureArg: unknown): void => {
      let failure = failureArg;
      if (!req.aborted && (failure === undefined || failure === null)) failure = __ntsc_http_conn_reset("socket hang up");
      if (failure !== undefined && failure !== null) req.emit("error", failure);
      req._closed = true;
      req.emit("close");
    };
    // Node: `if (socket)` — an agent's createSocket may call back with the error only.
    if (socket !== null && socket !== undefined) {
      if ((error === undefined || error === null) && req.agent !== null && !socket.destroyed) {
        socket.emit("free");
      } else {
        socket.destroy(error !== undefined && error !== null ? error : req.__ntsc_error);
        __ntsc_stream_finished(socket, (failure?: unknown): void => {
          let reported = failure;
          if (reported !== undefined && reported !== null && __ntsc_http_get(reported, "code") === "ERR_STREAM_PREMATURE_CLOSE") reported = null;
          destroyRequest(reported !== undefined && reported !== null ? reported : error);
        });
        return;
      }
    }
    destroyRequest(error !== undefined && error !== null ? error : req.__ntsc_error);
    return;
  }
  __ntsc_http_tick_on_socket(req, socket!);
  req._flush();
}

/** Node's tickOnSocket: the response parser and the socket's listeners for this request. */
function __ntsc_http_tick_on_socket(req: __ntsc_http_ClientRequest, socket: __ntsc_net_Socket): void {
  const parser = __ntsc_http_alloc_parser(__NTSC_HTTP_PARSER_RESPONSE);
  req.socket = socket;
  parser.initialize(__NTSC_HTTP_PARSER_RESPONSE, req.maxHeaderSize ?? __ntsc_http_default_max_header_size(), req.insecureHTTPParser ?? __ntsc_http_default_insecure_parser());
  req.parser = parser;
  socket.parser = parser;
  socket._httpMessage = req;
  parser.onHeadersComplete = (): number => __ntsc_http_parser_on_incoming_client(req, socket, parser);
  parser.onBody = (bytes: string): void => {
    const stream = req.__ntsc_response_current;
    if (stream === null || stream._dumped) return;
    if (!stream.push(__ntsc_buffer_from_byte_string(bytes))) __ntsc_http_read_stop(socket);
  };
  parser.onMessageComplete = (): void => {
    const stream = req.__ntsc_response_current;
    if (stream !== null) {
      stream.complete = true;
      if (parser.trailers.length > 0) stream._addHeaderLines(parser.trailers, parser.trailers.length);
      stream.push(null);
    }
    __ntsc_http_read_start(socket);
  };
  socket.on("error", __ntsc_http_client_on_error);
  socket.on("data", __ntsc_http_client_on_data);
  socket.on("end", __ntsc_http_client_on_end);
  socket.on("close", __ntsc_http_client_on_close);
  socket.on("drain", __ntsc_http_on_drain);
  const agentTimeout = req.agent !== null ? __ntsc_http_get(req.agent.options, "timeout") : undefined;
  if (req.timeout !== undefined || (agentTimeout !== undefined && agentTimeout !== null && agentTimeout !== 0)) __ntsc_http_listen_socket_timeout(req);
  req.emit("socket", socket);
}

function __ntsc_http_free_parser(req: __ntsc_http_ClientRequest | null, socket: __ntsc_net_Socket): void {
  __ntsc_http_release_parser((socket.parser ?? (req !== null ? req.parser : null)) as __ntsc_http_Parser | null);
  if (req !== null) req.parser = null;
  socket.parser = null;
}

function __ntsc_http_on_drain(this: __ntsc_net_Socket): void {
  const message = this._httpMessage as __ntsc_http_OutgoingMessage | null;
  if (message !== null && !message.finished && message.__ntsc_need_drain) {
    message.__ntsc_need_drain = false;
    message.emit("drain");
  }
}

function __ntsc_http_client_on_close(this: __ntsc_net_Socket): void {
  const socket = this;
  const req = socket._httpMessage as __ntsc_http_ClientRequest | null;
  if (req === null) return;
  const parser = socket.parser as __ntsc_http_Parser | null;
  const res = req.res;
  req.destroyed = true;
  if (res !== null) {
    // Closed before 'end'.
    if (!res.complete) res.destroy(__ntsc_http_conn_reset("aborted"));
    req._closed = true;
    req.emit("close");
    if (!res.aborted && __ntsc_stream_is_readable(res)) res.push(null);
  } else {
    if (!socket._hadError) {
      // The error came before any response: it belongs to the request.
      socket._hadError = true;
      req.emit("error", __ntsc_http_conn_reset("socket hang up"));
    }
    req._closed = true;
    req.emit("close");
  }
  req.outputData = [];
  if (parser !== null) {
    parser.finish();
    __ntsc_http_free_parser(req, socket);
  }
}

function __ntsc_http_client_on_error(this: __ntsc_net_Socket, error: unknown): void {
  const socket = this;
  const req = socket._httpMessage as __ntsc_http_ClientRequest | null;
  if (req !== null) {
    socket._hadError = true;
    req.emit("error", error);
  }
  const parser = socket.parser as __ntsc_http_Parser | null;
  if (parser !== null) {
    parser.finish();
    __ntsc_http_free_parser(req, socket);
  }
  socket.removeListener("data", __ntsc_http_client_on_data);
  socket.removeListener("end", __ntsc_http_client_on_end);
  socket.destroy();
}

function __ntsc_http_client_on_end(this: __ntsc_net_Socket): void {
  const socket = this;
  const req = socket._httpMessage as __ntsc_http_ClientRequest | null;
  const parser = socket.parser as __ntsc_http_Parser | null;
  if (req !== null && req.res === null && !socket._hadError) {
    // Ended before a response.
    socket._hadError = true;
    req.emit("error", __ntsc_http_conn_reset("socket hang up"));
  }
  if (parser !== null) {
    parser.finish();
    __ntsc_http_free_parser(req, socket);
  }
  socket.destroy();
}

function __ntsc_http_client_on_data(this: __ntsc_net_Socket, chunk: unknown): void {
  const socket = this;
  const req = socket._httpMessage as __ntsc_http_ClientRequest | null;
  const parser = socket.parser as __ntsc_http_Parser | null;
  if (req === null || parser === null) return;
  // Annotated: native:buffer's raw functions are untyped from this runtime (a `.slice` on them was a dynamic read).
  const bytes: string = typeof chunk === "string" ? chunk : __ntsc_buffer_byte_string(chunk as Uint8Array);
  const used = parser.execute(bytes);
  if (used < 0) {
    const error = __ntsc_http_parse_error(parser.errorCode, parser.errorReason, parser.errorBytes, chunk);
    __ntsc_http_free_parser(req, socket);
    socket.removeListener("data", __ntsc_http_client_on_data);
    socket.removeListener("end", __ntsc_http_client_on_end);
    socket.destroy();
    socket._hadError = true;
    req.emit("error", error);
    return;
  }
  const res = req.__ntsc_response_current;
  if (parser.upgraded && res !== null && res.upgrade === true) {
    req.res = res;
    socket.removeListener("data", __ntsc_http_client_on_data);
    socket.removeListener("end", __ntsc_http_client_on_end);
    socket.removeListener("drain", __ntsc_http_on_drain);
    if (req.timeoutCb !== null) socket.removeListener("timeout", __ntsc_http_emit_request_timeout);
    socket.removeListener("timeout", __ntsc_http_response_on_timeout);
    __ntsc_http_free_parser(req, socket);
    const head = __ntsc_buffer_from_byte_string(bytes.byteSlice(used));
    const eventName = req.method === "CONNECT" ? "connect" : "upgrade";
    if (req.listenerCount(eventName) > 0) {
      req.upgradeOrConnect = true;
      socket.emit("agentRemove");
      socket.removeListener("close", __ntsc_http_client_on_close);
      socket.removeListener("error", __ntsc_http_client_on_error);
      socket._httpMessage = null;
      socket._readableState.flowing = null;
      req.emit(eventName, res, socket, head);
      req.destroyed = true;
      req._closed = true;
      req.emit("close");
    } else {
      socket.destroy();
    }
  } else if (res !== null && res.complete && !__ntsc_http_status_is_informational(res.statusCode ?? 0)) {
    socket.removeListener("data", __ntsc_http_client_on_data);
    socket.removeListener("end", __ntsc_http_client_on_end);
    socket.removeListener("drain", __ntsc_http_on_drain);
    __ntsc_http_free_parser(req, socket);
  }
}

/** Node's parserOnIncomingClient. */
function __ntsc_http_parser_on_incoming_client(req: __ntsc_http_ClientRequest, socket: __ntsc_net_Socket, parser: __ntsc_http_Parser): number {
  const res = new __ntsc_http_IncomingMessage(socket);
  res.httpVersionMajor = parser.versionMajor;
  res.httpVersionMinor = parser.versionMinor;
  res.httpVersion = parser.versionMajor + "." + parser.versionMinor;
  res.joinDuplicateHeaders = req.joinDuplicateHeaders === true;
  res.upgrade = parser.upgrade;
  let count = parser.headers.length;
  if (typeof req.maxHeadersCount === "number" && req.maxHeadersCount > 0 && count > req.maxHeadersCount * 2) count = req.maxHeadersCount * 2;
  res._addHeaderLines(parser.headers, count);
  res.statusCode = parser.statusCode;
  res.statusMessage = __ntsc_http_latin1_decode(parser.statusMessage);
  req.__ntsc_response_current = res;
  if (req.res !== null) {
    // A second response: the server is broken.
    socket.destroy();
    return 0;
  }
  req.res = res;
  if (res.upgrade === true) return 2;
  if (req.method === "CONNECT") {
    res.upgrade = true;
    return 2;
  }
  const status = res.statusCode ?? 0;
  if (__ntsc_http_status_is_informational(status)) {
    req.res = null;
    if (status === 100) req.emit("continue");
    req.emit("information", {
      statusCode: res.statusCode,
      statusMessage: res.statusMessage,
      httpVersion: res.httpVersion,
      httpVersionMajor: res.httpVersionMajor,
      httpVersionMinor: res.httpVersionMinor,
      headers: res.headers,
      rawHeaders: res.rawHeaders,
    });
    return 1;
  }
  if (req.shouldKeepAlive && !parser.shouldKeepAlive && !req.upgradeOrConnect) {
    // The server has to answer keep-alive for the connection to stay.
    req.shouldKeepAlive = false;
  }
  res.req = req;
  res.on("end", (): void => {
    __ntsc_http_response_on_end(req);
  });
  req.on("finish", (): void => {
    if (req.shouldKeepAlive && req._ended) __ntsc_http_response_keep_alive(req);
  });
  socket.on("timeout", __ntsc_http_response_on_timeout);
  // Without a 'response' listener nobody reads the body: drain it.
  if (req.aborted || !req.emit("response", res)) res._dump();
  if (req.method === "HEAD") return 1;
  if (status === 304) {
    res.complete = true;
    return 1;
  }
  return 0;
}

function __ntsc_http_response_on_timeout(this: __ntsc_net_Socket): void {
  const req = this._httpMessage as __ntsc_http_ClientRequest | null;
  if (req === null) return;
  const res = req.res;
  if (res === null) return;
  res.emit("timeout");
}

function __ntsc_http_response_on_end(req: __ntsc_http_ClientRequest): void {
  const socket = req.socket;
  if (socket !== null) {
    if (req.timeoutCb !== null) socket.removeListener("timeout", __ntsc_http_emit_request_timeout);
    socket.removeListener("timeout", __ntsc_http_response_on_timeout);
  }
  req._ended = true;
  if (!req.shouldKeepAlive) {
    if (socket !== null && __ntsc_stream_is_writable(socket)) {
      // Node: a createConnection stream (duplexPair) has no destroySoon; end it instead.
      if (typeof __ntsc_http_get(socket, "destroySoon") === "function") socket.destroySoon();
      else socket.end();
    }
  } else if (req.writableFinished && !(req.res !== null && req.res.aborted)) {
    __ntsc_http_response_keep_alive(req);
  }
}

/** Node's responseKeepAlive: the socket goes back to the agent after this tick. */
function __ntsc_http_response_keep_alive(req: __ntsc_http_ClientRequest): void {
  const socket = req.socket!;
  if (req.timeoutCb !== null) {
    socket.setTimeout(0);
    socket.removeListener("timeout", __ntsc_http_emit_request_timeout);
    req.timeoutCb = null;
  }
  socket.removeListener("close", __ntsc_http_client_on_close);
  socket.removeListener("error", __ntsc_http_client_on_error);
  socket.removeListener("data", __ntsc_http_client_on_data);
  socket.removeListener("end", __ntsc_http_client_on_end);
  __ntsc_http_later((): void => {
    req._closed = true;
    req.emit("close");
    if (req.socket !== null) req.socket.emit("free");
  }, []);
  req.destroyed = true;
  if (req.res !== null) req.res.socket = null;
}

export function __ntsc_http_request(url: unknown, options?: unknown, callback?: unknown): __ntsc_http_ClientRequest {
  return new __ntsc_http_ClientRequest(url, options, callback);
}

export function __ntsc_http_get_request(url: unknown, options?: unknown, callback?: unknown): __ntsc_http_ClientRequest {
  const req = __ntsc_http_request(url, options, callback);
  req.end();
  return req;
}
