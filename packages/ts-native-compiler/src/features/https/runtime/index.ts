/**
 * native:https runtime: Node's lib/https.js over native:http and native:tls.
 * The Agent is an http.Agent whose sockets come from tls.connect (port 443,
 * 'https:', a pool key with the TLS options); the Server is an http.Server whose
 * TCP connections are wrapped in TLS, HTTP being served on 'secureConnection'
 * (default ALPN ['http/1.1']); request/get are http's ClientRequest with the
 * https globalAgent as the default agent. Top-level names carry the
 * __ntsc_https_ prefix.
 */
import { __ntsc_http_Agent, __ntsc_http_ClientRequest, __ntsc_http_Server, __ntsc_http_connection_listener, __ntsc_http_copy_options, __ntsc_http_type_error } from "native:http";
import { __ntsc_buffer_Buffer } from "native:buffer";
import { __ntsc_net_Socket } from "native:net";
import { __ntsc_tls_ServerContext, __ntsc_tls_TLSSocket, __ntsc_tls_connect, __ntsc_tls_convertALPNProtocols } from "native:tls";
import { __ntsc_url_URL, __ntsc_url_urlToHttpOptions } from "native:url";
import { __ntsc_json_plain_get_property_api } from "native:ts";
import { __ntsc_json_stringify_api } from "native:json";

type __NtscHttpsListener = (...args: unknown[]) => void;

function __ntsc_https_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

/** Node's `name += value` for an option that is present (truthy). */
function __ntsc_https_name_part(options: unknown, key: string): string {
  const value = __ntsc_https_option(options, key);
  return value ? "" + value : "";
}

class __ntsc_https_Agent extends __ntsc_http_Agent {
  maxCachedSessions: number;
  _sessionCache: { map: Record<string, unknown>; list: string[] };

  constructor(optionsArg?: unknown) {
    const options = __ntsc_http_copy_options(optionsArg);
    if (options["defaultPort"] === undefined || options["defaultPort"] === null) options["defaultPort"] = 443;
    if (options["protocol"] === undefined || options["protocol"] === null) options["protocol"] = "https:";
    super(options);
    const cached = this.options["maxCachedSessions"];
    this.maxCachedSessions = typeof cached === "number" ? cached : 100;
    this._sessionCache = { map: {}, list: [] };
  }

  __ntsc_new_agent(): __ntsc_http_Agent {
    return new __ntsc_https_Agent();
  }

  /** Node's https createConnection(port, host, options): tls.connect; no session resumption here. */
  createConnection(first: unknown, second?: unknown, third?: unknown): __ntsc_net_Socket {
    let options: Record<string, unknown> = {};
    if (first !== null && typeof first === "object") options = __ntsc_http_copy_options(first);
    else if (second !== null && typeof second === "object") options = __ntsc_http_copy_options(second);
    else if (third !== null && typeof third === "object") options = __ntsc_http_copy_options(third);
    if (typeof first === "number") options["port"] = first;
    if (typeof second === "string") options["host"] = second;
    return __ntsc_tls_connect(options);
  }

  /** Node's https getName: http's name, then every TLS option that changes the connection. */
  getName(options?: unknown): string {
    let name = super.getName(options);
    name += ":" + __ntsc_https_name_part(options, "ca");
    name += ":" + __ntsc_https_name_part(options, "cert");
    name += ":" + __ntsc_https_name_part(options, "clientCertEngine");
    name += ":" + __ntsc_https_name_part(options, "ciphers");
    name += ":" + __ntsc_https_name_part(options, "key");
    name += ":" + __ntsc_https_name_part(options, "pfx");
    const reject = __ntsc_https_option(options, "rejectUnauthorized");
    name += ":" + (reject !== undefined ? "" + reject : "");
    const servername = __ntsc_https_option(options, "servername");
    name += ":" + (servername && servername !== __ntsc_https_option(options, "host") ? "" + servername : "");
    name += ":" + __ntsc_https_name_part(options, "minVersion");
    name += ":" + __ntsc_https_name_part(options, "maxVersion");
    name += ":" + __ntsc_https_name_part(options, "secureProtocol");
    name += ":" + __ntsc_https_name_part(options, "crl");
    const honor = __ntsc_https_option(options, "honorCipherOrder");
    name += ":" + (honor !== undefined ? "" + honor : "");
    name += ":" + __ntsc_https_name_part(options, "ecdhCurve");
    name += ":" + __ntsc_https_name_part(options, "dhparam");
    const secureOptions = __ntsc_https_option(options, "secureOptions");
    name += ":" + (secureOptions !== undefined ? "" + secureOptions : "");
    name += ":" + __ntsc_https_name_part(options, "sessionIdContext");
    const sigalgs = __ntsc_https_option(options, "sigalgs");
    name += ":" + (sigalgs ? "" + __ntsc_json_stringify_api(sigalgs) : "");
    name += ":" + __ntsc_https_name_part(options, "privateKeyIdentifier");
    name += ":" + __ntsc_https_name_part(options, "privateKeyEngine");
    return name;
  }
}

class __ntsc_https_Server extends __ntsc_http_Server {
  __ntsc_context: __ntsc_tls_ServerContext;
  /** Node's tls.Server[kSetOptions]: the ALPN wire list (default http/1.1), undefined when ALPNCallback chooses. */
  ALPNProtocols: __ntsc_buffer_Buffer | undefined;
  ALPNCallback: unknown;

  constructor(optionsOrListener?: unknown, requestListener?: __NtscHttpsListener) {
    let options: unknown = optionsOrListener;
    let listener = requestListener;
    if (typeof optionsOrListener === "function") {
      listener = optionsOrListener as __NtscHttpsListener;
      options = {};
    } else if (optionsOrListener === null || optionsOrListener === undefined) {
      options = {};
    }
    // Node's kSetOptions: the callback replaces ALPNProtocols, so both together are ambiguous.
    const protocols = __ntsc_https_option(options, "ALPNProtocols");
    const callback = __ntsc_https_option(options, "ALPNCallback");
    if (callback && protocols) throw __ntsc_http_type_error("ERR_TLS_ALPN_CALLBACK_WITH_PROTOCOLS", "The ALPNCallback and ALPNProtocols TLS options are mutually exclusive");
    super(options, listener);
    // Node: ALPN 'http/1.1' unless the caller set ALPNProtocols (or ALPNCallback).
    const wire: { ALPNProtocols?: __ntsc_buffer_Buffer } = {};
    if (protocols || !callback) __ntsc_tls_convertALPNProtocols(protocols || ["http/1.1"], wire);
    this.ALPNProtocols = wire.ALPNProtocols;
    this.ALPNCallback = callback || undefined;
    this.__ntsc_context = new __ntsc_tls_ServerContext(options, protocols || callback ? protocols : ["http/1.1"]);
    this.on("secureConnection", (socket: unknown): void => {
      __ntsc_http_connection_listener(this, socket as __ntsc_tls_TLSSocket);
    });
    this.on("tlsClientError", (error: unknown, connection: unknown): void => {
      if (!this.emit("clientError", error, connection)) (connection as __ntsc_net_Socket).destroy(error);
    });
  }

  __ntsc_on_connection(socket: __ntsc_net_Socket): void {
    this.__ntsc_context.wrap(this, socket);
  }
}

function __ntsc_https_createServer(optionsOrListener?: unknown, listener?: __NtscHttpsListener): __ntsc_https_Server {
  return new __ntsc_https_Server(optionsOrListener, listener);
}

const __ntsc_https_globalAgent = new __ntsc_https_Agent({ keepAlive: true, scheduling: "lifo", timeout: 5000 });

const __ntsc_https_state: { module: unknown } = { module: null };

/** `https.globalAgent` as the program left it (tests assign a new Agent). */
function __ntsc_https_current_global_agent(): __ntsc_http_Agent {
  const module = __ntsc_https_state.module;
  if (module !== null) {
    const agent = __ntsc_https_option(module, "globalAgent");
    if (agent instanceof __ntsc_http_Agent) return agent;
  }
  return __ntsc_https_globalAgent;
}

/** Node's https.request(url?, options?, cb?): http's ClientRequest with the https default agent. */
function __ntsc_https_request(...args: unknown[]): __ntsc_http_ClientRequest {
  let options: Record<string, unknown> = {};
  let index = 0;
  const first = args.length > 0 ? args[0] : undefined;
  if (typeof first === "string") {
    options = __ntsc_http_copy_options(__ntsc_url_urlToHttpOptions(new __ntsc_url_URL(first)));
    index = 1;
  } else if (first instanceof __ntsc_url_URL) {
    options = __ntsc_http_copy_options(__ntsc_url_urlToHttpOptions(first));
    index = 1;
  }
  const next = index < args.length ? args[index] : undefined;
  if (next && typeof next !== "function") {
    options = __ntsc_http_copy_options(next, options);
    index += 1;
  }
  options["_defaultAgent"] = __ntsc_https_current_global_agent();
  const callback = index < args.length ? args[index] : undefined;
  return callback !== undefined ? new __ntsc_http_ClientRequest(options, callback) : new __ntsc_http_ClientRequest(options);
}

function __ntsc_https_get(input?: unknown, options?: unknown, callback?: unknown): __ntsc_http_ClientRequest {
  const req = __ntsc_https_request(input, options, callback);
  req.end();
  return req;
}

const __ntsc_https = {
  Agent: __ntsc_https_Agent,
  Server: __ntsc_https_Server,
  createServer: __ntsc_https_createServer,
  get: __ntsc_https_get,
  globalAgent: __ntsc_https_globalAgent,
  request: __ntsc_https_request,
};
__ntsc_https_state.module = __ntsc_https;

export {
  __ntsc_https_Agent as Agent,
  __ntsc_https_Server as Server,
  __ntsc_https_createServer as createServer,
  __ntsc_https_get as get,
  __ntsc_https_globalAgent as globalAgent,
  __ntsc_https_request as request,
};
export default __ntsc_https;
