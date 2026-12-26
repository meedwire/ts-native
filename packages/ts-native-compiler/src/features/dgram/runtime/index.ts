/**
 * native:dgram — Node's dgram module over real UDP sockets (IPv4 and IPv6) on
 * the event loop of native:process: createSocket, Socket (bind, send, connect,
 * disconnect, address, remoteAddress, close, ref, unref, the buffer sizes) and
 * the 'listening', 'message', 'connect', 'error' and 'close' events, in the
 * order of Node's lib/dgram.js (an IP literal still goes through one tick
 * before the bind, a send before the bind waits for 'listening').
 *
 * Not here (absent from the types, never accepted and ignored): multicast and
 * source-specific membership, setBroadcast, setTTL, setMulticast*, bindSync and
 * connectSync, `exclusive`, `fd`, `signal`, `lookup`, `ipv6Only`, `reusePort`,
 * the block lists, send of a list of buffers, DataView and non-byte views.
 *
 * Invariant: the descriptor is opened by the bind and closed once, by close(),
 * after it left the loop. Top-level names carry the __ntsc_dgram_ prefix.
 */
import { EventEmitter } from "native:events";
import {
  __ntsc_loop_set_ref,
  __ntsc_loop_unwatch,
  __ntsc_loop_watch,
  __ntsc_process_queue_tick,
  __ntsc_tcp_is_ip,
} from "native:process";
import { __ntsc_buffer_Buffer, __ntsc_buffer_from_native, __ntsc_buffer_view_address } from "native:buffer";
import { __ntsc_dns_lookup } from "native:dns";
import { __ntsc_errors_invalid_arg_type, __ntsc_errors_out_of_range, __ntsc_errors_received } from "native:errors";
import { __ntsc_json_plain_get_property_api } from "native:ts";
import {
  __ntsc_udp_bind,
  __ntsc_udp_buffer_size,
  __ntsc_udp_canceled,
  __ntsc_udp_close,
  __ntsc_udp_connect,
  __ntsc_udp_disconnect,
  __ntsc_udp_ebadf,
  __ntsc_udp_error_code,
  __ntsc_udp_last_error,
  __ntsc_udp_name,
  __ntsc_udp_open,
  __ntsc_udp_peer_address,
  __ntsc_udp_peer_family,
  __ntsc_udp_peer_port,
  __ntsc_udp_recv,
  __ntsc_udp_recv_address,
  __ntsc_udp_send,
} from "./udp.ts";

type __NtscDgramListener = (...args: unknown[]) => void;

/** One datagram waiting for the socket to accept it (the kernel buffer was full). */
interface __NtscDgramSend {
  /** Keeps the bytes alive until they are sent. */
  owner: Uint8Array;
  data: number;
  length: number;
  /** The numeric destination ("" on a connected socket) and what the user gave (for errors). */
  host: string;
  address: string;
  port: number;
  callback: __NtscDgramListener | undefined;
}

const __NTSC_DGRAM_UNBOUND = 0;
const __NTSC_DGRAM_BINDING = 1;
const __NTSC_DGRAM_BOUND = 2;
const __NTSC_DGRAM_DISCONNECTED = 0;
const __NTSC_DGRAM_CONNECTING = 1;
const __NTSC_DGRAM_CONNECTED = 2;
/** Datagrams read per turn of the loop before other descriptors get theirs (libuv reads 32). */
const __NTSC_DGRAM_READS_PER_TURN = 32;

function __ntsc_dgram_is_listener(value: unknown): value is __NtscDgramListener {
  return typeof value === "function";
}

function __ntsc_dgram_truthy(value: unknown): boolean {
  return !!value;
}

/** An option of a user object, read by name (the object has the caller's layout, KNOWN_ISSUES §61). */
function __ntsc_dgram_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

function __ntsc_dgram_coded<T extends Error>(error: T, code: string): T {
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}

function __ntsc_dgram_set_field(target: Error, name: string, value: unknown): void {
  (target as unknown as Record<string, unknown>)[name] = value;
}

// --- errors (Node's codes and messages) ----------------------------------------------

function __ntsc_dgram_bad_type(): TypeError {
  return __ntsc_dgram_coded(new TypeError("Bad socket type specified. Valid types are: udp4, udp6"), "ERR_SOCKET_BAD_TYPE");
}

function __ntsc_dgram_state_error(code: string, message: string): Error {
  return __ntsc_dgram_coded(new Error(message), code);
}

function __ntsc_dgram_not_running(): Error {
  return __ntsc_dgram_state_error("ERR_SOCKET_DGRAM_NOT_RUNNING", "Not running");
}

function __ntsc_dgram_bounds(name: string): RangeError {
  return __ntsc_dgram_coded(new RangeError("\"" + name + "\" is outside of buffer bounds"), "ERR_BUFFER_OUT_OF_BOUNDS");
}

/** Node's validatePort: a number or numeric string in 0..65535 (1.. unless `allowZero`). */
function __ntsc_dgram_port(port: unknown, name: string, allowZero: boolean): number {
  const numeric = typeof port === "number" ? port : typeof port === "string" && port.trim().byteLength > 0 ? Number(port) : -1;
  const valid = (typeof port === "number" || typeof port === "string") && numeric === Math.floor(numeric) && numeric >= 0 && numeric <= 65535 &&
    (allowZero || numeric > 0);
  if (!valid) {
    const bound = allowZero ? ">=" : ">";
    throw __ntsc_dgram_coded(new RangeError(name + " should be " + bound + " 0 and < 65536. Received " + __ntsc_errors_received(port) + "."), "ERR_SOCKET_BAD_PORT");
  }
  return numeric;
}

function __ntsc_dgram_validate_string(value: unknown, name: string): string {
  if (typeof value !== "string") throw __ntsc_errors_invalid_arg_type(name, "of type string", value);
  return value;
}

/** Node's validateUint32 of an option that is set. */
function __ntsc_dgram_uint32_option(options: unknown, key: string): number {
  const value = __ntsc_dgram_option(options, key);
  if (!__ntsc_dgram_truthy(value)) return 0;
  const name = "options." + key;
  if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type(name, "of type number", value);
  if (value !== Math.floor(value)) throw __ntsc_errors_out_of_range(name, "an integer", value);
  if (value < 0 || value > 4294967295) throw __ntsc_errors_out_of_range(name, ">= 0 && <= 4294967295", value);
  return value;
}

/** Node's ExceptionWithHostPort: `syscall CODE address:port`, with errno (negative), code, syscall, address and port. */
function __ntsc_dgram_exception(errno: number, syscall: string, address: string, port: number): Error {
  const code = __ntsc_udp_error_code(errno);
  const details = port > 0 ? " " + address + ":" + port : address.byteLength > 0 ? " " + address : "";
  const error = new Error(syscall + " " + code + details);
  __ntsc_dgram_set_field(error, "errno", -errno);
  __ntsc_dgram_set_field(error, "code", code);
  __ntsc_dgram_set_field(error, "syscall", syscall);
  __ntsc_dgram_set_field(error, "address", address);
  if (port > 0) __ntsc_dgram_set_field(error, "port", port);
  return error;
}

/** Node's ErrnoException: `syscall CODE`, with errno (negative), code and syscall. */
function __ntsc_dgram_errno_exception(errno: number, syscall: string): Error {
  const code = __ntsc_udp_error_code(errno);
  const error = new Error(syscall + " " + code);
  __ntsc_dgram_set_field(error, "errno", -errno);
  __ntsc_dgram_set_field(error, "code", code);
  __ntsc_dgram_set_field(error, "syscall", syscall);
  return error;
}

/** libuv's uv_strerror of the codes a buffer-size call reports. */
function __ntsc_dgram_uv_text(code: string): string {
  if (code === "EBADF") return "bad file descriptor";
  if (code === "EINVAL") return "invalid argument";
  if (code === "ENOBUFS") return "no buffer space available";
  if (code === "EPERM") return "operation not permitted";
  return "i/o error";
}

function __ntsc_dgram_later(callback: __NtscDgramListener, args: unknown[]): void {
  __ntsc_process_queue_tick(callback, args);
}

// --- send arguments --------------------------------------------------------------------

function __ntsc_dgram_uint32(value: unknown): number {
  return Number(value) >>> 0;
}

/** The bytes of a string or a byte view: what `send` takes as a message. */
function __ntsc_dgram_bytes(message: unknown): Uint8Array {
  if (typeof message === "string") return __ntsc_buffer_Buffer.from(message);
  if (message instanceof Uint8Array) return message;
  throw __ntsc_errors_invalid_arg_type("buffer", "of type string or an instance of Buffer, TypedArray, or DataView", message);
}

/** Node's sliceBuffer: the `length` bytes at `offset`, as a view (no copy), checked against the bounds. */
function __ntsc_dgram_slice(message: unknown, offsetValue: unknown, lengthValue: unknown): Uint8Array {
  const bytes = __ntsc_dgram_bytes(message);
  const offset = __ntsc_dgram_uint32(offsetValue);
  const length = __ntsc_dgram_uint32(lengthValue);
  if (offset > bytes.length) throw __ntsc_dgram_bounds("offset");
  if (offset + length > bytes.length) throw __ntsc_dgram_bounds("length");
  return bytes.subarray(offset, offset + length);
}

// --- the socket --------------------------------------------------------------------------

class __ntsc_dgram_Socket extends EventEmitter {
  type: string;
  __ntsc_v6: boolean;
  /** -1 until the bind opens the descriptor. */
  __ntsc_fd: number;
  __ntsc_closed: boolean;
  __ntsc_receiving: boolean;
  __ntsc_refed: boolean;
  __ntsc_bind_state: number;
  __ntsc_connect_state: number;
  __ntsc_reuse_addr: boolean;
  __ntsc_recv_buffer_size: number;
  __ntsc_send_buffer_size: number;
  /** Node's state.queue: what waits for 'listening' (a send, a connect or a close made before the bind finished). */
  __ntsc_queue: (() => void)[] | null;
  __ntsc_queue_listener: __NtscDgramListener | null;
  /** The callback of bind(), a 'listening' listener that an error of the bind removes. */
  __ntsc_bind_listener: __NtscDgramListener | null;
  __ntsc_pending: __NtscDgramSend[];
  __ntsc_pending_head: number;

  constructor(typeOrOptions?: unknown, listener?: unknown) {
    let type: unknown = typeOrOptions;
    let reuseAddr = false;
    let recvBufferSize = 0;
    let sendBufferSize = 0;
    if (typeOrOptions !== null && typeof typeOrOptions === "object") {
      type = __ntsc_dgram_option(typeOrOptions, "type");
      recvBufferSize = __ntsc_dgram_uint32_option(typeOrOptions, "recvBufferSize");
      sendBufferSize = __ntsc_dgram_uint32_option(typeOrOptions, "sendBufferSize");
      reuseAddr = __ntsc_dgram_truthy(__ntsc_dgram_option(typeOrOptions, "reuseAddr"));
    }
    if (type !== "udp4" && type !== "udp6") throw __ntsc_dgram_bad_type();
    super();
    this.type = type;
    this.__ntsc_v6 = type === "udp6";
    this.__ntsc_fd = -1;
    this.__ntsc_closed = false;
    this.__ntsc_receiving = false;
    this.__ntsc_refed = true;
    this.__ntsc_bind_state = __NTSC_DGRAM_UNBOUND;
    this.__ntsc_connect_state = __NTSC_DGRAM_DISCONNECTED;
    this.__ntsc_reuse_addr = reuseAddr;
    this.__ntsc_recv_buffer_size = recvBufferSize;
    this.__ntsc_send_buffer_size = sendBufferSize;
    this.__ntsc_queue = null;
    this.__ntsc_queue_listener = null;
    this.__ntsc_bind_listener = null;
    this.__ntsc_pending = [];
    this.__ntsc_pending_head = 0;
    if (__ntsc_dgram_is_listener(listener)) this.on("message", listener);
  }

  __ntsc_health(): void {
    if (this.__ntsc_closed) throw __ntsc_dgram_not_running();
  }

  // --- lookup, queue ---

  /** Node's lookup4/lookup6: an IP literal of the socket's family after one tick, any other name through dns.lookup. */
  __ntsc_lookup(host: string, callback: (error: unknown, ip: string) => void): void {
    const family = this.__ntsc_v6 ? 6 : 4;
    const target = host.byteLength > 0 ? host : this.__ntsc_v6 ? "::1" : "127.0.0.1";
    if (__ntsc_tcp_is_ip(target) === family) {
      __ntsc_dgram_later((): void => {
        callback(null, target);
      }, []);
      return;
    }
    __ntsc_dns_lookup(target, family, (error: unknown, address: unknown): void => {
      callback(error, typeof address === "string" ? address : target);
    });
  }

  __ntsc_enqueue(entry: () => void): void {
    let queue = this.__ntsc_queue;
    if (queue === null) {
      queue = [];
      this.__ntsc_queue = queue;
      const flush = (): void => {
        this.__ntsc_flush();
      };
      this.__ntsc_queue_listener = flush;
      this.once("listening", flush);
    }
    queue.push(entry);
  }

  __ntsc_flush(): void {
    const queue = this.__ntsc_queue;
    this.__ntsc_queue = null;
    this.__ntsc_queue_listener = null;
    if (queue === null) return;
    let index = 0;
    while (index < queue.length) {
      queue[index]!();
      index += 1;
    }
  }

  // --- bind ---

  bind(...args: unknown[]): this {
    this.__ntsc_health();
    if (this.__ntsc_bind_state !== __NTSC_DGRAM_UNBOUND) throw __ntsc_dgram_state_error("ERR_SOCKET_ALREADY_BOUND", "Socket is already bound");
    this.__ntsc_bind_state = __NTSC_DGRAM_BINDING;
    const last = args.length > 0 ? args[args.length - 1] : undefined;
    if (__ntsc_dgram_is_listener(last)) {
      this.__ntsc_bind_listener = last;
      this.once("listening", last);
    }
    let port: unknown = args.length > 0 ? args[0] : undefined;
    let address: unknown = "";
    if (port !== null && typeof port === "object") {
      address = __ntsc_dgram_option(port, "address");
      port = __ntsc_dgram_option(port, "port");
    } else {
      address = typeof args[1] === "function" ? "" : args[1];
    }
    this.__ntsc_begin_bind(address, port);
    return this;
  }

  /** The lookup and the bind of Node's bind(): the bind itself runs when the lookup answers. */
  __ntsc_begin_bind(addressValue: unknown, port: unknown): void {
    this.__ntsc_bind_state = __NTSC_DGRAM_BINDING;
    let address = "";
    if (__ntsc_dgram_truthy(addressValue)) address = __ntsc_dgram_validate_string(addressValue, "hostname");
    if (address.byteLength === 0) address = this.__ntsc_v6 ? "::" : "0.0.0.0";
    this.__ntsc_lookup(address, (error: unknown, ip: string): void => {
      if (this.__ntsc_closed) return;
      if (error !== null && error !== undefined) {
        this.__ntsc_bind_failed(error);
        return;
      }
      this.__ntsc_bind_now(ip, port);
    });
  }

  __ntsc_bind_now(ip: string, port: unknown): void {
    const number = typeof port === "number" ? port : 0;
    const fd = __ntsc_udp_open(this.__ntsc_v6);
    if (fd < 0) {
      this.__ntsc_bind_failed(__ntsc_dgram_exception(__ntsc_udp_last_error(), "bind", ip, number));
      return;
    }
    if (__ntsc_udp_bind(fd, this.__ntsc_v6, ip, number, this.__ntsc_reuse_addr) < 0) {
      const error = __ntsc_dgram_exception(__ntsc_udp_last_error(), "bind", ip, number);
      __ntsc_udp_close(fd);
      this.__ntsc_bind_failed(error);
      return;
    }
    this.__ntsc_fd = fd;
    this.__ntsc_receiving = true;
    this.__ntsc_bind_state = __NTSC_DGRAM_BOUND;
    this.__ntsc_watch();
    if (this.__ntsc_recv_buffer_size > 0) __ntsc_udp_buffer_size(fd, true, this.__ntsc_recv_buffer_size);
    if (this.__ntsc_send_buffer_size > 0) __ntsc_udp_buffer_size(fd, false, this.__ntsc_send_buffer_size);
    this.__ntsc_bind_listener = null;
    this.emit("listening");
  }

  /** The bind failed: its callback and the queued work are dropped (Node's errorMonitor), then 'error'. */
  __ntsc_bind_failed(error: unknown): void {
    this.__ntsc_bind_state = __NTSC_DGRAM_UNBOUND;
    if (this.__ntsc_bind_listener !== null) {
      this.removeListener("listening", this.__ntsc_bind_listener);
      this.__ntsc_bind_listener = null;
    }
    if (this.__ntsc_queue_listener !== null) {
      this.removeListener("listening", this.__ntsc_queue_listener);
      this.__ntsc_queue_listener = null;
    }
    this.__ntsc_queue = null;
    this.emit("error", error);
  }

  // --- the loop ---

  /** Registers the descriptor with what it waits for; a socket that was unref'd stays so (a new slot is born ref'd). */
  __ntsc_watch(): void {
    if (this.__ntsc_fd < 0 || this.__ntsc_closed) return;
    const wantWrite = this.__ntsc_pending_head < this.__ntsc_pending.length;
    if (!this.__ntsc_receiving && !wantWrite) {
      __ntsc_loop_unwatch(this.__ntsc_fd);
      return;
    }
    __ntsc_loop_watch(this.__ntsc_fd, this.__ntsc_receiving, wantWrite, (readable: boolean, writable: boolean): void => {
      this.__ntsc_ready(readable, writable);
    });
    if (!this.__ntsc_refed) __ntsc_loop_set_ref(this.__ntsc_fd, false);
  }

  __ntsc_ready(readable: boolean, writable: boolean): void {
    if (writable) this.__ntsc_flush_pending();
    if (readable) this.__ntsc_drain();
  }

  /** Delivers the datagrams that are waiting, at most a few per turn, and stops once a listener closed the socket. */
  __ntsc_drain(): void {
    let reads = 0;
    while (reads < __NTSC_DGRAM_READS_PER_TURN && this.__ntsc_receiving && !this.__ntsc_closed) {
      const size = __ntsc_udp_recv(this.__ntsc_fd);
      if (size === -1) return;
      if (size === -2) {
        this.emit("error", __ntsc_dgram_errno_exception(__ntsc_udp_last_error(), "recvmsg"));
        return;
      }
      const rinfo = {
        address: __ntsc_udp_peer_address(),
        family: __ntsc_udp_peer_family(),
        port: __ntsc_udp_peer_port(),
        size,
      };
      this.emit("message", __ntsc_buffer_from_native(__ntsc_udp_recv_address(), size), rinfo);
      reads += 1;
    }
  }

  // --- send ---

  /** Node's argument shapes: send(msg, port, address, cb), send(msg, offset, length, port, address, cb), and on a connected socket send(msg, cb) / send(msg, offset, length, cb). */
  send(...args: unknown[]): void {
    let message: unknown = args[0];
    const offset = args[1];
    const length = args[2];
    let port: unknown = args[3];
    let address: unknown = args[4];
    let callback: unknown = args[5];
    const connected = this.__ntsc_connect_state === __NTSC_DGRAM_CONNECTED;
    if (!connected) {
      if (__ntsc_dgram_truthy(address) || (__ntsc_dgram_truthy(port) && typeof port !== "function")) {
        message = __ntsc_dgram_slice(message, offset, length);
      } else {
        callback = port;
        port = offset;
        address = length;
      }
    } else {
      if (typeof length === "number") {
        message = __ntsc_dgram_slice(message, offset, length);
        if (typeof port === "function") {
          callback = port;
          port = null;
        }
      } else {
        callback = offset;
      }
      if (__ntsc_dgram_truthy(port) || __ntsc_dgram_truthy(address)) {
        throw __ntsc_dgram_state_error("ERR_SOCKET_DGRAM_IS_CONNECTED", "Already connected");
      }
    }
    const bytes = __ntsc_dgram_bytes(message);
    const destinationPort = connected ? 0 : __ntsc_dgram_port(port, "Port", false);
    let done: __NtscDgramListener | undefined = undefined;
    if (__ntsc_dgram_is_listener(callback)) done = callback;
    let host = "";
    if (__ntsc_dgram_is_listener(address)) {
      done = address;
    } else if (address !== null && address !== undefined) {
      host = __ntsc_dgram_validate_string(address, "address");
    }
    this.__ntsc_health();
    if (this.__ntsc_bind_state === __NTSC_DGRAM_UNBOUND) this.__ntsc_begin_bind("", 0);
    const request: __NtscDgramSend = {
      owner: bytes,
      data: __ntsc_buffer_view_address(bytes),
      length: bytes.length,
      host: "",
      address: host,
      port: destinationPort,
      callback: done,
    };
    if (this.__ntsc_bind_state !== __NTSC_DGRAM_BOUND) {
      this.__ntsc_enqueue((): void => {
        this.__ntsc_resolve_and_send(request, connected);
      });
      return;
    }
    this.__ntsc_resolve_and_send(request, connected);
  }

  __ntsc_resolve_and_send(request: __NtscDgramSend, connected: boolean): void {
    if (connected) {
      this.__ntsc_transmit(request);
      return;
    }
    this.__ntsc_lookup(request.address, (error: unknown, ip: string): void => {
      if (error !== null && error !== undefined) {
        // Node: a failed lookup goes to the callback, or to 'error' without one.
        const callback = request.callback;
        if (callback !== undefined) __ntsc_dgram_later(callback, [error]);
        else __ntsc_dgram_later((): void => { this.emit("error", error); }, []);
        return;
      }
      if (this.__ntsc_closed) return;
      request.host = ip;
      this.__ntsc_transmit(request);
    });
  }

  /** Sends now when nothing is waiting ahead of it; a full kernel buffer queues it for the writable event. */
  __ntsc_transmit(request: __NtscDgramSend): void {
    if (this.__ntsc_pending_head < this.__ntsc_pending.length) {
      this.__ntsc_pending.push(request);
      return;
    }
    const sent = __ntsc_udp_send(this.__ntsc_fd, this.__ntsc_v6, request.data, request.length, request.host, request.port);
    if (sent === -1) {
      this.__ntsc_pending.push(request);
      this.__ntsc_watch();
      return;
    }
    this.__ntsc_complete(request, sent);
  }

  /** A send ended: `sent` bytes, or -2 with the errno in the UDP layer. Without a callback an error is not reported (as in Node). */
  __ntsc_complete(request: __NtscDgramSend, sent: number): void {
    const callback = request.callback;
    if (callback === undefined) return;
    if (sent >= 0) {
      __ntsc_dgram_later(callback, [null, sent]);
      return;
    }
    __ntsc_dgram_later(callback, [__ntsc_dgram_exception(__ntsc_udp_last_error(), "send", request.address, request.port)]);
  }

  __ntsc_flush_pending(): void {
    while (this.__ntsc_pending_head < this.__ntsc_pending.length && !this.__ntsc_closed) {
      const request = this.__ntsc_pending[this.__ntsc_pending_head]!;
      const sent = __ntsc_udp_send(this.__ntsc_fd, this.__ntsc_v6, request.data, request.length, request.host, request.port);
      if (sent === -1) return;
      this.__ntsc_pending_head += 1;
      this.__ntsc_complete(request, sent);
    }
    if (this.__ntsc_pending_head >= this.__ntsc_pending.length) {
      this.__ntsc_pending = [];
      this.__ntsc_pending_head = 0;
      this.__ntsc_watch();
    }
  }

  // --- connect ---

  connect(...args: unknown[]): void {
    const port = __ntsc_dgram_port(args[0], "Port", false);
    let address: unknown = args[1];
    let callback: unknown = args[2];
    if (__ntsc_dgram_is_listener(address)) {
      callback = address;
      address = "";
    } else if (address === undefined) {
      address = "";
    }
    const host = __ntsc_dgram_validate_string(address, "address");
    this.__ntsc_health();
    if (this.__ntsc_connect_state !== __NTSC_DGRAM_DISCONNECTED) {
      throw __ntsc_dgram_state_error("ERR_SOCKET_DGRAM_IS_CONNECTED", "Already connected");
    }
    this.__ntsc_connect_state = __NTSC_DGRAM_CONNECTING;
    if (this.__ntsc_bind_state === __NTSC_DGRAM_UNBOUND) this.__ntsc_begin_bind("", 0);
    const done = __ntsc_dgram_is_listener(callback) ? callback : undefined;
    if (this.__ntsc_bind_state !== __NTSC_DGRAM_BOUND) {
      this.__ntsc_enqueue((): void => {
        this.__ntsc_connect_now(port, host, done);
      });
      return;
    }
    this.__ntsc_connect_now(port, host, done);
  }

  __ntsc_connect_now(port: number, address: string, callback: __NtscDgramListener | undefined): void {
    if (callback !== undefined) this.once("connect", callback);
    this.__ntsc_lookup(address, (error: unknown, ip: string): void => {
      if (this.__ntsc_closed) return;
      let failure: unknown = error !== null && error !== undefined ? error : undefined;
      if (failure === undefined && __ntsc_udp_connect(this.__ntsc_fd, this.__ntsc_v6, ip, port) < 0) {
        failure = __ntsc_dgram_exception(__ntsc_udp_last_error(), "connect", address, port);
      }
      if (failure !== undefined) {
        this.__ntsc_connect_state = __NTSC_DGRAM_DISCONNECTED;
        const reported = failure;
        __ntsc_dgram_later((): void => {
          if (callback !== undefined) {
            this.removeListener("connect", callback);
            callback(reported);
          } else {
            this.emit("error", reported);
          }
        }, []);
        return;
      }
      this.__ntsc_connect_state = __NTSC_DGRAM_CONNECTED;
      __ntsc_dgram_later((): void => {
        this.emit("connect");
      }, []);
    });
  }

  disconnect(): void {
    this.__ntsc_health();
    if (this.__ntsc_connect_state !== __NTSC_DGRAM_CONNECTED) {
      throw __ntsc_dgram_state_error("ERR_SOCKET_DGRAM_NOT_CONNECTED", "Not connected");
    }
    if (__ntsc_udp_disconnect(this.__ntsc_fd) < 0) throw __ntsc_dgram_errno_exception(__ntsc_udp_last_error(), "connect");
    this.__ntsc_connect_state = __NTSC_DGRAM_DISCONNECTED;
  }

  // --- addresses ---

  /** The local or connected end of the descriptor, as Node's `{ address, family, port }`. */
  __ntsc_endpoint(peer: boolean, syscall: string): { address: string; family: string; port: number } {
    if (this.__ntsc_fd < 0) throw __ntsc_dgram_errno_exception(__ntsc_udp_ebadf(), syscall);
    if (!__ntsc_udp_name(this.__ntsc_fd, peer)) throw __ntsc_dgram_errno_exception(__ntsc_udp_last_error(), syscall);
    return { address: __ntsc_udp_peer_address(), family: __ntsc_udp_peer_family(), port: __ntsc_udp_peer_port() };
  }

  address(): { address: string; family: string; port: number } {
    this.__ntsc_health();
    return this.__ntsc_endpoint(false, "getsockname");
  }

  remoteAddress(): { address: string; family: string; port: number } {
    this.__ntsc_health();
    if (this.__ntsc_connect_state !== __NTSC_DGRAM_CONNECTED) {
      throw __ntsc_dgram_state_error("ERR_SOCKET_DGRAM_NOT_CONNECTED", "Not connected");
    }
    return this.__ntsc_endpoint(true, "getpeername");
  }

  // --- close, ref ---

  close(callback?: unknown): this {
    if (__ntsc_dgram_is_listener(callback)) this.on("close", callback);
    const queue = this.__ntsc_queue;
    if (queue !== null) {
      queue.push((): void => {
        this.close();
      });
      return this;
    }
    this.__ntsc_health();
    this.__ntsc_receiving = false;
    this.__ntsc_closed = true;
    const fd = this.__ntsc_fd;
    if (fd >= 0) {
      __ntsc_loop_unwatch(fd);
      __ntsc_udp_close(fd);
    }
    this.__ntsc_cancel_pending();
    __ntsc_dgram_later((): void => {
      this.emit("close");
    }, []);
    return this;
  }

  /** What was still waiting for the kernel fails with ECANCELED, as libuv fails a send of a closed handle. */
  __ntsc_cancel_pending(): void {
    let index = this.__ntsc_pending_head;
    while (index < this.__ntsc_pending.length) {
      const request = this.__ntsc_pending[index]!;
      const callback = request.callback;
      if (callback !== undefined) {
        __ntsc_dgram_later(callback, [__ntsc_dgram_exception(__ntsc_udp_canceled(), "send", request.address, request.port)]);
      }
      index += 1;
    }
    this.__ntsc_pending = [];
    this.__ntsc_pending_head = 0;
  }

  ref(): this {
    this.__ntsc_refed = true;
    if (!this.__ntsc_closed && this.__ntsc_fd >= 0) __ntsc_loop_set_ref(this.__ntsc_fd, true);
    return this;
  }

  unref(): this {
    this.__ntsc_refed = false;
    if (!this.__ntsc_closed && this.__ntsc_fd >= 0) __ntsc_loop_set_ref(this.__ntsc_fd, false);
    return this;
  }

  // --- kernel buffer sizes ---

  /** Node's bufferSize: sets (or, with 0, reads) SO_RCVBUF / SO_SNDBUF. */
  __ntsc_buffer_size(size: unknown, receive: boolean): number {
    const value = Number(size);
    if (typeof size !== "number" || (value >>> 0) !== value) {
      throw __ntsc_dgram_coded(new TypeError("Buffer size must be a positive integer"), "ERR_SOCKET_BAD_BUFFER_SIZE");
    }
    this.__ntsc_health();
    const syscall = receive ? "uv_recv_buffer_size" : "uv_send_buffer_size";
    const result = this.__ntsc_fd < 0 ? -2 : __ntsc_udp_buffer_size(this.__ntsc_fd, receive, value);
    if (result >= 0) return result;
    const errno = this.__ntsc_fd < 0 ? __ntsc_udp_ebadf() : __ntsc_udp_last_error();
    const code = __ntsc_udp_error_code(errno);
    const error = __ntsc_dgram_coded(
      new Error("Could not get or set buffer size: " + syscall + " returned " + code + " (" + __ntsc_dgram_uv_text(code) + ")"),
      "ERR_SOCKET_BUFFER_SIZE",
    );
    error.name = "SystemError";
    __ntsc_dgram_set_field(error, "errno", -errno);
    __ntsc_dgram_set_field(error, "syscall", syscall);
    throw error;
  }

  setRecvBufferSize(size: unknown): void {
    this.__ntsc_buffer_size(size, true);
  }

  setSendBufferSize(size: unknown): void {
    this.__ntsc_buffer_size(size, false);
  }

  getRecvBufferSize(): number {
    return this.__ntsc_buffer_size(0, true);
  }

  getSendBufferSize(): number {
    return this.__ntsc_buffer_size(0, false);
  }
}

function __ntsc_dgram_createSocket(typeOrOptions?: unknown, listener?: unknown): __ntsc_dgram_Socket {
  return new __ntsc_dgram_Socket(typeOrOptions, listener);
}

const __ntsc_dgram = {
  createSocket: __ntsc_dgram_createSocket,
  Socket: __ntsc_dgram_Socket,
};

export {
  __ntsc_dgram_createSocket as createSocket,
  __ntsc_dgram_Socket as Socket,
};
export default __ntsc_dgram;
