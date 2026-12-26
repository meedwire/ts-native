/**
 * Agent (Node's _http_agent): the pool of client sockets per origin
 * (`host:port:localAddress`), keep-alive reuse with lifo/fifo scheduling,
 * maxSockets/maxFreeSockets/maxTotalSockets, queued requests, the server's
 * `Keep-Alive: timeout=` hint and the 'free' protocol between ClientRequest
 * and the pool.
 */
import { __ntsc_array_push_native, __ntsc_json_object_keys_api } from "native:ts";
import { EventEmitter } from "native:events";
import { __ntsc_net_Socket, __ntsc_net_connect, __ntsc_net_isIP } from "native:net";
import { __ntsc_stream_is_writable } from "native:stream";
import { __ntsc_http_get, __ntsc_http_remove_item, __ntsc_http_type_error } from "./common.ts";
import type { __NtscHttpListener } from "./common.ts";
import { __ntsc_errors_received } from "native:errors";

/** What the agent needs from a request (ClientRequest implements it). */
export interface __NtscHttpAgentRequest {
  onSocket(socket: __ntsc_net_Socket | null, error?: unknown): void;
  getHeader(name: string): unknown;
  reusedSocket: boolean;
  timeout: number | undefined;
  __ntsc_request_options: Record<string, unknown> | null;
}

/**
 * `map` without `key` (a new object): a key deleted from the pools must also
 * leave Object.keys, and properties added to an object cannot be deleted yet
 * (KNOWN_ISSUES §80).
 */
export function __ntsc_http_without<T>(map: Record<string, T>, key: string): Record<string, T> {
  const out: Record<string, T> = {};
  const keys = __ntsc_json_object_keys_api(map);
  let index = 0;
  while (index < keys.length) {
    if (keys[index] !== key) out[keys[index]!] = map[keys[index]!]!;
    index += 1;
  }
  return out;
}

/** A copy of an options object (own keys, by name). */
export function __ntsc_http_copy_options(source: unknown, into?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = into ?? {};
  if (source === null || source === undefined || typeof source !== "object") return out;
  const keys = __ntsc_json_object_keys_api(source);
  let index = 0;
  while (index < keys.length) {
    out[keys[index]!] = __ntsc_http_get(source, keys[index]!);
    index += 1;
  }
  return out;
}

/** Node's calculateServerName: the Host header (without port and brackets) or the host; never an IP. */
function __ntsc_http_server_name(options: Record<string, unknown>, req: __NtscHttpAgentRequest): string {
  let servername = options["host"] === undefined || options["host"] === null ? "" : "" + options["host"];
  const hostHeader = req.getHeader("host");
  if (hostHeader !== undefined && hostHeader !== null && hostHeader !== "" && hostHeader !== 0) {
    if (typeof hostHeader !== "string") {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"options.headers.host\" property must be of type string. Received " + (Array.isArray(hostHeader) ? "an instance of Array" : "type " + typeof hostHeader));
    }
    if (hostHeader.startsWith("[")) {
      const end = hostHeader.byteIndexOf("]");
      servername = end === -1 ? hostHeader : hostHeader.byteSlice(1, end);
    } else {
      const colon = hostHeader.byteIndexOf(":");
      servername = colon < 0 ? hostHeader : hostHeader.byteSlice(0, colon);
    }
  }
  if (__ntsc_net_isIP(servername) !== 0) servername = "";
  return servername;
}

function __ntsc_http_normalize_server_name(options: Record<string, unknown>, req: __NtscHttpAgentRequest): void {
  const current = options["servername"];
  if ((current === undefined || current === null || current === false) && current !== "") {
    options["servername"] = __ntsc_http_server_name(options, req);
  }
}

export class __ntsc_http_Agent extends EventEmitter {
  defaultPort: number;
  protocol: string;
  options: Record<string, unknown>;
  requests: Record<string, __NtscHttpAgentRequest[]>;
  sockets: Record<string, __ntsc_net_Socket[]>;
  freeSockets: Record<string, __ntsc_net_Socket[]>;
  keepAliveMsecs: number;
  keepAlive: boolean;
  maxSockets: number;
  maxFreeSockets: number;
  scheduling: string;
  maxTotalSockets: number;
  totalSocketCount: number;
  /** Node's kOnKeylog: set once someone listens for 'keylog'; every socket then forwards its lines. */
  __ntsc_keylog_on: boolean;
  agentKeepAliveTimeoutBuffer: number;

  static defaultMaxSockets: number = Infinity;

  constructor(optionsArg?: unknown) {
    super();
    this.options = __ntsc_http_copy_options(optionsArg);
    // Node 22: `options.defaultPort || 80`, `options.protocol || 'http:'` (https.Agent passes 443/'https:').
    const defaultPort = this.options["defaultPort"];
    this.defaultPort = defaultPort ? defaultPort as number : 80;
    const protocol = this.options["protocol"];
    this.protocol = protocol ? protocol as string : "http:";
    if (this.options["noDelay"] === undefined) this.options["noDelay"] = true;
    // Do not make net think this is a pipe.
    this.options["path"] = null;
    this.requests = {};
    this.sockets = {};
    this.freeSockets = {};
    const keepAliveMsecs = this.options["keepAliveMsecs"];
    this.keepAliveMsecs = typeof keepAliveMsecs === "number" && keepAliveMsecs !== 0 ? keepAliveMsecs : 1000;
    this.keepAlive = this.options["keepAlive"] === true;
    // How long before the server's `Keep-Alive: timeout=` the agent stops reusing a socket.
    const buffer = this.options["agentKeepAliveTimeoutBuffer"];
    this.agentKeepAliveTimeoutBuffer = typeof buffer === "number" && buffer >= 0 && buffer !== Infinity ? buffer : 1000;
    const maxSockets = this.options["maxSockets"];
    this.maxSockets = typeof maxSockets === "number" && maxSockets !== 0 ? maxSockets : __ntsc_http_Agent.defaultMaxSockets;
    const maxFreeSockets = this.options["maxFreeSockets"];
    this.maxFreeSockets = typeof maxFreeSockets === "number" && maxFreeSockets !== 0 ? maxFreeSockets : 256;
    const scheduling = this.options["scheduling"];
    this.scheduling = typeof scheduling === "string" && scheduling.byteLength > 0 ? scheduling : "lifo";
    if (this.scheduling !== "fifo" && this.scheduling !== "lifo") {
      throw __ntsc_http_type_error("ERR_INVALID_ARG_VALUE", "The argument 'scheduling' must be one of: 'fifo', 'lifo'. Received '" + this.scheduling + "'");
    }
    const maxTotalSockets = this.options["maxTotalSockets"];
    if (maxTotalSockets !== undefined) {
      if (typeof maxTotalSockets !== "number") throw __ntsc_http_type_error("ERR_INVALID_ARG_TYPE", "The \"maxTotalSockets\" argument must be of type number. Received " + __ntsc_errors_received(maxTotalSockets));
      // validateNumber(value, name, 1): NaN is out of range too.
      if (maxTotalSockets < 1 || maxTotalSockets !== maxTotalSockets) {
        const error = new RangeError("The value of \"maxTotalSockets\" is out of range. It must be >= 1. Received " + maxTotalSockets);
        (error as unknown as Record<string, unknown>)["code"] = "ERR_OUT_OF_RANGE";
        throw error;
      }
      this.maxTotalSockets = maxTotalSockets;
    } else {
      this.maxTotalSockets = Infinity;
    }
    this.totalSocketCount = 0;
    this.__ntsc_keylog_on = false;
    this.on("free", (socket: __ntsc_net_Socket, options: Record<string, unknown>): void => {
      this.__ntsc_on_free(socket, options);
    });
    // Node's maybeEnableKeylog: no keylog events unless there is a listener for them.
    const maybeEnableKeylog = (eventName: unknown): void => {
      if (eventName !== "keylog") return;
      this.removeListener("newListener", maybeEnableKeylog);
      this.__ntsc_keylog_on = true;
      const keys = __ntsc_json_object_keys_api(this.sockets);
      let index = 0;
      while (index < keys.length) {
        const list = this.sockets[keys[index]!]!;
        let at = 0;
        while (at < list.length) {
          __ntsc_http_forward_keylog(this, list[at]!);
          at += 1;
        }
        index += 1;
      }
    };
    this.on("newListener", maybeEnableKeylog);
  }

  __ntsc_on_free(socket: __ntsc_net_Socket, options: Record<string, unknown>): void {
    const name = this.getName(options);
    if (!__ntsc_stream_is_writable(socket)) {
      socket.destroy();
      return;
    }
    const requests = this.requests[name];
    if (requests !== undefined && requests.length > 0) {
      const req = requests[0]!;
      this.requests[name] = __ntsc_http_remove_item(requests, req);
      __ntsc_http_set_request_socket(this, req, socket);
      if (this.requests[name]!.length === 0) this.requests = __ntsc_http_without(this.requests, name);
      return;
    }
    // No request waits: into the free pool, if keep-alive allows.
    const req = socket._httpMessage;
    if (req === null || req === undefined || __ntsc_http_get(req, "shouldKeepAlive") !== true || !this.keepAlive) {
      socket.destroy();
      return;
    }
    const freeSockets = this.freeSockets[name] ?? [];
    const freeLength = freeSockets.length;
    let count = freeLength;
    const busy = this.sockets[name];
    if (busy !== undefined) count += busy.length;
    if (this.totalSocketCount > this.maxTotalSockets || count > this.maxSockets || freeLength >= this.maxFreeSockets || !this.keepSocketAlive(socket)) {
      socket.destroy();
      return;
    }
    this.freeSockets[name] = freeSockets;
    socket._httpMessage = null;
    this.removeSocket(socket, options);
    socket.once("error", __ntsc_http_free_socket_error);
    __ntsc_array_push_native(freeSockets, socket);
  }

  createConnection(options: unknown, callback?: __NtscHttpListener): __ntsc_net_Socket {
    return callback !== undefined ? __ntsc_net_connect(options, callback) : __ntsc_net_connect(options);
  }

  /** A fresh agent of this agent's class (Node's `new agent.constructor()`); native:https overrides it. */
  __ntsc_new_agent(): __ntsc_http_Agent {
    return new __ntsc_http_Agent();
  }

  getName(options?: unknown): string {
    const host = __ntsc_http_get_option(options, "host");
    let name = host === undefined || host === null || host === "" ? "localhost" : "" + host;
    name += ":";
    const port = __ntsc_http_get_option(options, "port");
    if (port !== undefined && port !== null && port !== "" && port !== 0) name += port;
    name += ":";
    const localAddress = __ntsc_http_get_option(options, "localAddress");
    if (localAddress !== undefined && localAddress !== null && localAddress !== "") name += localAddress;
    const family = __ntsc_http_get_option(options, "family");
    if (family === 4 || family === 6) name += ":" + family;
    const socketPath = __ntsc_http_get_option(options, "socketPath");
    if (socketPath !== undefined && socketPath !== null && socketPath !== "") name += ":" + socketPath;
    return name;
  }

  addRequest(req: __NtscHttpAgentRequest, optionsArg: unknown, port?: unknown, localAddress?: unknown): void {
    let source = optionsArg;
    if (typeof optionsArg === "string") source = { host: optionsArg, port: port, localAddress: localAddress };
    const options = __ntsc_http_copy_options(this.options, __ntsc_http_copy_options(source));
    if (options["socketPath"]) options["path"] = options["socketPath"];
    __ntsc_http_normalize_server_name(options, req);
    const name = this.getName(options);
    if (this.sockets[name] === undefined) this.sockets[name] = [];
    let socket: __ntsc_net_Socket | null = null;
    let freeSockets = this.freeSockets[name];
    if (freeSockets !== undefined) {
      // Node skips destroyed ones. A free socket the server already ended is
      // not writable either (its end is under way, destroy follows): it cannot
      // take a request, so it goes too.
      while (freeSockets.length > 0 && (freeSockets[0]!.destroyed || !__ntsc_stream_is_writable(freeSockets[0]!))) {
        const stale = freeSockets[0]!;
        freeSockets = __ntsc_http_remove_item(freeSockets, stale);
        if (!stale.destroyed) stale.destroy();
      }
      if (freeSockets.length > 0) {
        socket = this.scheduling === "fifo" ? freeSockets[0]! : freeSockets[freeSockets.length - 1]!;
        freeSockets = __ntsc_http_remove_item(freeSockets, socket);
      }
      if (freeSockets.length === 0) this.freeSockets = __ntsc_http_without(this.freeSockets, name);
      else this.freeSockets[name] = freeSockets;
    }
    const freeLength = freeSockets !== undefined ? freeSockets.length : 0;
    const socketCount = freeLength + this.sockets[name]!.length;
    if (socket !== null) {
      this.reuseSocket(socket, req);
      __ntsc_http_set_request_socket(this, req, socket);
      __ntsc_array_push_native(this.sockets[name]!, socket);
    } else if (socketCount < this.maxSockets && this.totalSocketCount < this.maxTotalSockets) {
      this.createSocket(req, options, (error: unknown, created: __ntsc_net_Socket | null): void => {
        if (error !== null && error !== undefined) req.onSocket(created === undefined ? null : created, error);
        else __ntsc_http_set_request_socket(this, req, created!);
      });
    } else {
      if (this.requests[name] === undefined) this.requests[name] = [];
      req.__ntsc_request_options = options;
      __ntsc_array_push_native(this.requests[name]!, req);
    }
  }

  createSocket(req: __NtscHttpAgentRequest, optionsArg: Record<string, unknown>, callback: (error: unknown, socket: __ntsc_net_Socket | null) => void): void {
    const options = __ntsc_http_copy_options(this.options, __ntsc_http_copy_options(optionsArg));
    if (options["socketPath"]) options["path"] = options["socketPath"];
    __ntsc_http_normalize_server_name(options, req);
    const name = this.getName(options);
    options["_agentKey"] = name;
    options["encoding"] = null;
    let called = false;
    const oncreate = (error?: unknown, created?: __ntsc_net_Socket): void => {
      if (called) return;
      called = true;
      if (error !== null && error !== undefined) {
        callback(error, null);
        return;
      }
      const socket = created!;
      if (this.sockets[name] === undefined) this.sockets[name] = [];
      __ntsc_array_push_native(this.sockets[name]!, socket);
      this.totalSocketCount += 1;
      __ntsc_http_install_agent_listeners(this, socket, options);
      callback(null, socket);
    };
    if (this.keepAlive) {
      options["keepAlive"] = this.keepAlive;
      options["keepAliveInitialDelay"] = this.keepAliveMsecs;
    }
    const socket = this.createConnection(options, (...args: unknown[]): void => {
      oncreate(args.length > 0 ? args[0] : undefined, args.length > 1 ? args[1] as __ntsc_net_Socket : undefined);
    });
    if (socket !== null && socket !== undefined) oncreate(null, socket);
  }

  removeSocket(socket: __ntsc_net_Socket, optionsArg: Record<string, unknown>): void {
    let options: Record<string, unknown> | null = optionsArg;
    const name = this.getName(options);
    this.sockets = __ntsc_http_pool_remove(this.sockets, name, socket);
    // A destroyed socket leaves the free pool too.
    if (!__ntsc_stream_is_writable(socket)) this.freeSockets = __ntsc_http_pool_remove(this.freeSockets, name, socket);
    let req: __NtscHttpAgentRequest | null = null;
    const pending = this.requests[name];
    if (pending !== undefined && pending.length > 0) {
      req = pending[0]!;
    } else {
      const keys = __ntsc_json_object_keys_api(this.requests);
      let at = 0;
      while (at < keys.length) {
        const prop = keys[at]!;
        const busy = this.sockets[prop];
        if (busy !== undefined && busy.length > 0) break;
        const queue = this.requests[prop]!;
        req = queue[0]!;
        options = req.__ntsc_request_options;
        break;
      }
    }
    if (req !== null && options !== null) {
      const queued = req;
      queued.__ntsc_request_options = null;
      this.createSocket(queued, options, (error: unknown, created: __ntsc_net_Socket | null): void => {
        if (error !== null && error !== undefined) queued.onSocket(created, error);
        else created!.emit("free");
      });
    }
  }

  keepSocketAlive(socket: __ntsc_net_Socket): boolean {
    socket.setKeepAlive(true, this.keepAliveMsecs);
    socket.unref();
    const timeoutOption = this.options["timeout"];
    let agentTimeout = typeof timeoutOption === "number" ? timeoutOption : 0;
    let canKeep = true;
    const message = socket._httpMessage;
    const res = message !== null && message !== undefined ? __ntsc_http_get(message, "res") : null;
    if (res !== null && res !== undefined) {
      const headers = __ntsc_http_get(res, "headers");
      const hint = headers !== null && headers !== undefined ? __ntsc_http_get(headers, "keep-alive") : undefined;
      if (typeof hint === "string" && hint.startsWith("timeout=")) {
        let digits = 0;
        let value = 0;
        let at = 8;
        while (at < hint.byteLength) {
          const code = hint.byteAt(at);
          if (code < 48 || code > 57) break;
          value = value * 10 + (code - 48);
          digits += 1;
          at += 1;
        }
        if (digits > 0) {
          let serverHint = value * 1000 - this.agentKeepAliveTimeoutBuffer;
          if (serverHint < 0) serverHint = 0;
          if (serverHint === 0) canKeep = false;
          else if (serverHint < agentTimeout) agentTimeout = serverHint;
        }
      }
    }
    if (socket.timeout !== agentTimeout) socket.setTimeout(agentTimeout);
    return canKeep;
  }

  reuseSocket(socket: __ntsc_net_Socket, req: __NtscHttpAgentRequest): void {
    socket.removeListener("error", __ntsc_http_free_socket_error);
    req.reusedSocket = true;
    socket.ref();
  }

  destroy(): void {
    const sets: Record<string, __ntsc_net_Socket[]>[] = [this.freeSockets, this.sockets];
    let index = 0;
    while (index < sets.length) {
      const set = sets[index]!;
      const keys = __ntsc_json_object_keys_api(set);
      let at = 0;
      while (at < keys.length) {
        const list = set[keys[at]!]!;
        let n = 0;
        while (n < list.length) {
          list[n]!.destroy();
          n += 1;
        }
        at += 1;
      }
      index += 1;
    }
  }
}

/** `pool[name]` without `socket`; the key goes when its list empties. */
function __ntsc_http_pool_remove(pool: Record<string, __ntsc_net_Socket[]>, name: string, socket: __ntsc_net_Socket): Record<string, __ntsc_net_Socket[]> {
  const list = pool[name];
  if (list === undefined) return pool;
  const kept = __ntsc_http_remove_item(list, socket);
  if (kept.length === 0) return __ntsc_http_without(pool, name);
  pool[name] = kept;
  return pool;
}

function __ntsc_http_get_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_http_get(options, key);
}

function __ntsc_http_free_socket_error(this: __ntsc_net_Socket, _error: unknown): void {
  this.destroy();
  this.emit("agentRemove");
}

/** Node's setRequestSocket: the request gets the socket, with its own timeout if it has one. */
function __ntsc_http_set_request_socket(agent: __ntsc_http_Agent, req: __NtscHttpAgentRequest, socket: __ntsc_net_Socket): void {
  req.onSocket(socket);
  const timeoutOption = agent.options["timeout"];
  const agentTimeout = typeof timeoutOption === "number" ? timeoutOption : 0;
  if (req.timeout === undefined || req.timeout === agentTimeout) return;
  socket.setTimeout(req.timeout);
}

/** Node's onkeylog of the agent: a socket's keylog line becomes the agent's ('keylog', line, socket). */
function __ntsc_http_forward_keylog(agent: __ntsc_http_Agent, socket: __ntsc_net_Socket): void {
  socket.on("keylog", (line: unknown): void => { agent.emit("keylog", line, socket); });
}

/** Node's installListeners: the pool follows the socket's free/close/timeout/agentRemove. */
function __ntsc_http_install_agent_listeners(agent: __ntsc_http_Agent, socket: __ntsc_net_Socket, options: Record<string, unknown>): void {
  const onFree = (): void => {
    agent.emit("free", socket, options);
  };
  socket.on("free", onFree);
  const onClose = (): void => {
    agent.totalSocketCount -= 1;
    agent.removeSocket(socket, options);
  };
  socket.on("close", onClose);
  const onTimeout = (): void => {
    // A free socket that timed out is closed.
    const keys = __ntsc_json_object_keys_api(agent.freeSockets);
    let index = 0;
    while (index < keys.length) {
      const list = agent.freeSockets[keys[index]!]!;
      let at = 0;
      while (at < list.length) {
        if (list[at] === socket) {
          socket.destroy();
          return;
        }
        at += 1;
      }
      index += 1;
    }
  };
  socket.on("timeout", onTimeout);
  const agentRemove = (): void => {
    agent.totalSocketCount -= 1;
    agent.removeSocket(socket, options);
    socket.removeListener("close", onClose);
    socket.removeListener("free", onFree);
    socket.removeListener("timeout", onTimeout);
    socket.removeListener("agentRemove", agentRemove);
  };
  socket.on("agentRemove", agentRemove);
  if (agent.__ntsc_keylog_on) __ntsc_http_forward_keylog(agent, socket);
}

/** Node's http.globalAgent: keep-alive, lifo, 5 s idle timeout for free sockets. */
export const __ntsc_http_globalAgent = new __ntsc_http_Agent({ keepAlive: true, scheduling: "lifo", timeout: 5000 });

/** The module object (`http`): `http.globalAgent = agent` replaces the agent requests default to. */
export const __ntsc_http_agent_state: { module: unknown } = { module: null };

/** Node's `http.globalAgent` getter: the module's current value when it is an Agent. */
export function __ntsc_http_current_global_agent(): __ntsc_http_Agent {
  const module = __ntsc_http_agent_state.module;
  if (module !== null) {
    const agent = __ntsc_http_get(module, "globalAgent");
    if (agent instanceof __ntsc_http_Agent) return agent;
  }
  return __ntsc_http_globalAgent;
}
