/**
 * native:net — Node's net module over real TCP sockets: the non-blocking TCP
 * layer and the event loop of native:process. Socket is a Duplex of
 * native:stream (paused/flowing reads with backpressure, setEncoding, pipe,
 * write callbacks, end/'finish', allowHalfOpen, destroy with 'close'
 * (hadError), idle setTimeout), Server (listen, address, close,
 * getConnections, connection event), createServer, connect, createConnection,
 * isIP/isIPv4/isIPv6, SocketAddress, BlockList.
 *
 * The bytes on the wire are byte strings internally (the TCP layer reads and
 * writes them); 'data' delivers Buffers. IPv4 and IPv6 (see process/runtime/tcp.ts).
 * Top-level names carry the __ntsc_net_ prefix (runtime names are global) and
 * are exported as Node's.
 */
import { EventEmitter } from "native:events";
import {
  __NTSC_TCP_READ_DATA,
  __NTSC_TCP_READ_EOF,
  __NTSC_TCP_READ_ERROR,
  __ntsc_loop_set_ref,
  __ntsc_loop_unwatch,
  __ntsc_loop_watch,
  __ntsc_process_env_value,
  __ntsc_process_queue_tick,
  __ntsc_process_on_close,
  __ntsc_tcp_accept,
  __ntsc_tcp_close,
  __ntsc_tcp_reset,
  __ntsc_tcp_connect,
  __ntsc_tcp_connect_unix,
  __ntsc_tcp_connect_error,
  __ntsc_tcp_last_error,
  __ntsc_tcp_last_status,
  __ntsc_tcp_is_unix,
  __ntsc_tcp_listen,
  __ntsc_tcp_listen_ipv6_only,
  __ntsc_tcp_listen_reuse_port,
  __ntsc_tcp_listen_unix,
  __ntsc_tcp_local_address,
  __ntsc_tcp_parse_ipv4,
  __ntsc_tcp_parse_ipv6,
  __ntsc_tcp_format_ipv6,
  __ntsc_tcp_is_ipv4_text,
  __ntsc_tcp_is_ipv6_text,
  __ntsc_tcp_ai_addrconfig,
  __ntsc_tcp_etimedout,
  __ntsc_tcp_listen_fd,
  __ntsc_tcp_set_keep_alive,
  __ntsc_tcp_set_no_delay,
  __ntsc_tcp_local_family,
  __ntsc_tcp_local_port,
  __ntsc_tcp_read,
  __ntsc_tcp_read_fd,
  __ntsc_tcp_remote_address,
  __ntsc_tcp_remote_family,
  __ntsc_tcp_remote_port,
  __ntsc_tcp_shutdown_write,
  __ntsc_tcp_unlink,
  __ntsc_tcp_write,
  __ntsc_process_emit_warning,
} from "native:process";
import { __ntsc_array_push_native, __ntsc_json_plain_get_property_api } from "native:ts";
import {
  __ntsc_stream_Duplex,
  __ntsc_stream_add_abort_signal,
  __ntsc_stream_is_readable,
  __ntsc_stream_is_writable,
  __ntsc_stream_on_abort,
  __ntsc_stream_signal_state,
  __ntsc_stream_undestroy,
  __ntsc_stream_validate_signal,
} from "native:stream";
import { clearTimeout as __ntsc_net_clear_timeout, setTimeout as __ntsc_net_set_timeout } from "native:timers";
import type { NativeTimeout } from "native:timers";
import {
  __ntsc_buffer_byte_string,
  __ntsc_buffer_encode_byte_string,
  __ntsc_buffer_from_byte_string,
} from "native:buffer";
import { __ntsc_errors_inspect_string, __ntsc_errors_invalid_arg_type, __ntsc_errors_invalid_arg_value, __ntsc_errors_out_of_range, __ntsc_errors_received } from "native:errors";
import { __ntsc_dns_lookup } from "native:dns";
import { __ntsc_net_errno_code } from "./errno.ts";

type __NtscNetListener = (...args: unknown[]) => void;
type __NtscStreamCallbackLike = (error?: unknown) => void;

function __ntsc_net_later(callback: __NtscNetListener, args: unknown[]): void {
  __ntsc_process_queue_tick(callback, args);
}

function __ntsc_net_set_field(target: Record<string, unknown>, name: string, value: unknown): void {
  target[name] = value;
}

/**
 * A field of a user object, read by name: the object has the caller's layout,
 * and a read through a structural type here could use that type's slots
 * (KNOWN_ISSUES §61).
 */
function __ntsc_net_option(options: unknown, key: string): unknown {
  if (options === null || options === undefined || typeof options !== "object") return undefined;
  return __ntsc_json_plain_get_property_api<unknown>(options, key);
}

/** libuv's uv_strerror for the codes a listen reports. */
function __ntsc_net_uv_text(code: string): string {
  if (code === "EADDRINUSE") return "address already in use";
  if (code === "EACCES") return "permission denied";
  if (code === "EADDRNOTAVAIL") return "address not available";
  if (code === "ENAMETOOLONG") return "name too long";
  if (code === "ENOENT") return "no such file or directory";
  if (code === "EINVAL") return "invalid argument";
  if (code === "ENOTSOCK") return "socket operation on non-socket";
  return "i/o error";
}

/** Node's system error: message `syscall CODE address:port`, with code/errno/syscall/address/port. */
export function __ntsc_net_system_error(syscall: string, errno: number, address: string, port: number): Error {
  const code = __ntsc_net_errno_code(errno);
  // read/write/shutdown errors carry no address (Node: errnoException); connect/listen do.
  let message = "";
  if (syscall === "listen") {
    message = "listen " + code + ": " + __ntsc_net_uv_text(code) + (address.byteLength > 0 ? " " + address + (port > 0 ? ":" + port : "") : "");
  } else {
    // A pipe has a path and no port (port < 0).
    message = syscall + " " + code + (address.byteLength > 0 ? " " + address + (port >= 0 ? ":" + port : "") : "");
  }
  const error = new Error(message);
  const target = error as unknown as Record<string, unknown>;
  __ntsc_net_set_field(target, "code", code);
  __ntsc_net_set_field(target, "errno", -errno);
  __ntsc_net_set_field(target, "syscall", syscall);
  if (address.byteLength > 0) {
    __ntsc_net_set_field(target, "address", address);
    if (port >= 0) __ntsc_net_set_field(target, "port", port);
  }
  return error;
}

// --- addresses -------------------------------------------------------------------

function __ntsc_net_is_digit(code: number): boolean {
  return code >= 48 && code <= 57;
}

// Node tests `${input}`: any value is converted to a string first (ToString,
// so an object's own toString); the checks then read it as text.
function __ntsc_net_input_text(input: unknown): string {
  if (typeof input === "string") return input;
  if (typeof input === "object" && input !== null) {
    const toString = __ntsc_json_plain_get_property_api(input, "toString");
    if (typeof toString === "function") return "" + (toString as (this: unknown) => unknown).call(input);
  }
  return "" + input;
}

function __ntsc_net_isIPv4(input: unknown): boolean {
  return __ntsc_tcp_is_ipv4_text(__ntsc_net_input_text(input));
}

function __ntsc_net_isIPv6(input: unknown): boolean {
  return __ntsc_tcp_is_ipv6_text(__ntsc_net_input_text(input));
}

function __ntsc_net_isIP(input: unknown): number {
  const text = __ntsc_net_input_text(input);
  if (__ntsc_tcp_is_ipv4_text(text)) return 4;
  if (__ntsc_tcp_is_ipv6_text(text)) return 6;
  return 0;
}

class __ntsc_net_SocketAddress {
  address: string;
  family: string;
  port: number;
  flowlabel: number;

  constructor(options?: { address?: string; family?: string; port?: number; flowlabel?: number }) {
    this.address = options?.address ?? "127.0.0.1";
    this.family = options?.family ?? (__ntsc_net_isIPv6(this.address) ? "ipv6" : "ipv4");
    this.port = options?.port ?? 0;
    this.flowlabel = options?.flowlabel ?? 0;
  }

  static parse(input: string): __ntsc_net_SocketAddress | undefined {
    const colon = input.byteLastIndexOf(":");
    if (colon <= 0 || colon >= input.byteLength - 1) return undefined;
    const host = input.byteSlice(0, colon);
    const portText = input.byteSlice(colon + 1);
    let port = 0;
    let index = 0;
    while (index < portText.byteLength) {
      const code = portText.byteAt(index);
      if (!__ntsc_net_is_digit(code)) return undefined;
      port = port * 10 + (code - 48);
      index += 1;
    }
    return new __ntsc_net_SocketAddress({ address: host, port: port });
  }
}

/** Node's `options.blockList` (Socket and Server): absent, or a net.BlockList. */
function __ntsc_net_block_list_option(options: unknown): __ntsc_net_BlockList | null {
  const value = __ntsc_net_option(options, "blockList");
  if (!value) return null;
  if (value instanceof __ntsc_net_BlockList) return value;
  throw __ntsc_errors_invalid_arg_type("options.blockList", "an net.BlockList", value);
}

/** Node's `options.keepAliveInitialDelay` (a number of milliseconds; negative is 0), kept as whole seconds like `~~(ms / 1000)`. */
function __ntsc_net_keep_alive_delay(options: unknown): number {
  const value = __ntsc_net_option(options, "keepAliveInitialDelay");
  if (value === undefined) return 0;
  if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type("options.keepAliveInitialDelay", "of type number", value);
  return value < 0 ? 0 : (value / 1000) | 0;
}

/** A BlockList rule: kind 0 address, 1 range, 2 subnet; bounds are 16-byte IPv6 forms (an IPv4 address is its ::ffff:a.b.c.d), so both families compare as Node's do. */
type __NtscNetBlockRule = { kind: number; family: number; low: number[]; high: number[]; bits: number; text: string };

/** The 16 bytes a BlockList compares, or null when `text` is not an address of that family (family 4 or 6). */
function __ntsc_net_block_bytes(text: string, family: number): number[] | null {
  if (family === 6) return __ntsc_tcp_parse_ipv6(text);
  if (!__ntsc_tcp_is_ipv4_text(text)) return null;
  const ip = __ntsc_tcp_parse_ipv4(text);
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, (ip >> 24) & 255, (ip >> 16) & 255, (ip >> 8) & 255, ip & 255];
}

function __ntsc_net_block_text(bytes: number[], family: number): string {
  return family === 6 ? __ntsc_tcp_format_ipv6(bytes) : bytes[12] + "." + bytes[13] + "." + bytes[14] + "." + bytes[15];
}

function __ntsc_net_block_mapped(bytes: number[]): boolean {
  let index = 0;
  while (index < 10) {
    if (bytes[index] !== 0) return false;
    index += 1;
  }
  return bytes[10] === 255 && bytes[11] === 255;
}

function __ntsc_net_block_compare(left: number[], right: number[]): number {
  let index = 0;
  while (index < 16) {
    if (left[index] !== right[index]) return left[index]! < right[index]! ? -1 : 1;
    index += 1;
  }
  return 0;
}

/** Whether the first `bits` bits of `address` and `network` agree. */
function __ntsc_net_block_in_subnet(address: number[], network: number[], bits: number): boolean {
  let index = 0;
  let left = bits;
  while (left > 0) {
    const take = left >= 8 ? 8 : left;
    const mask = (255 << (8 - take)) & 255;
    if ((address[index]! & mask) !== (network[index]! & mask)) return false;
    left -= take;
    index += 1;
  }
  return true;
}

/** SocketAddress's `family` argument as BlockList takes it: 'ipv4' or 'ipv6' in any case. */
function __ntsc_net_block_family(family: unknown): number {
  if (typeof family !== "string") throw __ntsc_errors_invalid_arg_type("family", "of type string", family);
  const lower = family.toLowerCase();
  if (lower === "ipv4") return 4;
  if (lower === "ipv6") return 6;
  throw __ntsc_errors_invalid_arg_value("options.family", __ntsc_net_inspect(family));
}

function __ntsc_net_block_endpoint(value: unknown, name: string, family: number): number[] {
  if (typeof value !== "string") throw __ntsc_errors_invalid_arg_type(name, "of type string", value);
  const bytes = __ntsc_net_block_bytes(value, family);
  if (bytes === null) {
    const error = new Error("Invalid socket address");
    __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_INVALID_ADDRESS");
    throw error;
  }
  return bytes;
}

/**
 * net.BlockList: addresses, ranges and subnets of IPv4/IPv6 that `check` matches, and that
 * the `blockList` option of connect()/createServer() refuses. Addresses are kept once and
 * listed first by `rules`; ranges and subnets are kept as added and listed newest first.
 */
class __ntsc_net_BlockList {
  rules: string[];
  __ntsc_rules: __NtscNetBlockRule[];

  constructor() {
    this.rules = [];
    this.__ntsc_rules = [];
  }

  /** Rebuilds `rules` (a field, not a getter: the declared class reads it as a slot). */
  __ntsc_list(): void {
    const out: string[] = [];
    let index = 0;
    while (index < this.__ntsc_rules.length) {
      if (this.__ntsc_rules[index]!.kind === 0) __ntsc_array_push_native(out, this.__ntsc_rules[index]!.text);
      index += 1;
    }
    index = this.__ntsc_rules.length - 1;
    while (index >= 0) {
      if (this.__ntsc_rules[index]!.kind !== 0) __ntsc_array_push_native(out, this.__ntsc_rules[index]!.text);
      index -= 1;
    }
    this.rules = out;
  }

  addAddress(address: string, family: string = "ipv4"): void {
    const kind = __ntsc_net_block_family(family);
    const bytes = __ntsc_net_block_endpoint(address, "address", kind);
    let index = 0;
    while (index < this.__ntsc_rules.length) {
      const rule = this.__ntsc_rules[index]!;
      if (rule.kind === 0 && rule.family === kind && __ntsc_net_block_compare(rule.low, bytes) === 0) return;
      index += 1;
    }
    this.__ntsc_rules.push({ kind: 0, family: kind, low: bytes, high: bytes, bits: 128, text: "Address: IPv" + kind + " " + __ntsc_net_block_text(bytes, kind) });
    this.__ntsc_list();
  }

  addRange(start: string, end: string, family: string = "ipv4"): void {
    const kind = __ntsc_net_block_family(family);
    const low = __ntsc_net_block_endpoint(start, "start", kind);
    const high = __ntsc_net_block_endpoint(end, "end", kind);
    const from = __ntsc_net_block_text(low, kind);
    if (__ntsc_net_block_compare(low, high) > 0) {
      throw __ntsc_errors_invalid_arg_value("start", "SocketAddress { address: '" + from + "', port: 0, family: 'ipv" + kind + "', flowlabel: 0 }", "must come before end");
    }
    this.__ntsc_rules.push({ kind: 1, family: kind, low: low, high: high, bits: 128, text: "Range: IPv" + kind + " " + from + "-" + __ntsc_net_block_text(high, kind) });
    this.__ntsc_list();
  }

  addSubnet(net: string, prefix: number, family: string = "ipv4"): void {
    const kind = __ntsc_net_block_family(family);
    const bytes = __ntsc_net_block_endpoint(net, "network", kind);
    if (typeof prefix !== "number") throw __ntsc_errors_invalid_arg_type("prefix", "of type number", prefix);
    if (Math.floor(prefix) !== prefix || prefix - prefix !== 0) throw __ntsc_errors_out_of_range("prefix", "an integer", prefix);
    const max = kind === 4 ? 32 : 128;
    if (prefix < 0 || prefix > max) throw __ntsc_errors_out_of_range("prefix", ">= 0 && <= " + max, prefix);
    this.__ntsc_rules.push({ kind: 2, family: kind, low: bytes, high: bytes, bits: (kind === 4 ? 96 : 0) + prefix,
      text: "Subnet: IPv" + kind + " " + __ntsc_net_block_text(bytes, kind) + "/" + prefix });
    this.__ntsc_list();
  }

  /** A text that is not an address of the family is simply not blocked; any family but 'ipv4' means IPv6, as in Node. */
  check(address: string, family: string = "ipv4"): boolean {
    if (typeof address !== "string") throw __ntsc_errors_invalid_arg_type("address", "of type string", address);
    if (typeof family !== "string") throw __ntsc_errors_invalid_arg_type("family", "of type string", family);
    const kind = family.toLowerCase() === "ipv4" ? 4 : 6;
    const bytes = __ntsc_net_block_bytes(address, kind);
    if (bytes === null) return false;
    let index = 0;
    while (index < this.__ntsc_rules.length) {
      const rule = this.__ntsc_rules[index]!;
      // A range bound of the other family only compares when the IPv6 side is an IPv4-mapped address (Node: NOT_COMPARABLE).
      const comparable = rule.family === kind || (kind === 6 ? __ntsc_net_block_mapped(bytes) : __ntsc_net_block_mapped(rule.low) && __ntsc_net_block_mapped(rule.high));
      const inside = rule.kind === 2 ? __ntsc_net_block_in_subnet(bytes, rule.low, rule.bits)
        : comparable && __ntsc_net_block_compare(bytes, rule.low) >= 0 && __ntsc_net_block_compare(bytes, rule.high) <= 0;
      if (inside) return true;
      index += 1;
    }
    return false;
  }
}

// --- socket ------------------------------------------------------------------------

/** Node's isPipeName: a string that is not a port number. */
function __ntsc_net_is_pipe_name(value: unknown): boolean {
  return typeof value === "string" && __ntsc_net_parse_port(value) < 0;
}

/** util.inspect of a primitive option value, as ERR_INVALID_ARG_VALUE shows it. */
function __ntsc_net_inspect(value: unknown): string {
  return typeof value === "string" ? __ntsc_errors_inspect_string(value) : "" + value;
}

/** Node's isIP(text) !== 0. */
function __ntsc_net_is_ip_text(text: string): boolean {
  return __ntsc_tcp_is_ipv4_text(text) || __ntsc_tcp_is_ipv6_text(text);
}

function __ntsc_net_parse_port(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    // Node validatePort takes `+port`: decimal or 0x-hex digits, surrounding whitespace allowed; anything else is out of range (-1).
    const text = value.trim();
    const hex = text.byteLength > 2 && text.byteAt(0) === 48 && (text.byteAt(1) === 120 || text.byteAt(1) === 88);
    let port = 0;
    let index = hex ? 2 : 0;
    while (index < text.byteLength) {
      const code = text.byteAt(index);
      const digit = __ntsc_net_is_digit(code) ? code - 48 : hex && code >= 97 && code <= 102 ? code - 87 : hex && code >= 65 && code <= 70 ? code - 55 : -1;
      if (digit < 0) return -1;
      port = port * (hex ? 16 : 10) + digit;
      if (port > 65535) return port;
      index += 1;
    }
    return text.byteLength === 0 ? -1 : port;
  }
  return -1;
}

/** Node's ERR_IP_BLOCKED: the address a socket's blockList refused. */
function __ntsc_net_ip_blocked(address: string): Error {
  const error = new Error("IP(" + address + ") is blocked by net.BlockList");
  __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_IP_BLOCKED");
  return error;
}

/** The 'connect' error of a socket closed before it connected (Node: ERR_SOCKET_CLOSED_BEFORE_CONNECTION). */
function __ntsc_net_closed_before_connection(): Error {
  const error = new Error("Socket closed before the connection was established");
  __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SOCKET_CLOSED_BEFORE_CONNECTION");
  return error;
}

/**
 * net.Socket as in Node: a Duplex (native:stream) over a non-blocking TCP
 * descriptor of native:process. `_read` starts watching the descriptor and
 * pushes what arrives (reading stops while `push` says the buffer is full);
 * `_write` hands the bytes to the kernel and calls back when all of them went;
 * `_final` shuts the write side down; `_destroy` closes the descriptor and
 * 'close' (with `hadError`) comes after, like libuv's close callback. Writes
 * and `_final` made while connecting wait for 'connect', as in Node.
 */
class __ntsc_net_Socket extends __ntsc_stream_Duplex {
  __ntsc_fd: number;
  connecting: boolean;
  remoteAddress: string | undefined;
  remotePort: number | undefined;
  remoteFamily: string | undefined;
  localAddress: string | undefined;
  localPort: number | undefined;
  localFamily: string | undefined;
  bytesRead: number;
  /** Bytes the kernel took; `bytesWritten` adds what is still queued. */
  __ntsc_bytes_dispatched: number;
  timeout: number;
  server: __ntsc_net_Server | null;
  /** The server counting this connection; `server` stays set after close, as in Node, so it cannot carry the count. */
  __ntsc_owner: __ntsc_net_Server | null;
  __ntsc_reading: boolean;
  __ntsc_read_eof: boolean;
  __ntsc_out: string;
  __ntsc_out_callback: __NtscStreamCallbackLike | null;
  /** Who takes the bytes that arrive, and the 'data' listener it stands for (`__ntsc_consume`). */
  __ntsc_consumer: ((bytes: string) => void) | null;
  __ntsc_consumer_listener: __NtscNetListener | null;
  /** _final waiting for the write side to drain: libuv shuts down from the poll phase. */
  __ntsc_shutdown_callback: __NtscStreamCallbackLike | null;
  /** resetAndDestroy: the descriptor is closed with a RST. */
  __ntsc_reset_on_close: boolean;
  /** Bytes of the writes deferred until 'connect' (Node's _pendingData in bytesWritten). */
  __ntsc_pending_bytes: number;
  __ntsc_refed: boolean;
  __ntsc_connect_host: string;
  /** Node's lookupAndConnectMultiple: the addresses still to try (families alternated), or null. */
  __ntsc_attempts: { address: string; family: number }[] | null;
  __ntsc_attempt_current: number;
  __ntsc_attempt_errors: Error[];
  __ntsc_attempt_timer: NativeTimeout | null;
  __ntsc_attempt_timeout: number;
  __ntsc_auto_select_family: boolean | undefined;
  autoSelectFamilyAttemptedAddresses: string[] | undefined;
  /** The AF_UNIX path of a pipe connection; empty for TCP. */
  __ntsc_connect_path: string;
  /** Node's onread: reads land in this buffer and go to the callback, not to 'data'. */
  __ntsc_onread_buffer: Uint8Array | null;
  __ntsc_onread_generator: (() => unknown) | null;
  __ntsc_onread_callback: ((this: __ntsc_net_Socket, nread: number, buffer: Uint8Array) => unknown) | null;
  /** Node's localAddress/localPort: the socket is bound to them before connecting. */
  __ntsc_bind_host: string;
  __ntsc_bind_port: number;
  __ntsc_connect_port: number;
  __ntsc_timer: NativeTimeout | null;
  __ntsc_timer_fired: boolean;
  /** The time `__ntsc_timer` was made with. */
  __ntsc_timer_ms: number;
  /** 'end' arrived and allowHalfOpen is off: a write after our end() is EPIPE (Node: writeAfterFIN). */
  __ntsc_after_fin: boolean;
  /** The descriptor is not a socket (a FIFO, a terminal): it is read with read(2). */
  __ntsc_plain_read: boolean;
  /** Set by native:http, as in Node: the connection's parser, current response, pipelining pause. */
  parser: unknown;
  _httpMessage: unknown;
  _paused: boolean;
  /** Destroyed with an error (Node's net: 'close' reports it as hadError). */
  _hadError: boolean;
  /** Node's _aborted: the `signal` option aborted (addClientAbortSignalOption). */
  _aborted: boolean;
  /** Node's blockList option: addresses this socket refuses to connect to (ERR_IP_BLOCKED). */
  blockList: __ntsc_net_BlockList | null;
  /** setNoDelay/setKeepAlive and their options, kept until the descriptor exists and applied then (Node's kSetNoDelay, kSetKeepAlive). Delay in seconds. */
  __ntsc_no_delay: boolean;
  __ntsc_keep_alive: boolean;
  __ntsc_keep_alive_delay: number;

  constructor(options?: unknown) {
    // Node's Socket(options): a socket is never in object mode.
    const objectMode = __ntsc_net_option(options, "objectMode");
    if (objectMode) throw __ntsc_errors_invalid_arg_value("options.objectMode", __ntsc_net_inspect(objectMode), "is not supported");
    const readableObjectMode = __ntsc_net_option(options, "readableObjectMode");
    const writableObjectMode = __ntsc_net_option(options, "writableObjectMode");
    if (readableObjectMode || writableObjectMode) {
      throw __ntsc_errors_invalid_arg_value(readableObjectMode ? "options.readableObjectMode" : "options.writableObjectMode",
        __ntsc_net_inspect(readableObjectMode ? readableObjectMode : writableObjectMode), "is not supported");
    }
    super({
      allowHalfOpen: __ntsc_net_option(options, "allowHalfOpen") === true,
      readable: __ntsc_net_option(options, "readable") !== false,
      writable: __ntsc_net_option(options, "writable") !== false,
      // Node: the socket emits 'close' itself (with hadError), strings reach _write as strings.
      emitClose: false,
      autoDestroy: true,
      decodeStrings: false,
      // The stream sizes a socket may be given (`net.connect({ readableHighWaterMark })`).
      highWaterMark: __ntsc_net_number_option(options, "highWaterMark"),
      readableHighWaterMark: __ntsc_net_number_option(options, "readableHighWaterMark"),
      writableHighWaterMark: __ntsc_net_number_option(options, "writableHighWaterMark"),
    });
    this.__ntsc_fd = -1;
    this.__ntsc_reset_on_close = false;
    this.__ntsc_pending_bytes = 0;
    this.connecting = false;
    this.remoteAddress = undefined;
    this.remotePort = undefined;
    this.remoteFamily = undefined;
    this.localAddress = undefined;
    this.localPort = undefined;
    this.localFamily = undefined;
    this.bytesRead = 0;
    this.__ntsc_bytes_dispatched = 0;
    this.timeout = 0;
    this.server = null;
    this.__ntsc_owner = null;
    this.__ntsc_reading = false;
    this.__ntsc_read_eof = false;
    this.__ntsc_out = "";
    this.__ntsc_out_callback = null;
    this.__ntsc_consumer = null;
    this.__ntsc_consumer_listener = null;
    this.__ntsc_shutdown_callback = null;
    this.__ntsc_refed = true;
    this.__ntsc_connect_host = "";
    this.__ntsc_attempts = null;
    this.__ntsc_attempt_current = 0;
    this.__ntsc_attempt_errors = [];
    this.__ntsc_attempt_timer = null;
    this.__ntsc_attempt_timeout = 0;
    this.__ntsc_auto_select_family = undefined;
    this.autoSelectFamilyAttemptedAddresses = undefined;
    this.__ntsc_connect_path = "";
    this.__ntsc_onread_buffer = null;
    this.__ntsc_onread_generator = null;
    this.__ntsc_onread_callback = null;
    const onread = __ntsc_net_option(options, "onread");
    const onreadBuffer = __ntsc_net_option(onread, "buffer");
    const onreadCallback = __ntsc_net_option(onread, "callback");
    if (typeof onreadCallback === "function" && (onreadBuffer instanceof Uint8Array || typeof onreadBuffer === "function")) {
      this.__ntsc_onread_callback = onreadCallback as (this: __ntsc_net_Socket, nread: number, buffer: Uint8Array) => unknown;
      if (typeof onreadBuffer === "function") {
        // Node's kBufferGen: a fresh buffer from the generator, first at the handle's setup.
        const generator = onreadBuffer as () => unknown;
        this.__ntsc_onread_generator = generator;
        const first = generator();
        if (first instanceof Uint8Array) this.__ntsc_onread_buffer = first;
      } else {
        this.__ntsc_onread_buffer = onreadBuffer as Uint8Array;
      }
    }
    this.__ntsc_bind_host = "";
    this.__ntsc_bind_port = 0;
    this.__ntsc_connect_port = 0;
    this.__ntsc_timer = null;
    this.__ntsc_timer_fired = false;
    this.__ntsc_timer_ms = 0;
    this.__ntsc_after_fin = false;
    this.__ntsc_plain_read = false;
    this.parser = null;
    this._httpMessage = null;
    this._paused = false;
    this._hadError = false;
    this._aborted = false;
    this.blockList = __ntsc_net_block_list_option(options);
    this.__ntsc_no_delay = __ntsc_net_option(options, "noDelay") ? true : false;
    this.__ntsc_keep_alive = __ntsc_net_option(options, "keepAlive") ? true : false;
    this.__ntsc_keep_alive_delay = __ntsc_net_keep_alive_delay(options);
    this.on("end", (): void => {
      if (!this.allowHalfOpen) this.__ntsc_after_fin = true;
    });
    // Bound once the socket is whole, so a signal already aborted destroys a full socket.
    const signal = __ntsc_net_option(options, "signal");
    if (signal) __ntsc_net_bind_signal(this, signal);
  }

  get pending(): boolean {
    return this.__ntsc_fd < 0 || this.connecting;
  }

  // The Duplex getters are read through native:stream's functions: from this
  // runtime the base class is untyped and `this.readable` would miss the getter.
  /**
   * Node's bytesWritten: what the kernel took plus what is still pending — the
   * bytes in flight and the chunks in the writable buffer.
   */
  get bytesWritten(): number {
    let bytes = this.__ntsc_bytes_dispatched + this.__ntsc_out.byteLength + this.__ntsc_pending_bytes;
    const state: unknown = this._writableState;
    const buffered = __ntsc_json_plain_get_property_api<unknown[]>(state, "buffered");
    let index = __ntsc_json_plain_get_property_api<number>(state, "bufferedIndex");
    while (index < buffered.length) {
      const request = buffered[index];
      const chunk = __ntsc_json_plain_get_property_api<unknown>(request, "chunk");
      if (typeof chunk === "string") {
        const encoded: string = __ntsc_buffer_encode_byte_string(chunk, __ntsc_json_plain_get_property_api<string>(request, "encoding"));
        bytes += encoded.byteLength;
      } else {
        bytes += __ntsc_json_plain_get_property_api<number>(chunk, "length");
      }
      index += 1;
    }
    return bytes;
  }

  get readyState(): string {
    if (this.connecting) return "opening";
    const readable = __ntsc_stream_is_readable(this);
    const writable = __ntsc_stream_is_writable(this);
    if (readable && writable) return "open";
    if (readable && !writable) return "readOnly";
    if (!readable && writable) return "writeOnly";
    return "closed";
  }

  get bufferSize(): number {
    return this._writableState.length;
  }

  /** An accepted connection, or one this socket finished connecting. */
  __ntsc_open(fd: number): void {
    this.__ntsc_fd = fd;
    this.connecting = false;
    if (__ntsc_tcp_is_unix(fd)) return;
    this.remoteAddress = __ntsc_tcp_remote_address(fd);
    this.remotePort = __ntsc_tcp_remote_port(fd);
    this.remoteFamily = __ntsc_tcp_remote_family(fd);
    this.localAddress = __ntsc_tcp_local_address(fd);
    this.localPort = __ntsc_tcp_local_port(fd);
    this.localFamily = __ntsc_tcp_local_family(fd);
  }

  __ntsc_watch(): void {
    if (this.__ntsc_fd < 0) return;
    const wantRead = !this.connecting && this.__ntsc_reading && !this.__ntsc_read_eof;
    const wantWrite = this.connecting || this.__ntsc_out.byteLength > 0 || this.__ntsc_shutdown_callback !== null;
    if (!wantRead && !wantWrite) {
      __ntsc_loop_unwatch(this.__ntsc_fd);
      return;
    }
    __ntsc_loop_watch(this.__ntsc_fd, wantRead, wantWrite, (readable: boolean, writable: boolean, failed: boolean): void => {
      this.__ntsc_ready(readable, writable, failed);
    });
    if (!this.__ntsc_refed) __ntsc_loop_set_ref(this.__ntsc_fd, false);
  }

  connect(...args: unknown[]): this {
    let host = "localhost";
    let port = -1;
    let path = "";
    let lookup: unknown = undefined;
    let family = 0;
    let familyOption: unknown = undefined;
    let hints = 0;
    let callback: __NtscNetListener | undefined = undefined;
    // What Node's lookupAndConnect checks, in its order, after normalizeArgs.
    let portValue: unknown = undefined;
    let pathValue: unknown = undefined;
    let hostValue: unknown = undefined;
    let localAddressValue: unknown = undefined;
    let localPortValue: unknown = undefined;
    let index = 0;
    while (index < args.length) {
      const arg = args[index];
      if (typeof arg === "function") callback = arg as __NtscNetListener;
      else if (index === 0 && typeof arg === "object" && arg !== null) {
        const optionPath = __ntsc_net_option(arg, "path");
        pathValue = optionPath;
        if (typeof optionPath === "string" && optionPath.byteLength > 0) path = optionPath;
        portValue = __ntsc_net_option(arg, "port");
        port = __ntsc_net_parse_port(portValue);
        const optionHost = __ntsc_net_option(arg, "host");
        hostValue = optionHost;
        if (typeof optionHost === "string" && optionHost.byteLength > 0) host = optionHost;
        const localAddress = __ntsc_net_option(arg, "localAddress");
        localAddressValue = localAddress;
        if (typeof localAddress === "string") this.__ntsc_bind_host = localAddress;
        const localPort = __ntsc_net_option(arg, "localPort");
        localPortValue = localPort;
        if (typeof localPort === "number") this.__ntsc_bind_port = localPort;
        lookup = __ntsc_net_option(arg, "lookup");
        const optionFamily = __ntsc_net_option(arg, "family");
        // Node's socketToDnsFamily.
        familyOption = optionFamily === "IPv4" ? 4 : optionFamily === "IPv6" ? 6 : optionFamily;
        family = typeof familyOption === "number" ? familyOption : 0;
        const optionHints = __ntsc_net_option(arg, "hints");
        if (typeof optionHints === "number") hints = optionHints;
        const autoSelect = __ntsc_net_option(arg, "autoSelectFamily");
        if (autoSelect !== undefined && autoSelect !== null) {
          if (typeof autoSelect !== "boolean") {
            const error = new TypeError("The \"options.autoSelectFamily\" property must be of type boolean. Received " + __ntsc_errors_received(autoSelect));
            __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_INVALID_ARG_TYPE");
            throw error;
          }
          this.__ntsc_auto_select_family = autoSelect;
        }
        const attemptTimeout = __ntsc_net_option(arg, "autoSelectFamilyAttemptTimeout");
        if (attemptTimeout !== undefined && attemptTimeout !== null) {
          if (typeof attemptTimeout !== "number" || Math.floor(attemptTimeout) !== attemptTimeout) {
            const error = new TypeError("The \"options.autoSelectFamilyAttemptTimeout\" property must be of type number. Received " + __ntsc_errors_received(attemptTimeout));
            __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_INVALID_ARG_TYPE");
            throw error;
          }
          if (attemptTimeout < 1 || attemptTimeout > 2147483647) {
            const error = new RangeError("The value of \"options.autoSelectFamilyAttemptTimeout\" is out of range. It must be >= 1 && <= 2147483647. Received " + attemptTimeout);
            __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_OUT_OF_RANGE");
            throw error;
          }
          this.__ntsc_attempt_timeout = attemptTimeout < 10 ? 10 : attemptTimeout;
        }
      } else if (index === 0 && __ntsc_net_is_pipe_name(arg)) {
        path = arg as string;
        pathValue = arg;
      } else if (index === 0) {
        portValue = arg;
        port = __ntsc_net_parse_port(arg);
      } else if (index === 1 && typeof arg === "string") {
        host = arg;
        hostValue = arg;
      }
      index += 1;
    }
    if (portValue === undefined && (pathValue === undefined || pathValue === null)) {
      const error = new TypeError("The \"options\" or \"port\" or \"path\" argument must be specified");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_MISSING_ARGS");
      throw error;
    }
    // Node: `const pipe = !!path`, then validateString(path, 'options.path').
    if (pathValue && typeof pathValue !== "string") throw __ntsc_errors_invalid_arg_type("options.path", "of type string", pathValue);
    if (path.byteLength === 0) {
      const checkedHost = hostValue ? hostValue : "localhost";
      if (typeof checkedHost !== "string") throw __ntsc_errors_invalid_arg_type("options.host", "of type string", checkedHost);
      if (localAddressValue && (typeof localAddressValue !== "string" || !__ntsc_net_is_ip_text(localAddressValue))) {
        const error = new TypeError("Invalid IP address: " + localAddressValue);
        __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_INVALID_IP_ADDRESS");
        throw error;
      }
      if (localPortValue && typeof localPortValue !== "number") throw __ntsc_errors_invalid_arg_type("options.localPort", "of type number", localPortValue);
      if (portValue !== undefined && typeof portValue !== "number" && typeof portValue !== "string") {
        throw __ntsc_errors_invalid_arg_type("options.port", "one of type number or string", portValue);
      }
    }
    // Node validatePort: NaN and non-integers are out of range too (`NaN < 0` is false, so the negated form).
    if (path.byteLength === 0 && !(port >= 0 && port <= 65535 && port === Math.floor(port))) {
      const error = new RangeError("Port should be >= 0 and < 65536. Received " + port + ".");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SOCKET_BAD_PORT");
      throw error;
    }
    // Node: connect() on a destroyed socket (again after 'close') starts it over,
    // with a new handle: its bytesRead and bytesWritten count from 0.
    if (this.destroyed) {
      __ntsc_stream_undestroy(this);
      this.bytesRead = 0;
      this.__ntsc_bytes_dispatched = 0;
      this.__ntsc_fd = -1;
      this.__ntsc_read_eof = false;
      this.__ntsc_reading = false;
      this.__ntsc_after_fin = false;
      this.__ntsc_reset_on_close = false;
      this._hadError = false;
    }
    if (callback !== undefined) this.once("connect", callback);
    this.__ntsc_connect_host = host;
    this.__ntsc_connect_port = port;
    this.__ntsc_connect_path = path;
    this.connecting = true;
    // Node's lookupAndConnect: a host that is not an IP goes through options.lookup, or dns.lookup.
    if (path.byteLength === 0 && __ntsc_net_isIP(host) === 0) {
      if (lookup !== undefined && lookup !== null && typeof lookup !== "function") {
        const error = new TypeError("The \"options.lookup\" property must be of type function. Received " + __ntsc_errors_received(lookup));
        __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_INVALID_ARG_TYPE");
        throw error;
      }
      const resolver = lookup !== undefined && lookup !== null ? lookup : __ntsc_dns_lookup;
      this.__ntsc_lookup_and_connect(resolver as (host: string, options: unknown, callback: (...result: unknown[]) => void) => void, host, family, familyOption, hints);
      return this;
    }
    // The lookup is asynchronous in Node even for an IP: connecting starts on
    // the next tick, so listeners set after connect() see every event.
    __ntsc_net_later((): void => {
      if (this.connecting) this.__ntsc_start_connect();
    }, []);
    return this;
  }

  /**
   * Node's lookupAndConnect with options.lookup: the given function resolves
   * the host ({ family, hints, all } as Node passes them; all with
   * autoSelectFamily), 'lookup' is emitted for each address, and the first
   * valid one is connected (the family race of lookupAndConnectMultiple is not
   * run here).
   */
  __ntsc_lookup_and_connect(lookup: (host: string, options: unknown, callback: (...result: unknown[]) => void) => void, host: string, family: number, familyOption: unknown, hints: number): void {
    __ntsc_net_read_flags();
    const autoSelect = this.__ntsc_auto_select_family !== undefined ? this.__ntsc_auto_select_family : __ntsc_net_auto_select_family;
    if (this.__ntsc_attempt_timeout === 0) this.__ntsc_attempt_timeout = __ntsc_net_auto_select_family_timeout;
    const all = family !== 4 && family !== 6 && this.__ntsc_bind_host.byteLength === 0 && autoSelect;
    // ADDRCONFIG unless a family or hints were asked for. Node asks for nothing on Windows; what that is for is in tcp-calls.windows.ts.
    const dnsHints = family !== 4 && family !== 6 && hints === 0 ? __ntsc_tcp_ai_addrconfig() : hints;
    const dnsOptions: Record<string, unknown> = { family: familyOption, hints: dnsHints };
    if (all) dnsOptions["all"] = true;
    // Node calls the lookup during connect(), not on a later tick.
    {
      lookup(host, dnsOptions, (...result: unknown[]): void => {
        if (!this.connecting) return;
        const error = result.length > 0 ? result[0] : undefined;
        let ip: unknown = result.length > 1 ? result[1] : undefined;
        let type: unknown = result.length > 2 ? result[2] : undefined;
        if (error !== undefined && error !== null) {
          this.emit("lookup", error, undefined, undefined, host);
          __ntsc_net_later((): void => { this.destroy(error); }, []);
          return;
        }
        if (all && Array.isArray(ip)) {
          // Node's lookupAndConnectMultiple: each valid address once, the first
          // one's family first, the families alternated.
          const addresses = ip as unknown[];
          const groups: { address: string; family: number }[][] = [[], []];
          let firstFamily = 0;
          let at = 0;
          while (at < addresses.length) {
            const address = __ntsc_net_option(addresses[at], "address");
            const addressType = __ntsc_net_option(addresses[at], "family");
            this.emit("lookup", null, address, addressType, host);
            if (!this.connecting) return;
            if (typeof address === "string" && __ntsc_net_isIP(address) !== 0 && (addressType === 4 || addressType === 6)) {
              if (firstFamily === 0) firstFamily = addressType;
              const group = groups[addressType === firstFamily ? 0 : 1]!;
              let seen = false;
              let index = 0;
              while (index < group.length) {
                if (group[index]!.address === address) seen = true;
                index += 1;
              }
              if (!seen) group.push({ address, family: addressType });
            }
            at += 1;
          }
          const toAttempt: { address: string; family: number }[] = [];
          const longest = groups[0]!.length > groups[1]!.length ? groups[0]!.length : groups[1]!.length;
          let index = 0;
          while (index < longest) {
            if (index < groups[0]!.length) toAttempt.push(groups[0]![index]!);
            if (index < groups[1]!.length) toAttempt.push(groups[1]![index]!);
            index += 1;
          }
          if (toAttempt.length > 1) {
            this.autoSelectFamilyAttemptedAddresses = [];
            this.__ntsc_attempts = toAttempt;
            this.__ntsc_attempt_current = 0;
            this.__ntsc_attempt_errors = [];
            this.__ntsc_touch();
            __ntsc_net_later((): void => {
              if (this.connecting) this.__ntsc_connect_multiple();
            }, []);
            return;
          }
          ip = toAttempt.length > 0 ? toAttempt[0]!.address : addresses.length > 0 ? __ntsc_net_option(addresses[0], "address") : undefined;
          type = toAttempt.length > 0 ? toAttempt[0]!.family : addresses.length > 0 ? __ntsc_net_option(addresses[0], "family") : undefined;
        } else {
          this.emit("lookup", null, ip, type, host);
          if (!this.connecting) return;
        }
        if (typeof ip !== "string" || __ntsc_net_isIP(ip) === 0) {
          const invalid = new TypeError("Invalid IP address: " + ip);
          __ntsc_net_set_field(invalid as unknown as Record<string, unknown>, "code", "ERR_INVALID_IP_ADDRESS");
          __ntsc_net_later((): void => { this.destroy(invalid); }, []);
          return;
        }
        if (type !== 4 && type !== 6) {
          const invalid = new RangeError("Invalid address family: " + type + " " + host + ":" + this.__ntsc_connect_port);
          __ntsc_net_set_field(invalid as unknown as Record<string, unknown>, "code", "ERR_INVALID_ADDRESS_FAMILY");
          // Node's ERR_INVALID_ADDRESS_FAMILY carries the host and port it was about.
          __ntsc_net_set_field(invalid as unknown as Record<string, unknown>, "host", host);
          __ntsc_net_set_field(invalid as unknown as Record<string, unknown>, "port", this.__ntsc_connect_port);
          __ntsc_net_later((): void => { this.destroy(invalid); }, []);
          return;
        }
        this.__ntsc_touch();
        this.__ntsc_connect_host = ip;
        // The connection itself starts on a later tick (Node's internalConnect after the lookup).
        __ntsc_net_later((): void => {
          if (this.connecting) this.__ntsc_start_connect();
        }, []);
      });
    }
  }

  __ntsc_clear_attempt_timer(): void {
    if (this.__ntsc_attempt_timer !== null) {
      __ntsc_net_clear_timeout(this.__ntsc_attempt_timer);
      this.__ntsc_attempt_timer = null;
    }
  }

  /** The current attempt's descriptor goes, without the socket's close. */
  __ntsc_drop_attempt(): void {
    if (this.__ntsc_fd >= 0) {
      __ntsc_loop_unwatch(this.__ntsc_fd);
      __ntsc_tcp_close(this.__ntsc_fd);
      this.__ntsc_fd = -1;
    }
  }

  /** Node's afterConnectMultiple with an error: 'connectionAttemptFailed', then the next address. */
  __ntsc_attempt_failed(failure: Error): void {
    const attempt = this.__ntsc_attempts![this.__ntsc_attempt_current - 1]!;
    this.__ntsc_clear_attempt_timer();
    this.__ntsc_drop_attempt();
    this.__ntsc_attempt_errors.push(failure);
    this.emit("connectionAttemptFailed", attempt.address, this.__ntsc_connect_port, attempt.family, failure);
    if (this.connecting && this.__ntsc_attempts !== null) this.__ntsc_connect_multiple();
  }

  /**
   * Node's internalConnectMultiple: the next address, with a timer (the attempt
   * timeout) before the one after it. All failed: an AggregateError of them
   * (its code the first one's), or ERR_SOCKET_CONNECTION_TIMEOUT without one.
   */
  __ntsc_connect_multiple(): void {
    this.__ntsc_clear_attempt_timer();
    const attempts = this.__ntsc_attempts;
    if (attempts === null || this.destroyed) return;
    if (this.__ntsc_attempt_current >= attempts.length) {
      const errors = this.__ntsc_attempt_errors;
      this.__ntsc_attempts = null;
      if (errors.length === 0) {
        const timeout = new Error("Socket connection timeout");
        __ntsc_net_set_field(timeout as unknown as Record<string, unknown>, "code", "ERR_SOCKET_CONNECTION_TIMEOUT");
        this.destroy(timeout);
        return;
      }
      const aggregate = new AggregateError(errors);
      __ntsc_net_set_field(aggregate as unknown as Record<string, unknown>, "code", __ntsc_net_option(errors[0], "code"));
      this.destroy(aggregate);
      return;
    }
    const current = this.__ntsc_attempt_current;
    this.__ntsc_attempt_current = current + 1;
    const attempt = attempts[current]!;
    const port = this.__ntsc_connect_port;
    // Node's internalConnectMultiple checks the blockList before announcing the attempt.
    if (this.blockList !== null && this.blockList.check(attempt.address, attempt.family === 6 ? "ipv6" : "ipv4")) {
      const blocked = __ntsc_net_ip_blocked(attempt.address);
      this.__ntsc_attempt_errors.push(blocked);
      this.emit("connectionAttemptFailed", attempt.address, port, attempt.family, blocked);
      if (this.connecting) this.__ntsc_connect_multiple();
      return;
    }
    this.emit("connectionAttempt", attempt.address, port, attempt.family);
    if (!this.connecting || this.__ntsc_attempts === null) return;
    if (this.autoSelectFamilyAttemptedAddresses !== undefined) this.autoSelectFamilyAttemptedAddresses.push(attempt.address + ":" + port);
    this.__ntsc_connect_host = attempt.address;
    const fd = __ntsc_tcp_connect(attempt.address, port, this.__ntsc_bind_host, this.__ntsc_bind_port);
    if (fd < 0) {
      const failure = __ntsc_net_system_error(fd === -3 ? "bind" : "connect", __ntsc_tcp_last_error(), attempt.address, port);
      this.__ntsc_attempt_errors.push(failure);
      this.emit("connectionAttemptFailed", attempt.address, port, attempt.family, failure);
      if (this.connecting) this.__ntsc_connect_multiple();
      return;
    }
    this.__ntsc_fd = fd;
    this.__ntsc_watch();
    if (current < attempts.length - 1) {
      this.__ntsc_attempt_timer = __ntsc_net_set_timeout((): void => {
        this.__ntsc_attempt_timer = null;
        // Node's internalConnectMultipleTimeout: ETIMEDOUT for this one, then the next.
        this.emit("connectionAttemptTimeout", attempt.address, port, attempt.family);
        this.__ntsc_drop_attempt();
        this.__ntsc_attempt_errors.push(__ntsc_net_system_error("connect", __ntsc_tcp_etimedout(), attempt.address, port));
        if (this.connecting && this.__ntsc_attempts !== null) this.__ntsc_connect_multiple();
      }, this.__ntsc_attempt_timeout);
    }
  }

  __ntsc_start_connect(): void {
    if (this.destroyed) return;
    if (this.__ntsc_connect_path.byteLength > 0) {
      const pipe = __ntsc_tcp_connect_unix(this.__ntsc_connect_path);
      if (pipe < 0) {
        this.destroy(__ntsc_net_system_error("connect", __ntsc_tcp_last_error(), this.__ntsc_connect_path, -1));
        return;
      }
      this.__ntsc_fd = pipe;
      this.__ntsc_watch();
      return;
    }
    // Node's internalConnect: 'connectionAttempt' as the connect starts.
    this.emit("connectionAttempt", this.__ntsc_connect_host, this.__ntsc_connect_port, __ntsc_net_isIP(this.__ntsc_connect_host));
    if (this.destroyed || !this.connecting) return;
    if (this.blockList !== null && this.blockList.check(this.__ntsc_connect_host, __ntsc_net_isIP(this.__ntsc_connect_host) === 6 ? "ipv6" : "ipv4")) {
      this.destroy(__ntsc_net_ip_blocked(this.__ntsc_connect_host));
      return;
    }
    const fd = __ntsc_tcp_connect(this.__ntsc_connect_host, this.__ntsc_connect_port, this.__ntsc_bind_host, this.__ntsc_bind_port);
    if (fd === -3) {
      this.destroy(__ntsc_net_system_error("bind", __ntsc_tcp_last_error(), this.__ntsc_bind_host, this.__ntsc_bind_port));
      return;
    }
    if (fd < 0) {
      this.destroy(__ntsc_net_system_error("connect", __ntsc_tcp_last_error(), this.__ntsc_connect_host, this.__ntsc_connect_port));
      return;
    }
    this.__ntsc_fd = fd;
    this.__ntsc_watch();
  }

  __ntsc_ready(readable: boolean, writable: boolean, failed: boolean): void {
    if (this.destroyed || this.__ntsc_fd < 0) return;
    if (this.connecting) {
      if (!writable && !failed) return;
      const error = __ntsc_tcp_connect_error(this.__ntsc_fd);
      if (error !== 0) {
        const failure = __ntsc_net_system_error("connect", error, this.__ntsc_connect_host, this.__ntsc_connect_port);
        if (this.__ntsc_attempts !== null) {
          this.__ntsc_attempt_failed(failure);
          return;
        }
        // Node's afterConnect: 'connectionAttemptFailed', then the error.
        this.emit("connectionAttemptFailed", this.__ntsc_connect_host, this.__ntsc_connect_port, __ntsc_net_isIP(this.__ntsc_connect_host), failure);
        this.destroy(failure);
        return;
      }
      this.__ntsc_clear_attempt_timer();
      this.__ntsc_attempts = null;
      this.__ntsc_open(this.__ntsc_fd);
      this.__ntsc_apply_options();
      this.__ntsc_touch();
      this.emit("connect");
      this.emit("ready");
      // Start the first read, or get an immediate EOF (Node: read(0) unless paused).
      if (!this.destroyed && !this.isPaused()) this.read(0);
      if (!this.destroyed) this.__ntsc_watch();
      return;
    }
    if (writable && this.__ntsc_out.byteLength > 0) this.__ntsc_flush();
    if (writable && this.__ntsc_out.byteLength === 0 && this.__ntsc_shutdown_callback !== null && this.__ntsc_fd >= 0) {
      const done = this.__ntsc_shutdown_callback;
      this.__ntsc_shutdown_callback = null;
      __ntsc_tcp_shutdown_write(this.__ntsc_fd);
      done();
      if (this.destroyed || this.__ntsc_fd < 0) return;
    }
    if (readable && !this.destroyed && this.__ntsc_reading && !this.__ntsc_read_eof) {
      const userBuffer = this.__ntsc_onread_buffer;
      // A raw import from another runtime arrives untyped: the declared type keeps string methods.
      const size = userBuffer !== null && this.__ntsc_onread_callback !== null ? userBuffer.length : 65536;
      const data: string = this.__ntsc_plain_read ? __ntsc_tcp_read_fd(this.__ntsc_fd, size) : __ntsc_tcp_read(this.__ntsc_fd, size);
      const status = __ntsc_tcp_last_status();
      if (status === __NTSC_TCP_READ_DATA && userBuffer !== null && this.__ntsc_onread_callback !== null) {
        // Node's onStreamRead with a user buffer: the bytes go to the callback;
        // false stops reading until the socket is resumed.
        this.bytesRead += data.byteLength;
        this.__ntsc_touch();
        let at = 0;
        while (at < data.byteLength) {
          userBuffer[at] = data.byteAt(at);
          at += 1;
        }
        // Node's stream[kBufferCb](nread, buf): the socket is the callback's `this`
        // (the callback may pause()/resume() it). Called through a local + .call: `this.f()` is a method call.
        const onreadCallback = this.__ntsc_onread_callback;
        const keep = onreadCallback.call(this, data.byteLength, userBuffer) !== false;
        const generator = this.__ntsc_onread_generator;
        if (generator !== null) {
          const nextBuffer = generator();
          if (nextBuffer instanceof Uint8Array) this.__ntsc_onread_buffer = nextBuffer;
        }
        if (!keep) this.__ntsc_reading = false;
      } else if (status === __NTSC_TCP_READ_DATA) {
        this.bytesRead += data.byteLength;
        this.__ntsc_touch();
        const consumer = this.__ntsc_consumer;
        if (consumer !== null && this.__ntsc_only_consumer()) {
          this._readableState.dataEmitted = true;
          consumer(data);
        } else if (!this.push(__ntsc_buffer_from_byte_string(data))) {
          this.__ntsc_reading = false;
        }
      } else if (status === __NTSC_TCP_READ_EOF) {
        this.__ntsc_read_eof = true;
        this.__ntsc_reading = false;
        this.push(null);
        this.read(0);
      } else if (status === __NTSC_TCP_READ_ERROR) {
        this.destroy(__ntsc_net_system_error("read", __ntsc_tcp_last_error(), "", -1));
        return;
      }
    }
    if (!this.destroyed) this.__ntsc_watch();
  }

  /** Node: with onread (kBuffer), pause() stops reading the descriptor itself. */
  pause(): this {
    if (this.__ntsc_onread_callback !== null && !this.connecting && this.__ntsc_fd >= 0 && this.__ntsc_reading) {
      this.__ntsc_reading = false;
      if (!this.destroyed) this.__ntsc_watch();
    }
    return super.pause();
  }

  /** Node: with onread, resume() and read() start reading the descriptor again (tryReadStart). */
  resume(): this {
    this.__ntsc_onread_read_start();
    return super.resume();
  }

  read(n?: number) {
    this.__ntsc_onread_read_start();
    return super.read(n);
  }

  __ntsc_onread_read_start(): void {
    if (this.__ntsc_onread_callback === null || this.connecting || this.__ntsc_fd < 0 || this.__ntsc_reading || this.__ntsc_read_eof) return;
    this.__ntsc_reading = true;
    this.__ntsc_watch();
  }

  _read(_size: number): void {
    if (this.connecting || this.__ntsc_fd < 0) {
      this.once("connect", (): void => {
        this._read(_size);
      });
      return;
    }
    if (!this.__ntsc_reading && !this.__ntsc_read_eof) {
      this.__ntsc_reading = true;
      this.__ntsc_watch();
    }
  }

  _write(chunk: unknown, encoding: string, callback: __NtscStreamCallbackLike): void {
    if (this.connecting) {
      let pending = 0;
      if (typeof chunk === "string") {
        const encoded: string = __ntsc_buffer_encode_byte_string(chunk, encoding === "buffer" ? undefined : encoding);
        pending = encoded.byteLength;
      } else {
        pending = (chunk as Uint8Array).length;
      }
      this.__ntsc_pending_bytes += pending;
      const onClose = (): void => {
        this.__ntsc_pending_bytes -= pending;
        callback(__ntsc_net_closed_before_connection());
      };
      this.once("connect", (): void => {
        this.off("close", onClose);
        this.__ntsc_pending_bytes -= pending;
        this._write(chunk, encoding, callback);
      });
      this.once("close", onClose);
      return;
    }
    if (this.__ntsc_fd < 0) {
      const error = new Error("Socket is closed");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SOCKET_CLOSED");
      callback(error);
      return;
    }
    this.__ntsc_write_bytes(typeof chunk === "string"
      ? __ntsc_buffer_encode_byte_string(chunk, encoding === "buffer" ? undefined : encoding)
      : __ntsc_buffer_byte_string(chunk as Uint8Array), callback);
  }

  __ntsc_write_bytes(bytes: string, callback: __NtscStreamCallbackLike): void {
    this.__ntsc_touch();
    this.__ntsc_out = bytes;
    this.__ntsc_out_callback = callback;
    this.__ntsc_flush();
  }

  /**
   * What arrives goes straight to `consumer`, as bytes, while `listener` is the only one reading this socket: Node's
   * `parser.consume(handle)`. Any other reader (a second 'data' listener, 'readable', a pipe, an encoding) gets the stream.
   */
  __ntsc_consume(listener: __NtscNetListener, consumer: (bytes: string) => void): void {
    this.__ntsc_consumer_listener = listener;
    this.__ntsc_consumer = consumer;
  }

  __ntsc_only_consumer(): boolean {
    const state = this._readableState;
    if (state.flowing !== true || state.length !== 0 || state.decoder !== null || state.readableListening) return false;
    const list = this.__ntsc_events_find("data");
    return list !== undefined && list.listeners.length === 1 && list.listeners[0] === this.__ntsc_consumer_listener;
  }

  /**
   * Node's writevGeneric: every chunk corked together goes out in one write, as
   * libuv's uv_write with several buffers (an HTTP response is one segment).
   */
  _writev(chunks: { chunk: unknown; encoding: string }[], callback: __NtscStreamCallbackLike): void {
    let bytes = "";
    let index = 0;
    while (index < chunks.length) {
      const entry = chunks[index]!;
      bytes += typeof entry.chunk === "string"
        ? __ntsc_buffer_encode_byte_string(entry.chunk, entry.encoding === "buffer" ? undefined : entry.encoding)
        : __ntsc_buffer_byte_string(entry.chunk as Uint8Array);
      index += 1;
    }
    this._write(__ntsc_buffer_from_byte_string(bytes), "buffer", callback);
  }

  /** As much of the pending bytes as the kernel takes; the write callback once all of them went. */
  __ntsc_flush(): void {
    while (this.__ntsc_out.byteLength > 0 && this.__ntsc_fd >= 0) {
      const written = __ntsc_tcp_write(this.__ntsc_fd, this.__ntsc_out);
      if (written === -1) break;
      if (written < 0) {
        const failed = this.__ntsc_out_callback;
        this.__ntsc_out = "";
        this.__ntsc_out_callback = null;
        const error = __ntsc_net_system_error("write", __ntsc_tcp_last_error(), "", -1);
        if (failed !== null) failed(error);
        else this.destroy(error);
        return;
      }
      this.__ntsc_bytes_dispatched += written;
      this.__ntsc_out = this.__ntsc_out.byteSlice(written);
    }
    if (this.__ntsc_out.byteLength > 0) {
      this.__ntsc_watch();
      return;
    }
    const done = this.__ntsc_out_callback;
    this.__ntsc_out_callback = null;
    if (done !== null) done();
  }

  _final(callback: __NtscStreamCallbackLike): void {
    // Node waits for 'connect' only while connecting; a socket that never
    // connected finishes at once (test-net-end-without-connect).
    if (this.connecting) {
      this.once("connect", (): void => {
        this._final(callback);
      });
      return;
    }
    if (this.__ntsc_fd < 0) {
      callback();
      return;
    }
    // libuv shuts the write side down from the poll phase, when the descriptor
    // is writable and nothing is queued, and calls back there.
    this.__ntsc_shutdown_callback = callback;
    this.__ntsc_watch();
  }

  _destroy(error: unknown, callback: __NtscStreamCallbackLike): void {
    this.connecting = false;
    this.__ntsc_clear_timer();
    const failed = error !== undefined && error !== null;
    if (failed) this._hadError = true;
    if (this.__ntsc_fd >= 0) {
      __ntsc_loop_unwatch(this.__ntsc_fd);
      if (this.__ntsc_reset_on_close) __ntsc_tcp_reset(this.__ntsc_fd);
      else __ntsc_tcp_close(this.__ntsc_fd);
      this.__ntsc_fd = -1;
      this.__ntsc_reading = false;
      this.__ntsc_shutdown_callback = null;
      callback(failed ? error : undefined);
      // libuv's close callback: the close phase of this turn, after the error tick.
      __ntsc_process_on_close((): void => {
        this.emit("close", failed);
      }, []);
    } else {
      callback(failed ? error : undefined);
      __ntsc_net_later((): void => {
        this.emit("close", failed);
      }, []);
    }
    const server = this.__ntsc_owner;
    if (server !== null) {
      this.__ntsc_owner = null;
      server.__ntsc_connection_closed();
    }
  }

  write(chunk: unknown, encodingOrCallback?: string | __NtscStreamCallbackLike, callback?: __NtscStreamCallbackLike): boolean {
    if (this.__ntsc_after_fin && this._writableState.ending) {
      // Node's writeAfterFIN: the other end finished and so did we.
      const done = typeof encodingOrCallback === "function" ? encodingOrCallback : callback;
      const error = new Error("This socket has been ended by the other party");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "EPIPE");
      if (done !== undefined) __ntsc_net_later(done as __NtscNetListener, [error]);
      this.destroy(error);
      return false;
    }
    // Node's net.Socket has the Writable's write: its checks (null, the chunk's type).
    return super.write(chunk, encodingOrCallback, callback);
  }

  destroySoon(): void {
    if (__ntsc_stream_is_writable(this)) this.end();
    if (this._writableState.finished) this.destroy();
    else this.once("finish", (): void => {
      this.destroy();
    });
  }

  /**
   * Node: a connected socket closes with a RST (the peer reads ECONNRESET), one
   * still connecting does so once connected, and one without a connection is
   * destroyed with ERR_SOCKET_CLOSED.
   */
  resetAndDestroy(): this {
    // Node has the handle from connect() on (the lookup may still be pending here).
    if (this.__ntsc_fd >= 0 || this.connecting) {
      if (this.connecting) {
        this.once("connect", (): void => {
          this.__ntsc_reset_on_close = true;
          this.destroy();
        });
      } else {
        this.__ntsc_reset_on_close = true;
        this.destroy();
      }
    } else {
      const error = new Error("Socket is closed");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SOCKET_CLOSED");
      this.destroy(error);
    }
    return this;
  }

  /** Node's setNoDelay: `true` when omitted; before the descriptor exists it is remembered and applied at connect. */
  setNoDelay(noDelay?: boolean): this {
    const enable = noDelay === undefined ? true : noDelay ? true : false;
    if (this.__ntsc_fd >= 0 && enable !== this.__ntsc_no_delay) __ntsc_tcp_set_no_delay(this.__ntsc_fd, enable);
    this.__ntsc_no_delay = enable;
    return this;
  }

  /** Node's setKeepAlive: the delay is milliseconds, truncated to seconds; remembered like setNoDelay. */
  setKeepAlive(enable?: boolean, initialDelay?: number): this {
    const on = enable ? true : false;
    const delay = initialDelay === undefined ? 0 : (initialDelay / 1000) | 0;
    if (this.__ntsc_fd >= 0 && (on !== this.__ntsc_keep_alive || (on && delay !== this.__ntsc_keep_alive_delay))) {
      __ntsc_tcp_set_keep_alive(this.__ntsc_fd, on, delay);
    }
    this.__ntsc_keep_alive = on;
    this.__ntsc_keep_alive_delay = delay;
    return this;
  }

  /** What was remembered (or given as options) goes to the new descriptor: a connected or accepted socket, as Node's afterConnect/onconnection. */
  __ntsc_apply_options(): void {
    if (this.__ntsc_no_delay) __ntsc_tcp_set_no_delay(this.__ntsc_fd, true);
    if (this.__ntsc_keep_alive) __ntsc_tcp_set_keep_alive(this.__ntsc_fd, true, this.__ntsc_keep_alive_delay);
  }

  /** Idle timeout: 'timeout' after `ms` without reads or writes (the timer has no ref, as in Node). */
  /** stream_base_commons' setStreamTimeout: getTimerDuration (a number, non-negative, finite; above TIMEOUT_MAX truncated with a warning) and a function callback. */
  setTimeout(msecs: number, callback?: () => void): this {
    if (this.destroyed) return this;
    // Node keeps the value as given (before validation and truncation).
    this.timeout = msecs;
    const value: unknown = msecs;
    if (typeof value !== "number") throw __ntsc_errors_invalid_arg_type("msecs", "of type number", value);
    if (value < 0 || value !== value || value === Infinity) throw __ntsc_errors_out_of_range("msecs", "a non-negative finite number", value);
    const callbackValue: unknown = callback;
    if (callbackValue !== undefined && typeof callbackValue !== "function") {
      throw __ntsc_errors_invalid_arg_type("callback", "of type function", callbackValue);
    }
    let ms = value;
    if (ms > 2147483647) {
      __ntsc_process_emit_warning(ms + " does not fit into a 32-bit signed integer.\nTimer duration was truncated to 2147483647.", "TimeoutOverflowWarning");
      ms = 2147483647;
    }
    if (ms === 0) {
      // The timer stays for the next setTimeout, which may well ask for the same time: a kept-alive HTTP connection does, at
      // every response. If none comes, it fires once and finds nothing to do.
      if (callback !== undefined) this.removeListener("timeout", callback);
      return this;
    }
    if (this.__ntsc_timer !== null && !this.__ntsc_timer_fired && this.__ntsc_timer_ms === ms) {
      this.__ntsc_timer.refresh();
    } else {
      this.__ntsc_clear_timer();
      this.__ntsc_arm_timer();
    }
    if (callback !== undefined) this.once("timeout", callback);
    return this;
  }

  __ntsc_arm_timer(): void {
    this.__ntsc_timer_fired = false;
    this.__ntsc_timer_ms = this.timeout > 2147483647 ? 2147483647 : this.timeout;
    const timer = __ntsc_net_set_timeout((): void => {
      this.__ntsc_timer_fired = true;
      if (!this.destroyed && this.timeout > 0) this.emit("timeout");
    }, this.__ntsc_timer_ms);
    timer.unref();
    this.__ntsc_timer = timer;
  }

  __ntsc_clear_timer(): void {
    if (this.__ntsc_timer !== null) {
      __ntsc_net_clear_timeout(this.__ntsc_timer);
      this.__ntsc_timer = null;
    }
  }

  /** Activity restarts the idle timeout (Node: _unrefTimer refreshes it, also after it fired). */
  __ntsc_touch(): void {
    if (this.__ntsc_timer === null || this.timeout <= 0) return;
    if (this.__ntsc_timer_fired) this.__ntsc_arm_timer();
    else this.__ntsc_timer.refresh();
  }

  ref(): this {
    this.__ntsc_refed = true;
    if (this.__ntsc_fd >= 0) __ntsc_loop_set_ref(this.__ntsc_fd, true);
    return this;
  }

  unref(): this {
    this.__ntsc_refed = false;
    if (this.__ntsc_fd >= 0) __ntsc_loop_set_ref(this.__ntsc_fd, false);
    return this;
  }

  address(): { address: string; family: string; port: number } | Record<string, never> {
    if (this.__ntsc_fd < 0) return {};
    return { address: this.localAddress ?? "", family: this.localFamily ?? "IPv4", port: this.localPort ?? 0 };
  }
}

/** A connected socket for an accepted descriptor (the server side): reading starts at once, as in Node. */
export function __ntsc_net_adopt(fd: number, allowHalfOpen?: boolean, pauseOnConnect?: boolean): __ntsc_net_Socket {
  const socket = new __ntsc_net_Socket({ allowHalfOpen: allowHalfOpen === true });
  socket.__ntsc_open(fd);
  if (pauseOnConnect === true) {
    // Node's pauseOnCreate: nothing is read from the descriptor until resume().
    socket._readableState.flowing = false;
  } else {
    socket.read(0);
  }
  socket.__ntsc_watch();
  return socket;
}

/**
 * A child's stdio end (native:child_process): Node's net.Socket({ handle,
 * readable }) over the parent's side of an AF_UNIX pair. A readable end starts
 * reading at once, as Node's socket with a handle does.
 */
export function __ntsc_net_adopt_pipe(fd: number, readable: boolean): __ntsc_net_Socket {
  const socket = new __ntsc_net_Socket({ readable });
  socket.__ntsc_open(fd);
  if (readable) socket.read(0);
  socket.__ntsc_watch();
  return socket;
}

/**
 * process.stdin over a pipe, a socket or a terminal (Node's getStdin:
 * net.Socket({ fd, readable: true, writable: false, manualStart: true })):
 * nothing is read until a consumer asks, so an unread stdin does not keep the
 * process alive. `kind` is the descriptor's uv_guess_handle type.
 */
export function __ntsc_net_adopt_stdin(fd: number, kind: string): __ntsc_net_Socket {
  const socket = new __ntsc_net_Socket({ readable: true, writable: false });
  if (kind === "TCP" || (kind === "PIPE" && __ntsc_tcp_is_unix(fd))) {
    socket.__ntsc_open(fd);
  } else {
    socket.__ntsc_fd = fd;
    socket.connecting = false;
    socket.__ntsc_plain_read = true;
  }
  if (kind === "TTY") __ntsc_net_set_field(socket as unknown as Record<string, unknown>, "isTTY", true);
  // Node: once paused (one tick later), a stdin nobody reads stops reading, so the process can end.
  socket.on("pause", (): void => {
    __ntsc_net_later((): void => {
      if (socket.destroyed || !socket.__ntsc_reading || socket._readableState.flowing === true) return;
      socket.__ntsc_reading = false;
      socket.__ntsc_watch();
    }, []);
  });
  return socket;
}

// --- server ------------------------------------------------------------------------

class __ntsc_net_Server extends EventEmitter {
  listening: boolean;
  /** Node: undefined (no limit) until set; 0 drops every connection. */
  maxConnections: number | undefined;
  __ntsc_fd: number;
  __ntsc_host: string;
  /** The AF_UNIX path of a pipe server; empty for TCP. */
  __ntsc_path: string;
  __ntsc_connections: number;
  __ntsc_closing: boolean;
  __ntsc_sockets: __ntsc_net_Socket[];
  __ntsc_refed: boolean;
  /** Who receives an accepted socket: the 'connection' event, or the http server. */
  __ntsc_on_socket: ((socket: __ntsc_net_Socket) => void) | null;
  /** Node's server.allowHalfOpen: the accepted sockets keep their writable side after 'end'. */
  allowHalfOpen: boolean;
  /** Node's server.pauseOnConnect: accepted sockets start paused. */
  pauseOnConnect: boolean;
  /** Node's server options: accepted sockets refuse blocked peers and start with these socket options (delay in seconds). */
  blockList: __ntsc_net_BlockList | null;
  noDelay: boolean;
  keepAlive: boolean;
  keepAliveInitialDelay: number;

  constructor(optionsOrListener?: unknown, listener?: __NtscNetListener) {
    // Node's Server(options, listener): options are a listener, an object or nothing.
    if (optionsOrListener !== undefined && optionsOrListener !== null && typeof optionsOrListener !== "function" && typeof optionsOrListener !== "object") {
      throw __ntsc_errors_invalid_arg_type("options", "of type object", optionsOrListener);
    }
    super();
    this.listening = false;
    this.maxConnections = undefined;
    this.__ntsc_fd = -1;
    this.__ntsc_host = "";
    this.__ntsc_path = "";
    this.__ntsc_connections = 0;
    this.__ntsc_closing = false;
    this.__ntsc_sockets = [];
    this.__ntsc_refed = true;
    this.__ntsc_on_socket = null;
    this.allowHalfOpen = __ntsc_net_option(optionsOrListener, "allowHalfOpen") === true;
    this.pauseOnConnect = __ntsc_net_option(optionsOrListener, "pauseOnConnect") === true;
    this.blockList = __ntsc_net_block_list_option(optionsOrListener);
    this.noDelay = __ntsc_net_option(optionsOrListener, "noDelay") ? true : false;
    this.keepAlive = __ntsc_net_option(optionsOrListener, "keepAlive") ? true : false;
    this.keepAliveInitialDelay = __ntsc_net_keep_alive_delay(optionsOrListener);
    const connection = typeof optionsOrListener === "function" ? optionsOrListener as __NtscNetListener : listener;
    if (connection !== undefined) this.on("connection", connection);
  }

  /**
   * Node's Server[EventEmitter.captureRejectionSymbol] (captureRejections): a
   * 'connection' listener's rejected promise destroys that socket; any other
   * event's is the server's 'error'.
   */
  __ntsc_capture_rejection(error: unknown, event: string, socket?: unknown): void {
    if (event === "connection" && socket instanceof __ntsc_net_Socket) socket.destroy(error);
    else this.emit("error", error);
  }

  listen(...args: unknown[]): this {
    if (this.listening) {
      const error = new Error("Listen method has been called more than once without closing.");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SERVER_ALREADY_LISTEN");
      throw error;
    }
    let port = 0;
    let host = "";
    let path = "";
    let listenFlags = 0;
    // Node: an `fd` option wins over port and path; it adopts that descriptor.
    const fdOption = args.length > 0 ? __ntsc_net_option(args[0], "fd") : undefined;
    const listenFd = typeof fdOption === "number" && fdOption >= 0 ? fdOption : -1;
    let callback: __NtscNetListener | undefined = undefined;
    let index = 0;
    while (index < args.length) {
      const arg = args[index];
      if (typeof arg === "function") callback = arg as __NtscNetListener;
      else if (index === 0 && typeof arg === "object" && arg !== null) {
        const optionPath = __ntsc_net_option(arg, "path");
        if (typeof optionPath === "string" && optionPath.byteLength > 0) path = optionPath;
        const optionPort = __ntsc_net_option(arg, "port");
        // Node's listen: a number or string port wins; a null or undefined `port` key listens on a random one (0); without
        // a usable port, a path or an fd the options are ERR_INVALID_ARG_VALUE ("must have port or path" when both keys are absent).
        if (typeof optionPort === "number" || typeof optionPort === "string") {
          port = __ntsc_net_parse_port(optionPort);
          path = ""; // the port takes precedence over the path
        } else if (path.byteLength === 0 && !("port" in arg && (optionPort === undefined || optionPort === null))) {
          const optionFd = __ntsc_net_option(arg, "fd");
          if (typeof optionFd !== "number" || optionFd < 0) {
            throw __ntsc_errors_invalid_arg_value("options", "{ ... }", "port" in arg || "path" in arg ? "is invalid" : "must have the property \"port\" or \"path\"");
          }
        }
        const optionHost = __ntsc_net_option(arg, "host");
        if (typeof optionHost === "string") host = optionHost;
        // Node: the IPv6 socket without IPv4 (IPV6_V6ONLY), and SO_REUSEPORT.
        if (__ntsc_net_option(arg, "ipv6Only")) listenFlags |= __ntsc_tcp_listen_ipv6_only();
        if (__ntsc_net_option(arg, "reusePort")) listenFlags |= __ntsc_tcp_listen_reuse_port();
      } else if (index === 0 && __ntsc_net_is_pipe_name(arg)) path = arg as string;
      else if (index === 0 && arg !== undefined && arg !== null) {
        if (typeof arg !== "number" && typeof arg !== "string") throw __ntsc_errors_invalid_arg_value("options", __ntsc_net_inspect(arg), "is invalid");
        port = __ntsc_net_parse_port(arg);
      }
      else if (index === 1 && typeof arg === "string") host = arg;
      index += 1;
    }
    // Node's addServerAbortSignalOption: the server closes when `signal` aborts (a tick later when it already has).
    const signal = args.length > 0 && typeof args[0] === "object" && args[0] !== null ? __ntsc_net_option(args[0], "signal") : undefined;
    if (signal !== undefined) {
      __ntsc_stream_validate_signal(signal, "options.signal");
      if (__ntsc_stream_signal_state(signal) > 0) {
        __ntsc_process_queue_tick((): void => { this.close(); }, []);
      } else {
        const remove = __ntsc_stream_on_abort(signal, (): void => { this.close(); });
        this.once("close", (): void => { remove(); });
      }
    }
    if (listenFd >= 0) {
      path = "";
      port = 0;
    }
    // Node validatePort: NaN and non-integers are out of range too (`NaN < 0` is false, so the negated form).
    if (path.byteLength === 0 && !(port >= 0 && port <= 65535 && port === Math.floor(port))) {
      const error = new RangeError("options.port should be >= 0 and < 65536. Received " + port + ".");
      __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SOCKET_BAD_PORT");
      throw error;
    }
    if (callback !== undefined) this.once("listening", callback);
    const fd = listenFd >= 0 ? __ntsc_tcp_listen_fd(listenFd, 511)
      : path.byteLength > 0 ? __ntsc_tcp_listen_unix(path, 511) : __ntsc_tcp_listen(host, port, 511, listenFlags);
    if (fd < 0) {
      const error = listenFd >= 0 ? __ntsc_net_system_error("listen", __ntsc_tcp_last_error(), "", -1)
        : path.byteLength > 0
        ? __ntsc_net_system_error("listen", __ntsc_tcp_last_error(), path, -1)
        : __ntsc_net_system_error("listen", __ntsc_tcp_last_error(), host.byteLength > 0 ? host : "::", port);
      __ntsc_net_later((): void => {
        this.emit("error", error);
      }, []);
      return this;
    }
    this.__ntsc_fd = fd;
    // The bound address, as Node reports it: "::" for a dual-stack listen.
    this.__ntsc_host = path.byteLength > 0 ? path : __ntsc_tcp_local_address(fd);
    this.__ntsc_path = path;
    this.__ntsc_closing = false;
    this.listening = true;
    __ntsc_loop_watch(fd, true, false, (): void => {
      this.__ntsc_accept();
    });
    if (!this.__ntsc_refed) __ntsc_loop_set_ref(fd, false);
    __ntsc_net_later((): void => {
      // Node's emitListeningNT: a close() before this tick means no 'listening'.
      if (!this.listening || this.__ntsc_fd !== fd) return;
      this.emit("listening");
    }, []);
    return this;
  }

  __ntsc_accept(): void {
    while (this.listening) {
      const fd = __ntsc_tcp_accept(this.__ntsc_fd);
      if (fd < 0) return;
      const limit = this.maxConnections;
      if (limit !== undefined && limit !== null && this.__ntsc_connections >= limit) {
        // Node's 'drop' data: both ends of the refused connection.
        const data = {
          localAddress: __ntsc_tcp_local_address(fd),
          localPort: __ntsc_tcp_local_port(fd),
          localFamily: __ntsc_tcp_local_family(fd),
          remoteAddress: __ntsc_tcp_remote_address(fd),
          remotePort: __ntsc_tcp_remote_port(fd),
          remoteFamily: __ntsc_tcp_remote_family(fd),
        };
        __ntsc_tcp_close(fd);
        this.emit("drop", data);
        continue;
      }
      // Node's onconnection: a peer the blockList matches (or one without an IP address) is closed without a trace, no 'drop'.
      if (this.blockList !== null && !__ntsc_tcp_is_unix(fd)) {
        const peer = __ntsc_tcp_remote_address(fd);
        const type = __ntsc_net_isIP(peer);
        if (type === 0 || this.blockList.check(peer, type === 6 ? "ipv6" : "ipv4")) {
          __ntsc_tcp_close(fd);
          continue;
        }
      }
      const socket = __ntsc_net_adopt(fd, this.allowHalfOpen, this.pauseOnConnect);
      socket.__ntsc_no_delay = this.noDelay;
      socket.__ntsc_keep_alive = this.keepAlive;
      socket.__ntsc_keep_alive_delay = this.keepAliveInitialDelay;
      socket.__ntsc_apply_options();
      socket.server = this;
      socket.__ntsc_owner = this;
      this.__ntsc_connections += 1;
      __ntsc_array_push_native(this.__ntsc_sockets, socket);
      if (this.__ntsc_on_socket !== null) this.__ntsc_on_socket(socket);
      else this.emit("connection", socket);
    }
  }

  /** Node: Socket._destroy decrements the server's connections and emits its 'close' once drained. */
  __ntsc_connection_closed(): void {
    this.__ntsc_connections -= 1;
    this.__ntsc_maybe_closed();
  }

  __ntsc_maybe_closed(): void {
    if (this.__ntsc_closing && !this.listening && this.__ntsc_connections === 0) {
      this.__ntsc_closing = false;
      __ntsc_net_later((): void => {
        this.emit("close");
      }, []);
    }
  }

  address(): { address: string; family: string; port: number } | string | null {
    if (!this.listening) return null;
    // A pipe server's address is its path.
    if (this.__ntsc_path.byteLength > 0) return this.__ntsc_path;
    return { address: this.__ntsc_host, family: __ntsc_tcp_local_family(this.__ntsc_fd), port: __ntsc_tcp_local_port(this.__ntsc_fd) };
  }

  close(callbackArg?: (error?: unknown) => void): this {
    // Node: a callback that is not a function is ignored.
    const callback = typeof callbackArg === "function" ? callbackArg : undefined;
    if (!this.listening && !this.__ntsc_closing) {
      if (callback !== undefined) {
        const error = new Error("Server is not running.");
        __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", "ERR_SERVER_NOT_RUNNING");
        __ntsc_net_later(callback as __NtscNetListener, [error]);
      }
      return this;
    }
    if (callback !== undefined) this.once("close", callback);
    if (this.listening) {
      __ntsc_loop_unwatch(this.__ntsc_fd);
      // libuv unlinks a pipe's file before closing it.
      if (this.__ntsc_path.byteLength > 0) __ntsc_tcp_unlink(this.__ntsc_path);
      __ntsc_tcp_close(this.__ntsc_fd);
      this.listening = false;
    }
    this.__ntsc_closing = true;
    this.__ntsc_maybe_closed();
    return this;
  }

  getConnections(callback: (error: Error | null, count: number) => void): this {
    const count = this.__ntsc_connections;
    __ntsc_net_later((): void => {
      callback(null, count);
    }, []);
    return this;
  }

  ref(): this {
    this.__ntsc_refed = true;
    if (this.listening) __ntsc_loop_set_ref(this.__ntsc_fd, true);
    return this;
  }

  unref(): this {
    this.__ntsc_refed = false;
    if (this.listening) __ntsc_loop_set_ref(this.__ntsc_fd, false);
    return this;
  }
}

function __ntsc_net_createServer(optionsOrListener?: unknown, listener?: __NtscNetListener): __ntsc_net_Server {
  return new __ntsc_net_Server(optionsOrListener, listener);
}

/** A numeric option, or undefined (the stream's default). */
function __ntsc_net_number_option(options: unknown, name: string): number | undefined {
  const value = __ntsc_net_option(options, name);
  return typeof value === "number" ? value : undefined;
}

/**
 * A socket's `signal` option (also native:tls's): Node's Duplex binds it
 * (destroy with AbortError on abort), then addClientAbortSignalOption marks
 * _aborted, a tick later.
 */
export function __ntsc_net_bind_signal(socket: __ntsc_net_Socket, signal: unknown): void {
  __ntsc_stream_validate_signal(signal, "signal");
  __ntsc_stream_add_abort_signal(signal, socket, (error: unknown): void => { socket.destroy(error); });
  if (__ntsc_stream_signal_state(signal) > 0) {
    // Node's initSocketHandle runs _undestroy() after the Duplex: a socket whose
    // signal had already aborted is not `destroyed`, though its 'error' and 'close' still come.
    __ntsc_stream_undestroy(socket);
    __ntsc_process_queue_tick((): void => { socket._aborted = true; }, []);
    return;
  }
  __ntsc_process_queue_tick((): void => {
    const remove = __ntsc_stream_on_abort(signal, (): void => {
      remove();
      socket._aborted = true;
    });
  }, []);
}

function __ntsc_net_connect(...args: unknown[]): __ntsc_net_Socket {
  const first = args.length > 0 ? args[0] : undefined;
  const socket = new __ntsc_net_Socket({
    allowHalfOpen: __ntsc_net_option(first, "allowHalfOpen") === true,
    onread: __ntsc_net_option(first, "onread"),
    highWaterMark: __ntsc_net_number_option(first, "highWaterMark"),
    readableHighWaterMark: __ntsc_net_number_option(first, "readableHighWaterMark"),
    writableHighWaterMark: __ntsc_net_number_option(first, "writableHighWaterMark"),
    // Node: new Socket(options) — the signal and the object-mode options it refuses too.
    signal: __ntsc_net_option(first, "signal"),
    blockList: __ntsc_net_option(first, "blockList"),
    noDelay: __ntsc_net_option(first, "noDelay"),
    keepAlive: __ntsc_net_option(first, "keepAlive"),
    keepAliveInitialDelay: __ntsc_net_option(first, "keepAliveInitialDelay"),
    objectMode: __ntsc_net_option(first, "objectMode"),
    readableObjectMode: __ntsc_net_option(first, "readableObjectMode"),
    writableObjectMode: __ntsc_net_option(first, "writableObjectMode"),
  });
  // Node: `if (options.timeout) socket.setTimeout(options.timeout)` before connecting.
  const timeout = __ntsc_net_option(first, "timeout");
  if (timeout) socket.setTimeout(timeout as number);
  socket.connect(...args);
  return socket;
}

// Node's happy-eyeballs defaults (net.getDefaultAutoSelectFamily...): kept and
// validated as in Node; connections here do not race families (no DNS lookup).
let __ntsc_net_auto_select_family = true;
let __ntsc_net_auto_select_family_timeout = 250;
let __ntsc_net_flags_read = false;

/**
 * Node's process flags for these defaults, read from NODE_OPTIONS (Node accepts
 * them there too): --[no-]network-family-autoselection and
 * --network-family-autoselection-attempt-timeout=N (KNOWN_ISSUES §136).
 */
function __ntsc_net_read_flags(): void {
  if (__ntsc_net_flags_read) return;
  __ntsc_net_flags_read = true;
  const raw = __ntsc_process_env_value("NODE_OPTIONS");
  if (raw === undefined) return;
  // Declared string: the raw function is untyped here (string methods lower by the declared type).
  const options: string = raw;
  let start = 0;
  let cursor = 0;
  while (cursor <= options.byteLength) {
    if (cursor === options.byteLength || options.byteAt(cursor) === 32) {
      const part = options.byteSlice(start, cursor);
      if (part === "--no-network-family-autoselection") __ntsc_net_auto_select_family = false;
      if (part === "--network-family-autoselection") __ntsc_net_auto_select_family = true;
      const prefix = "--network-family-autoselection-attempt-timeout=";
      if (part.byteLength > prefix.byteLength && part.byteSlice(0, prefix.byteLength) === prefix) {
        let value = 0;
        let at = prefix.byteLength;
        let digits = true;
        while (at < part.byteLength) {
          const code = part.byteAt(at);
          if (code < 48 || code > 57) {
            digits = false;
            break;
          }
          value = value * 10 + (code - 48);
          at += 1;
        }
        if (digits && value > 0) __ntsc_net_auto_select_family_timeout = value < 10 ? 10 : value;
      }
      start = cursor + 1;
    }
    cursor += 1;
  }
}

function __ntsc_net_arg_error(code: string, message: string, range: boolean): Error {
  const error = range ? new RangeError(message) : new TypeError(message);
  __ntsc_net_set_field(error as unknown as Record<string, unknown>, "code", code);
  return error;
}

function __ntsc_net_getDefaultAutoSelectFamily(): boolean {
  __ntsc_net_read_flags();
  return __ntsc_net_auto_select_family;
}

function __ntsc_net_setDefaultAutoSelectFamily(value: unknown): void {
  if (typeof value !== "boolean") {
    throw __ntsc_net_arg_error("ERR_INVALID_ARG_TYPE", "The \"value\" argument must be of type boolean. Received " + __ntsc_errors_received(value), false);
  }
  __ntsc_net_read_flags();
  __ntsc_net_auto_select_family = value;
}

function __ntsc_net_getDefaultAutoSelectFamilyAttemptTimeout(): number {
  __ntsc_net_read_flags();
  return __ntsc_net_auto_select_family_timeout;
}

/** Node: an int32 >= 1; below 10 it becomes 10. */
function __ntsc_net_setDefaultAutoSelectFamilyAttemptTimeout(value: unknown): void {
  if (typeof value !== "number") {
    throw __ntsc_net_arg_error("ERR_INVALID_ARG_TYPE", "The \"value\" argument must be of type number. Received " + __ntsc_errors_received(value), false);
  }
  if (Math.floor(value) !== value) {
    throw __ntsc_net_arg_error("ERR_OUT_OF_RANGE", "The value of \"value\" is out of range. It must be an integer. Received " + value, true);
  }
  if (value < 1 || value > 2147483647) {
    throw __ntsc_net_arg_error("ERR_OUT_OF_RANGE", "The value of \"value\" is out of range. It must be >= 1 && <= 2147483647. Received " + value, true);
  }
  __ntsc_net_read_flags();
  __ntsc_net_auto_select_family_timeout = value < 10 ? 10 : value;
}

let __ntsc_net_warn_simultaneous_accepts = true;

/** Deprecated (DEP0121): outside Windows it only warns, once, as in Node. */
function __ntsc_net_setSimultaneousAccepts(): void {
  if (__ntsc_net_warn_simultaneous_accepts) {
    __ntsc_process_emit_warning("net._setSimultaneousAccepts() is deprecated and will be removed.", "DeprecationWarning", "DEP0121");
    __ntsc_net_warn_simultaneous_accepts = false;
  }
}

const __ntsc_net = {
  _setSimultaneousAccepts: __ntsc_net_setSimultaneousAccepts,
  BlockList: __ntsc_net_BlockList,
  Server: __ntsc_net_Server,
  Socket: __ntsc_net_Socket,
  SocketAddress: __ntsc_net_SocketAddress,
  Stream: __ntsc_net_Socket,
  createServer: __ntsc_net_createServer,
  connect: __ntsc_net_connect,
  createConnection: __ntsc_net_connect,
  isIP: __ntsc_net_isIP,
  isIPv4: __ntsc_net_isIPv4,
  isIPv6: __ntsc_net_isIPv6,
  getDefaultAutoSelectFamily: __ntsc_net_getDefaultAutoSelectFamily,
  setDefaultAutoSelectFamily: __ntsc_net_setDefaultAutoSelectFamily,
  getDefaultAutoSelectFamilyAttemptTimeout: __ntsc_net_getDefaultAutoSelectFamilyAttemptTimeout,
  setDefaultAutoSelectFamilyAttemptTimeout: __ntsc_net_setDefaultAutoSelectFamilyAttemptTimeout,
};

export {
  __ntsc_net_setSimultaneousAccepts as _setSimultaneousAccepts,
  __ntsc_net_BlockList as BlockList,
  __ntsc_net_Server as Server,
  __ntsc_net_Socket as Socket,
  // Node's legacy alias: `new net.Stream()` is a Socket.
  __ntsc_net_Socket as Stream,
  __ntsc_net_SocketAddress as SocketAddress,
  __ntsc_net_connect as connect,
  __ntsc_net_connect as createConnection,
  __ntsc_net_createServer as createServer,
  __ntsc_net_isIP as isIP,
  __ntsc_net_isIPv4 as isIPv4,
  __ntsc_net_isIPv6 as isIPv6,
  __ntsc_net_getDefaultAutoSelectFamily as getDefaultAutoSelectFamily,
  __ntsc_net_setDefaultAutoSelectFamily as setDefaultAutoSelectFamily,
  __ntsc_net_getDefaultAutoSelectFamilyAttemptTimeout as getDefaultAutoSelectFamilyAttemptTimeout,
  __ntsc_net_setDefaultAutoSelectFamilyAttemptTimeout as setDefaultAutoSelectFamilyAttemptTimeout,
  __ntsc_net_Server,
  __ntsc_net_Socket,
  __ntsc_net_connect,
  __ntsc_net_isIP,
};
export default __ntsc_net;
