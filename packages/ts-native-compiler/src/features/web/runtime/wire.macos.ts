/**
 * A wire: a connection of bytes, plain or TLS, through Network.framework, the
 * system's own on Apple systems. The certificate and its name are checked by
 * the system, and nothing here turns that off.
 *
 * What comes is posted to the box (records.ts): WEB_HEAD when it is connected,
 * WEB_DATA, WEB_WRITTEN for each send, WEB_END, WEB_ERROR.
 */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_web_room } from "./source.ts";
import "./wire-apple.ts";

const __ntsc_web_wire_c = foreign.lib("c");
const __ntsc_web_wire_dlopen = __ntsc_web_wire_c.fn<(name: utf8, flags: i32) => ptr>("dlopen");
const __ntsc_web_wire_dlsym = __ntsc_web_wire_c.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const __ntsc_web_wire_random = __ntsc_web_wire_c.fn<() => u32>("arc4random");
const __ntsc_web_wire_set_table = __ntsc_web_wire_c.fn<(table: ptr) => void>("ntsc_web_wire_table");
const __ntsc_web_wire_start = __ntsc_web_wire_c.fn<(box: ptr, connection: ptr) => void>("ntsc_web_wire_start");
const __ntsc_web_wire_push = __ntsc_web_wire_c.fn<(box: ptr, bytes: ptr, length: usize) => void>("ntsc_web_wire_send");
const __ntsc_web_wire_more = __ntsc_web_wire_c.fn<(box: ptr) => void>("ntsc_web_wire_more");
const __ntsc_web_wire_shut = __ntsc_web_wire_c.fn<(box: ptr) => void>("ntsc_web_wire_shut");
const __ntsc_web_wire_name2 = foreign.indirect<(a: utf8, b: utf8) => ptr>();
const __ntsc_web_wire_queue = foreign.indirect<(name: utf8, kind: ptr) => ptr>();
const __ntsc_web_wire_make = foreign.indirect<(a: ptr, b: ptr) => ptr>();
const __ntsc_web_wire_set = foreign.indirect<(a: ptr, b: ptr) => void>();
const __ntsc_web_wire_release = foreign.indirect<(a: ptr) => void>();

let __ntsc_web_wire_library = 0;

function __ntsc_web_wire_symbol(name: string): number {
  const address = mem.addr(__ntsc_web_wire_dlsym(__ntsc_web_wire_library, name));
  if (address === 0) throw new TypeError("Network.framework has no " + name);
  return address;
}

function __ntsc_web_wire_prepare(): void {
  // RTLD_LAZY; the framework is in the system's shared cache.
  __ntsc_web_wire_library = mem.addr(__ntsc_web_wire_dlopen("/System/Library/Frameworks/Network.framework/Network", 1));
  if (__ntsc_web_wire_library === 0) throw new TypeError("Network.framework is not available");
  const table = __ntsc_web_room(160);
  // What the system needs to know of a block: its size, and the functions that copy and dispose of what it has.
  const descriptor = table + 128;
  mem.writeUsize(descriptor, 8, 40);
  mem.writeUsize(descriptor, 16, foreign.symbolAddress("ntsc_web_wire_block_copy"));
  mem.writeUsize(descriptor, 24, foreign.symbolAddress("ntsc_web_wire_block_dispose"));
  // The order of wire-apple.ts.
  mem.writeUsize(table, 0, __ntsc_web_wire_symbol("_NSConcreteStackBlock"));
  mem.writeUsize(table, 8, descriptor);
  mem.writeUsize(table, 16, foreign.symbolAddress("ntsc_web_wire_on_receive"));
  mem.writeUsize(table, 24, foreign.symbolAddress("ntsc_web_wire_on_sent"));
  mem.writeUsize(table, 32, __ntsc_web_wire_symbol("nw_connection_receive"));
  mem.writeUsize(table, 40, __ntsc_web_wire_symbol("nw_connection_send"));
  mem.writeUsize(table, 48, __ntsc_web_wire_symbol("dispatch_data_create_map"));
  mem.writeUsize(table, 56, __ntsc_web_wire_symbol("nw_release"));
  mem.writeUsize(table, 64, __ntsc_web_wire_symbol("nw_error_get_error_code"));
  mem.writeUsize(table, 72, mem.readUsize(__ntsc_web_wire_symbol("_nw_content_context_default_message"), 0));
  mem.writeUsize(table, 80, __ntsc_web_wire_symbol("dispatch_data_create"));
  mem.writeUsize(table, 88, foreign.symbolAddress("ntsc_web_wire_on_state"));
  mem.writeUsize(table, 96, __ntsc_web_wire_symbol("nw_connection_set_state_changed_handler"));
  mem.writeUsize(table, 104, __ntsc_web_wire_symbol("nw_connection_start"));
  mem.writeUsize(table, 112, __ntsc_web_wire_symbol("nw_connection_cancel"));
  mem.writeUsize(table, 120, __ntsc_web_wire_symbol("nw_retain"));
  __ntsc_web_wire_set_table(table);
}

export function __ntsc_web_wire_open(box: number, host: string, port: string, secure: boolean): void {
  if (__ntsc_web_wire_library === 0) __ntsc_web_wire_prepare();
  const usual = mem.readUsize(__ntsc_web_wire_symbol("_nw_parameters_configure_protocol_default_configuration"), 0);
  const tls = secure ? usual : mem.readUsize(__ntsc_web_wire_symbol("_nw_parameters_configure_protocol_disable"), 0);
  const release = __ntsc_web_wire_symbol("nw_release");
  const endpoint = mem.addr(__ntsc_web_wire_name2(__ntsc_web_wire_symbol("nw_endpoint_create_host"), host, port));
  const parameters = mem.addr(__ntsc_web_wire_make(__ntsc_web_wire_symbol("nw_parameters_create_secure_tcp"), tls, usual));
  const connection = mem.addr(__ntsc_web_wire_make(__ntsc_web_wire_symbol("nw_connection_create"), endpoint, parameters));
  const queue = mem.addr(__ntsc_web_wire_queue(__ntsc_web_wire_symbol("dispatch_queue_create"), "ntsc.web.wire", 0));
  __ntsc_web_wire_set(__ntsc_web_wire_symbol("nw_connection_set_queue"), connection, queue);
  // The connection has what it needs of them.
  __ntsc_web_wire_release(release, queue);
  __ntsc_web_wire_release(release, parameters);
  __ntsc_web_wire_release(release, endpoint);
  __ntsc_web_wire_start(box, connection);
}

export function __ntsc_web_wire_send(box: number, address: number, length: number): void {
  __ntsc_web_wire_push(box, address, length);
}

export function __ntsc_web_wire_resume(box: number): void {
  __ntsc_web_wire_more(box);
}

export function __ntsc_web_wire_close(box: number): void {
  __ntsc_web_wire_shut(box);
}

/** 32 random bits of the system, for the key of a handshake and the mask of a frame. */
export function __ntsc_web_wire_bits(): number {
  return __ntsc_web_wire_random();
}
