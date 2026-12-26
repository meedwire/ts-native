/**
 * native:http2 — Node's http2 module: sessions and streams (session.ts, after
 * Node's internal/http2/core) over an HTTP/2 engine in TS (core/engine.ts,
 * what nghttp2 does), the servers (on native:net's and native:tls's), connect,
 * settings packing and the constants. Top-level names carry the __ntsc_http2_
 * prefix (runtime names are global) and are exported as Node's.
 */
import { __ntsc_net_Server, __ntsc_net_Socket, __ntsc_net_connect, __ntsc_net_isIP } from "native:net";
import { __ntsc_tls_Server, __ntsc_tls_connect } from "native:tls";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_http_connection_listener } from "native:http";
import { __NtscHttp2Http1Server } from "./http1.ts";
import { __ntsc_json_object_keys_api } from "native:ts";
import { setTimeout as __ntsc_http2_server_set_timeout, clearTimeout as __ntsc_http2_server_clear_timeout } from "native:timers";
import { __ntsc_errors_invalid_arg_type } from "native:errors";
import { __ntsc_http2_constants } from "./constants.ts";
import {
  __ntsc_http2_ClientHttp2Session,
  __ntsc_http2_ClientHttp2Stream,
  __ntsc_http2_Http2Session,
  __ntsc_http2_Http2Stream,
  __ntsc_http2_ServerHttp2Session,
  __ntsc_http2_ServerHttp2Stream,
} from "./session.ts";
import type { __NtscHttp2Listener } from "./session.ts";
import {
  __NTSC_HTTP2_MAX_ADDITIONAL_SETTINGS,
  __ntsc_http2_assert_array,
  __ntsc_http2_assert_object,
  __ntsc_http2_copy_headers,
  __ntsc_http2_error,
  __ntsc_http2_get,
  __ntsc_http2_getDefaultSettings,
  __ntsc_http2_getPackedSettings,
  __ntsc_http2_getUnpackedSettings,
  __ntsc_http2_set,
  __ntsc_http2_validate_settings,
} from "./util.ts";
import type { __NtscHttp2Headers } from "./util.ts";
import { __ntsc_http2_Http2ServerRequest, __ntsc_http2_Http2ServerResponse, __ntsc_http2_on_server_stream } from "./compat.ts";

/** initializeOptions: a copy, the settings copied, the limits checked. */
function __ntsc_http2_initialize_options(optionsParam: unknown): __NtscHttp2Headers {
  __ntsc_http2_assert_object(optionsParam, "options");
  const options = __ntsc_http2_copy_headers(optionsParam);
  __ntsc_http2_assert_object(options["settings"], "options.settings");
  options["settings"] = __ntsc_http2_copy_headers(options["settings"]);
  __ntsc_http2_assert_array(options["remoteCustomSettings"], "options.remoteCustomSettings");
  const remote = options["remoteCustomSettings"];
  if (remote !== undefined && remote !== null) {
    if ((remote as unknown[]).length > __NTSC_HTTP2_MAX_ADDITIONAL_SETTINGS) {
      throw __ntsc_http2_error("ERR_HTTP2_TOO_MANY_CUSTOM_SETTINGS", "Number of custom settings exceeds MAX_ADDITIONAL_SETTINGS");
    }
  }
  __ntsc_http2_validate_uint32(options["maxSessionInvalidFrames"], "maxSessionInvalidFrames");
  __ntsc_http2_validate_uint32(options["maxSessionRejectedStreams"], "maxSessionRejectedStreams");
  if (options["unknownProtocolTimeout"] !== undefined) __ntsc_http2_validate_uint32(options["unknownProtocolTimeout"], "unknownProtocolTimeout");
  else options["unknownProtocolTimeout"] = 10000;
  if (options["Http2ServerRequest"] === undefined) options["Http2ServerRequest"] = __ntsc_http2_Http2ServerRequest;
  if (options["Http2ServerResponse"] === undefined) options["Http2ServerResponse"] = __ntsc_http2_Http2ServerResponse;
  return options;
}

function __ntsc_http2_validate_uint32(value: unknown, name: string): void {
  if (value === undefined) return;
  if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type(name, "of type number", value);
  if (Math.floor(value) !== value || value < 0 || value > 4294967295) {
    const error = new RangeError("The value of \"" + name + "\" is out of range. It must be >= 0 && <= 4294967295. Received " + value);
    __ntsc_http2_set(error, "code", "ERR_OUT_OF_RANGE");
    throw error;
  }
}

function __ntsc_http2_initialize_tls_options(optionsParam: unknown, servername?: string): __NtscHttp2Headers {
  const options = __ntsc_http2_initialize_options(optionsParam);
  if (options["ALPNCallback"] === undefined || options["ALPNCallback"] === null) {
    const protocols: string[] = ["h2"];
    if (options["allowHTTP1"] === true) protocols.push("http/1.1");
    options["ALPNProtocols"] = protocols;
  }
  if (servername !== undefined && (options["servername"] === undefined || options["servername"] === "")) options["servername"] = servername;
  return options;
}

/** Node's connectionListener: the server session of an accepted (or TLS) socket. */
function __ntsc_http2_connection_listener(server: __ntsc_net_Server, options: __NtscHttp2Headers, socket: __ntsc_net_Socket, http1: __NtscHttp2Http1Server | null): void {
  const alpn = __ntsc_http2_get(socket, "alpnProtocol");
  if (alpn === false || alpn === "http/1.1") {
    if (http1 !== null) {
      const timeout = __ntsc_http2_get(server, "timeout");
      http1.timeout = typeof timeout === "number" ? timeout : 0;
      __ntsc_http_connection_listener(http1, socket);
      socket.server = server;
      return;
    }
    if (!server.emit("unknownProtocol", socket)) {
      const timer = __ntsc_http2_server_set_timeout((): void => {
        if (!socket.destroyed) socket.destroy();
      }, options["unknownProtocolTimeout"] as number);
      timer.unref();
      socket.once("close", (): void => { __ntsc_http2_server_clear_timeout(timer); });
      socket.end("HTTP/1.0 403 Forbidden\r\n" +
        "Content-Type: text/plain\r\n\r\n" +
        "Missing ALPN Protocol, expected `h2` to be available.\n" +
        "If this is a HTTP request: The server was not " +
        "configured with the `allowHTTP1` option or a " +
        "listener for the `unknownProtocol` event.\n");
    }
    return;
  }
  const session = new __ntsc_http2_ServerHttp2Session(options, socket, server);
  session.on("stream", (stream: unknown, headers: unknown, flags: unknown, rawHeaders: unknown): void => {
    server.emit("stream", stream, headers, flags, rawHeaders);
  });
  session.on("error", (error: unknown): void => {
    server.emit("sessionError", error, session);
  });
  session.on("priority", (stream: unknown, parent: unknown, weight: unknown, exclusive: unknown): void => {
    server.emit("priority", stream, parent, weight, exclusive);
  });
  const timeout = __ntsc_http2_get(server, "timeout");
  if (typeof timeout === "number" && timeout > 0) {
    session.setTimeout(timeout, (): void => {
      if (session.destroyed || session.closed) return;
      if (!server.emit("timeout", session)) session.destroy();
    });
  }
  __ntsc_http2_set(socket, "__ntsc_http2_server", server);
  server.emit("session", session);
}

/** setupCompat: the first 'request' listener turns streams into request/response pairs. */
function __ntsc_http2_setup_compat(server: __ntsc_net_Server, options: __NtscHttp2Headers): void {
  let done = false;
  server.on("newListener", (event: unknown): void => {
    if (done || event !== "request") return;
    done = true;
    server.on("stream", (stream: unknown, headers: unknown, flags: unknown, rawHeaders: unknown): void => {
      __ntsc_http2_on_server_stream(server, options, stream as __ntsc_http2_ServerHttp2Stream, headers as __NtscHttp2Headers, flags as number, rawHeaders as string[]);
    });
  });
}

export class __ntsc_http2_Http2Server extends __ntsc_net_Server {
  __ntsc_options: __NtscHttp2Headers;
  timeout: number;

  constructor(optionsParam: unknown, requestListener?: unknown) {
    const options = __ntsc_http2_initialize_options(optionsParam);
    super(options);
    this.__ntsc_options = options;
    this.timeout = 0;
    this.on("connection", (socket: unknown): void => {
      __ntsc_http2_connection_listener(this, this.__ntsc_options, socket as __ntsc_net_Socket, null);
    });
    __ntsc_http2_setup_compat(this, options);
    if (typeof requestListener === "function") this.on("request", requestListener as __NtscHttp2Listener);
  }

  setTimeout(msecs: number, callback?: unknown): this {
    this.timeout = msecs;
    if (callback !== undefined) {
      if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
      this.on("timeout", callback as __NtscHttp2Listener);
    }
    return this;
  }

  updateSettings(settings: unknown): void {
    __ntsc_http2_assert_object(settings, "settings");
    __ntsc_http2_validate_settings(settings);
    const merged = __ntsc_http2_copy_headers(this.__ntsc_options["settings"]);
    const keys = __ntsc_json_object_keys_api(settings);
    let index = 0;
    while (index < keys.length) {
      merged[keys[index]!] = __ntsc_http2_get(settings, keys[index]!);
      index += 1;
    }
    this.__ntsc_options["settings"] = merged;
  }
}

export class __ntsc_http2_Http2SecureServer extends __ntsc_tls_Server {
  __ntsc_options: __NtscHttp2Headers;
  timeout: number;
  __ntsc_http1: __NtscHttp2Http1Server | null = null;

  constructor(optionsParam: unknown, requestListener?: unknown) {
    const options = __ntsc_http2_initialize_tls_options(optionsParam);
    super(options);
    this.__ntsc_options = options;
    this.timeout = 0;
    if (options["allowHTTP1"] === true) {
      const http1 = new __NtscHttp2Http1Server();
      http1.owner = this;
      this.__ntsc_http1 = http1;
      this.on("listening", (): void => { http1.__ntsc_start_checking(); });
    }
    this.on("secureConnection", (socket: unknown): void => {
      __ntsc_http2_connection_listener(this, this.__ntsc_options, socket as __ntsc_net_Socket, this.__ntsc_http1);
    });
    __ntsc_http2_setup_compat(this, options);
    if (typeof requestListener === "function") this.on("request", requestListener as __NtscHttp2Listener);
    this.on("tlsClientError", (error: unknown, socket: unknown): void => {
      if (!this.emit("clientError", error, socket)) (socket as __ntsc_net_Socket).destroy(error);
    });
  }

  close(callback?: (error?: unknown) => void): this {
    if (this.__ntsc_http1 !== null) this.__ntsc_http1.__ntsc_pre_close();
    super.close(callback);
    return this;
  }

  closeIdleConnections(): void {
    if (this.__ntsc_http1 !== null) this.__ntsc_http1.closeIdleConnections();
  }

  setTimeout(msecs: number, callback?: unknown): this {
    this.timeout = msecs;
    if (callback !== undefined) {
      if (typeof callback !== "function") throw __ntsc_errors_invalid_arg_type("callback", "of type function", callback);
      this.on("timeout", callback as __NtscHttp2Listener);
    }
    return this;
  }

  updateSettings(settings: unknown): void {
    __ntsc_http2_assert_object(settings, "settings");
    __ntsc_http2_validate_settings(settings);
    const merged = __ntsc_http2_copy_headers(this.__ntsc_options["settings"]);
    const keys = __ntsc_json_object_keys_api(settings);
    let index = 0;
    while (index < keys.length) {
      merged[keys[index]!] = __ntsc_http2_get(settings, keys[index]!);
      index += 1;
    }
    this.__ntsc_options["settings"] = merged;
  }
}

/** http2.connect(authority, options, listener). */
function __ntsc_http2_connect(authorityParam: unknown, optionsParam?: unknown, listenerParam?: unknown): __ntsc_http2_ClientHttp2Session {
  let options: unknown = optionsParam;
  let listener: unknown = listenerParam;
  if (typeof options === "function") {
    listener = options;
    options = undefined;
  }
  __ntsc_http2_assert_object(options, "options");
  const opts = __ntsc_http2_copy_headers(options);
  __ntsc_http2_assert_array(opts["remoteCustomSettings"], "options.remoteCustomSettings");
  const remote = opts["remoteCustomSettings"];
  if (remote !== undefined && remote !== null && (remote as unknown[]).length > __NTSC_HTTP2_MAX_ADDITIONAL_SETTINGS) {
    throw __ntsc_http2_error("ERR_HTTP2_TOO_MANY_CUSTOM_SETTINGS", "Number of custom settings exceeds MAX_ADDITIONAL_SETTINGS");
  }
  let authority: unknown = authorityParam;
  if (typeof authority === "string") authority = new __ntsc_url_URL(authority);
  __ntsc_http2_assert_object(authority, "authority", "string,Object,URL");
  const authorityProtocol = __ntsc_http2_get(authority, "protocol");
  const protocol = typeof authorityProtocol === "string" && authorityProtocol.byteLength > 0 ? authorityProtocol
    : typeof opts["protocol"] === "string" && (opts["protocol"] as string).byteLength > 0 ? opts["protocol"] as string : "https:";
  const authorityPort = __ntsc_http2_get(authority, "port");
  const port = "" + (authorityPort !== "" && authorityPort !== undefined && authorityPort !== null ? authorityPort : (authorityProtocol === "http:" ? 80 : 443));
  let host = "localhost";
  const hostname = __ntsc_http2_get(authority, "hostname");
  const authorityHost = __ntsc_http2_get(authority, "host");
  if (typeof hostname === "string" && hostname.byteLength > 0) {
    host = hostname;
    if (host.byteSlice(0, 1) === "[") host = host.byteSlice(1, -1);
  } else if (typeof authorityHost === "string" && authorityHost.byteLength > 0) {
    host = authorityHost;
  }
  let socket: __ntsc_net_Socket;
  const createConnection = opts["createConnection"];
  if (typeof createConnection === "function") {
    socket = (createConnection as (authority: unknown, options: unknown) => __ntsc_net_Socket)(authority, opts);
  } else if (protocol === "http:") {
    const connectOptions = __ntsc_http2_copy_headers(opts);
    connectOptions["port"] = port;
    connectOptions["host"] = host;
    const keys = __ntsc_json_object_keys_api(opts);
    let index = 0;
    while (index < keys.length) {
      const key = keys[index]!;
      index += 1;
      if (key === "port" || key === "host") connectOptions[key] = opts[key];
    }
    socket = __ntsc_net_connect(connectOptions);
  } else if (protocol === "https:") {
    socket = __ntsc_tls_connect(port, host, __ntsc_http2_initialize_tls_options(opts, __ntsc_net_isIP(host) !== 0 ? undefined : host));
  } else {
    throw __ntsc_http2_error("ERR_HTTP2_UNSUPPORTED_PROTOCOL", "protocol \"" + protocol + "\" is unsupported.");
  }
  const session = new __ntsc_http2_ClientHttp2Session(opts, socket);
  const servername = opts["servername"];
  session.__ntsc_authority = (typeof servername === "string" && servername.byteLength > 0 ? servername : host) + ":" + port;
  session.__ntsc_protocol = protocol;
  if (typeof listener === "function") session.once("connect", listener as __NtscHttp2Listener);
  return session;
}

function __ntsc_http2_createServer(optionsParam?: unknown, handler?: unknown): __ntsc_http2_Http2Server {
  if (typeof optionsParam === "function") return new __ntsc_http2_Http2Server({}, optionsParam);
  return new __ntsc_http2_Http2Server(optionsParam, handler);
}

function __ntsc_http2_createSecureServer(optionsParam?: unknown, handler?: unknown): __ntsc_http2_Http2SecureServer {
  return new __ntsc_http2_Http2SecureServer(optionsParam, handler);
}

/** performServerHandshake: a server session on an already connected socket. */
function __ntsc_http2_performServerHandshake(socket: __ntsc_net_Socket, options?: unknown): __ntsc_http2_ServerHttp2Session {
  return new __ntsc_http2_ServerHttp2Session(__ntsc_http2_initialize_options(options === undefined ? {} : options), socket, undefined);
}

/** http2.sensitiveHeaders: the key that names the never-indexed headers of a header object or raw list. */
const __ntsc_http2_sensitiveHeaders = "__ntsc_sensitive";

const __ntsc_http2 = {
  connect: __ntsc_http2_connect,
  constants: __ntsc_http2_constants,
  createServer: __ntsc_http2_createServer,
  createSecureServer: __ntsc_http2_createSecureServer,
  getDefaultSettings: __ntsc_http2_getDefaultSettings,
  getPackedSettings: __ntsc_http2_getPackedSettings,
  getUnpackedSettings: __ntsc_http2_getUnpackedSettings,
  performServerHandshake: __ntsc_http2_performServerHandshake,
  sensitiveHeaders: __ntsc_http2_sensitiveHeaders,
  Http2Session: __ntsc_http2_Http2Session,
  Http2Stream: __ntsc_http2_Http2Stream,
  ServerHttp2Session: __ntsc_http2_ServerHttp2Session,
  Http2ServerRequest: __ntsc_http2_Http2ServerRequest,
  Http2ServerResponse: __ntsc_http2_Http2ServerResponse,
};

export {
  __ntsc_http2_connect as connect,
  __ntsc_http2_constants as constants,
  __ntsc_http2_createServer as createServer,
  __ntsc_http2_createSecureServer as createSecureServer,
  __ntsc_http2_getDefaultSettings as getDefaultSettings,
  __ntsc_http2_getPackedSettings as getPackedSettings,
  __ntsc_http2_getUnpackedSettings as getUnpackedSettings,
  __ntsc_http2_performServerHandshake as performServerHandshake,
  __ntsc_http2_sensitiveHeaders as sensitiveHeaders,
  __ntsc_http2_Http2Session as Http2Session,
  __ntsc_http2_Http2Stream as Http2Stream,
  __ntsc_http2_ServerHttp2Session as ServerHttp2Session,
  __ntsc_http2_Http2ServerRequest as Http2ServerRequest,
  __ntsc_http2_Http2ServerResponse as Http2ServerResponse,
  __ntsc_http2_ClientHttp2Session,
  __ntsc_http2_ClientHttp2Stream,
  __ntsc_http2_Http2Server,
  __ntsc_http2_Http2SecureServer,
};
export default __ntsc_http2;
