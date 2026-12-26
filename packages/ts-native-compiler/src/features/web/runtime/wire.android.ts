/**
 * A wire on Android: a Socket of Java, in TLS a SSLSocket of the system's
 * factory, whose certificate and host name are always checked.
 */
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize } from "native:ffi";
import { mem } from "native:mem";
import {
  __ntsc_web_java_do, __ntsc_web_java_enter, __ntsc_web_java_find, __ntsc_web_java_give, __ntsc_web_java_leave, __ntsc_web_java_prepare,
  __ntsc_web_java_set, __ntsc_web_java_start, __ntsc_web_java_string, __ntsc_web_java_type,
} from "./java-names.ts";
import { WEB_DATA } from "./records.ts";

const __ntsc_web_wire_c = foreign.lib("c");
const __ntsc_web_wire_random = __ntsc_web_wire_c.fn<() => u32>("arc4random");
const __ntsc_web_wire_push = __ntsc_web_wire_c.fn<(box: ptr, kind: u32, aux: i32, bytes: ptr, length: usize) => void>("ntsc_web_out");

let __ntsc_web_socket_type = 0;
let __ntsc_web_socket_new = 0;
let __ntsc_web_socket_no_delay = 0;
let __ntsc_web_tls_type = 0;
let __ntsc_web_tls_default = 0;

function __ntsc_web_start_socket(): void {
  const table = __ntsc_web_java_prepare();
  const socket = __ntsc_web_java_type("java/net/Socket");
  const address = __ntsc_web_java_type("java/net/InetSocketAddress");
  // The order of java.ts.
  mem.writeUsize(table, 104, __ntsc_web_java_find(socket, "connect", "(Ljava/net/SocketAddress;)V", false));
  mem.writeUsize(table, 112, __ntsc_web_java_find(socket, "getInputStream", "()Ljava/io/InputStream;", false));
  mem.writeUsize(table, 120, __ntsc_web_java_find(socket, "getOutputStream", "()Ljava/io/OutputStream;", false));
  mem.writeUsize(table, 128, __ntsc_web_java_find(socket, "close", "()V", false));
  mem.writeUsize(table, 136, address);
  mem.writeUsize(table, 144, __ntsc_web_java_find(address, "<init>", "(Ljava/lang/String;I)V", false));
  __ntsc_web_socket_new = __ntsc_web_java_find(socket, "<init>", "()V", false);
  __ntsc_web_socket_no_delay = __ntsc_web_java_find(socket, "setTcpNoDelay", "(Z)V", false);
  __ntsc_web_socket_type = socket;
}

function __ntsc_web_start_tls(): void {
  const table = __ntsc_web_java_prepare();
  const factory = __ntsc_web_java_type("javax/net/ssl/SSLSocketFactory");
  const socket = __ntsc_web_java_type("javax/net/ssl/SSLSocket");
  mem.writeUsize(table, 152, __ntsc_web_java_find(factory, "createSocket", "(Ljava/net/Socket;Ljava/lang/String;IZ)Ljava/net/Socket;", false));
  mem.writeUsize(table, 160, __ntsc_web_java_find(socket, "getSSLParameters", "()Ljavax/net/ssl/SSLParameters;", false));
  mem.writeUsize(table, 168, __ntsc_web_java_find(socket, "setSSLParameters", "(Ljavax/net/ssl/SSLParameters;)V", false));
  mem.writeUsize(table, 176, __ntsc_web_java_find(__ntsc_web_java_type("javax/net/ssl/SSLParameters"),
    "setEndpointIdentificationAlgorithm", "(Ljava/lang/String;)V", false));
  mem.writeUsize(table, 184, __ntsc_web_java_find(socket, "startHandshake", "()V", false));
  __ntsc_web_tls_default = __ntsc_web_java_find(factory, "getDefault", "()Ljavax/net/SocketFactory;", true);
  __ntsc_web_tls_type = factory;
}

export function __ntsc_web_wire_open(box: number, host: string, port: string, secure: boolean): void {
  if (__ntsc_web_socket_type === 0) __ntsc_web_start_socket();
  if (secure && __ntsc_web_tls_type === 0) __ntsc_web_start_tls();
  __ntsc_web_java_enter();
  try {
    const socket = __ntsc_web_java_do(3, __ntsc_web_socket_type, __ntsc_web_socket_new, 0, 0);
    __ntsc_web_java_do(0, socket, __ntsc_web_socket_no_delay, 1, 0);
    __ntsc_web_java_give(box, 8, __ntsc_web_java_string(host));
    __ntsc_web_java_set(box, 2, Number(port));
    if (secure) {
      __ntsc_web_java_give(box, 24, __ntsc_web_java_do(4, __ntsc_web_tls_type, __ntsc_web_tls_default, 0, 0));
      __ntsc_web_java_give(box, 32, __ntsc_web_java_string("HTTPS"));
    }
    __ntsc_web_java_give(box, 0, socket);
    if (__ntsc_web_java_start(foreign.symbolAddress("ntsc_web_java_wire_out"), box) === 0 ||
      __ntsc_web_java_start(foreign.symbolAddress("ntsc_web_java_wire"), box) === 0) throw new TypeError("No thread for the connection");
  } finally {
    __ntsc_web_java_leave();
  }
}

export function __ntsc_web_wire_send(box: number, address: number, length: number): void {
  __ntsc_web_wire_push(box, WEB_DATA, 0, address, length);
}

/** The thread that reads waits for room by itself. */
export function __ntsc_web_wire_resume(_box: number): void {}

/** The thread that sends ends the connection when it sees the box closed. */
export function __ntsc_web_wire_close(_box: number): void {}

export function __ntsc_web_wire_bits(): number {
  return __ntsc_web_wire_random();
}
