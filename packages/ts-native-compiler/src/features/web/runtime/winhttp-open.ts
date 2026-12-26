/** A request of WinHTTP, up to where it would wait for the network: that is for a thread of winhttp.ts. */
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { __ntsc_url_URL } from "native:url";
import { __ntsc_web_room, __ntsc_web_room_free } from "./source.ts";
import "./winhttp.ts";

const __ntsc_web_win_kernel = foreign.lib("kernel32");
const __ntsc_web_win_wide = __ntsc_web_win_kernel.fn<(page: u32, flags: u32, from: utf8, count: i32, to: ptr, room: i32) => i32>("MultiByteToWideChar");
const __ntsc_web_win_error = __ntsc_web_win_kernel.fn<() => u32>("GetLastError");
const __ntsc_web_win = foreign.lib("winhttp");
const __ntsc_web_win_open = __ntsc_web_win.fn<(agent: ptr, access: u32, proxy: ptr, bypass: ptr, flags: u32) => ptr>("WinHttpOpen");
const __ntsc_web_win_connect = __ntsc_web_win.fn<(session: ptr, host: ptr, port: u32, reserved: u32) => ptr>("WinHttpConnect");
const __ntsc_web_win_request = __ntsc_web_win.fn<(server: ptr, method: ptr, path: ptr, version: ptr, referrer: ptr, types: ptr, flags: u32) => ptr>("WinHttpOpenRequest");
const __ntsc_web_win_set = __ntsc_web_win.fn<(handle: ptr, option: u32, value: ptr, length: u32) => i32>("WinHttpSetOption");
const __ntsc_web_win_times = __ntsc_web_win.fn<(handle: ptr, resolve: i32, connect: i32, send: i32, receive: i32) => i32>("WinHttpSetTimeouts");
const __ntsc_web_win_header = __ntsc_web_win.fn<(request: ptr, line: ptr, count: u32, flags: u32) => i32>("WinHttpAddRequestHeaders");
const __ntsc_web_win_close = __ntsc_web_win.fn<(handle: ptr) => i32>("WinHttpCloseHandle");
const __ntsc_web_win_c = foreign.lib("c");
const __ntsc_web_win_start = __ntsc_web_win_c.fn<(box: ptr, socket: u32, request: ptr, server: ptr, body: ptr, length: usize) => u32>("ntsc_web_win_start");

/** The connections are kept in it, for the whole program. */
let __ntsc_web_win_session = 0;

/** Lends the text in UTF-16. */
function __ntsc_web_win_with(text: string, use: (address: number) => number): number {
  const count = __ntsc_web_win_wide(65001, 0, text, -1, 0, 0);
  const room = __ntsc_web_room(count * 2);
  if (room === 0) throw new RangeError("Array buffer allocation failed");
  __ntsc_web_win_wide(65001, 0, text, -1, room, count);
  const result = use(room);
  __ntsc_web_room_free(room, count * 2);
  return result;
}

function __ntsc_web_win_failure(what: string): Error {
  return new Error(what + ": error " + __ntsc_web_win_error() + " of WinHTTP");
}

function __ntsc_web_win_option(request: number, option: number, value: number): boolean {
  const room = __ntsc_web_room(4);
  mem.writeU32(room, 0, value);
  const set = __ntsc_web_win_set(request, option, room, 4) !== 0;
  __ntsc_web_room_free(room, 4);
  return set;
}

/** Everything of the request but the wait. `socket`: it asks for a WebSocket. */
function __ntsc_web_win_prepare(request: number, headers: string[], socket: boolean, secure: boolean): void {
  // No cookies, no redirect and no sign-in of its own: those are the caller's rules.
  if (!__ntsc_web_win_option(request, 63, 7)) throw __ntsc_web_win_failure("WinHttpSetOption");
  // A server that asks for a certificate of the client gets the answer that there is none.
  if (secure) __ntsc_web_win_set(request, 47, 0, 0);
  if (socket) {
    if (__ntsc_web_win_set(request, 114, 0, 0) === 0) throw __ntsc_web_win_failure("WinHttpSetOption");
  } else {
    // gzip and deflate, and HTTP/2, where the system has them.
    __ntsc_web_win_option(request, 118, 3);
    __ntsc_web_win_option(request, 133, 1);
  }
  // Milliseconds: the ones of Chrome for a server that says nothing, and no limit for a WebSocket.
  __ntsc_web_win_times(request, 0, 60000, 300000, socket ? 0 : 300000);
  let index = 0;
  while (index + 1 < headers.length) {
    const line = headers[index]! + ": " + headers[index + 1]!;
    if (__ntsc_web_win_with(line, (address): number => __ntsc_web_win_header(request, address, 4294967295, 0x20000000)) === 0) {
      throw __ntsc_web_win_failure("WinHttpAddRequestHeaders");
    }
    index += 2;
  }
}

/** Starts the request in a thread of its own; what comes of it goes to the box. */
export function __ntsc_web_win_ask(box: number, socket: boolean, method: string, url: __ntsc_url_URL, headers: string[], body: number, length: number): void {
  if (__ntsc_web_win_session === 0) {
    // The proxy the system is set to use.
    __ntsc_web_win_session = mem.addr(__ntsc_web_win_open(0, 4, 0, 0, 0));
    if (__ntsc_web_win_session === 0) throw __ntsc_web_win_failure("WinHttpOpen");
  }
  if (length > 4294967295) throw new RangeError("The body of a request has at most 4 GiB on Windows");
  const secure = url.protocol === "https:" || url.protocol === "wss:";
  const port = url.port.length > 0 ? Number(url.port) : secure ? 443 : 80;
  const server = __ntsc_web_win_with(url.hostname, (address): number => mem.addr(__ntsc_web_win_connect(__ntsc_web_win_session, address, port, 0)));
  if (server === 0) throw __ntsc_web_win_failure("WinHttpConnect");
  // The address is already escaped as the URL standard says.
  const request = __ntsc_web_win_with(method, (name): number => __ntsc_web_win_with(url.pathname + url.search, (path): number =>
    mem.addr(__ntsc_web_win_request(server, name, path, 0, 0, 0, secure ? 0x8000c0 : 0xc0))));
  try {
    if (request === 0) throw __ntsc_web_win_failure("WinHttpOpenRequest");
    __ntsc_web_win_prepare(request, headers, socket, secure);
  } catch (error) {
    if (request !== 0) __ntsc_web_win_close(request);
    __ntsc_web_win_close(server);
    throw error;
  }
  if (__ntsc_web_win_start(box, socket ? 1 : 0, request, server, body, length) === 0) throw new Error("No thread for the request");
}
