// What an app that is being developed asks of macOS: a connection to this same computer, and code that is loaded while it runs.
// `wire.android.ts` and `wire.windows.ts` are the same for the others. No other build has it.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";

const wireC = foreign.lib("c");
const wireSocket = wireC.fn<(family: i32, kind: i32, protocol: i32) => i32>("socket");
const wireConnect = wireC.fn<(socket: i32, address: ptr, bytes: u32) => i32>("connect");
const wireOption = wireC.fn<(socket: i32, level: i32, name: i32, value: ptr, bytes: u32) => i32>("setsockopt");
const wireRead = wireC.fn<(socket: i32, into: ptr, room: usize, flags: i32) => i32>("recv");
const wireWrite = wireC.fn<(socket: i32, from: utf8, bytes: usize, flags: i32) => i32>("send");
const wireClose = wireC.fn<(socket: i32) => i32>("close");
const wireOpen = wireC.fn<(path: utf8, how: i32) => ptr>("dlopen");
const wireWhy = wireC.fn<() => string>("dlerror");
const wireFolder = wireC.fn<(name: utf8) => string>("getenv");
const wireLeave = wireC.fn<(code: i32) => void>("_exit");
const AF_INET = 2, SOCK_STREAM = 1, MSG_DONTWAIT = 0x80, NOW_AND_FOR_ALL = 10, SOL_SOCKET = 0xffff, SO_NOSIGPIPE = 0x1022;

// `at`: 16 bytes to write the address in. Returns -1 when nobody is there.
export function openWire(port: number, at: number): number {
  const socket = wireSocket(AF_INET, SOCK_STREAM, 0);
  // Writing to a server that left is no reason to end the app.
  mem.writeU32(at, 0, 1);
  wireOption(socket, SOL_SOCKET, SO_NOSIGPIPE, at, 4);
  mem.fill(at, 0, 16);
  mem.writeU8(at, 0, 16);
  mem.writeU8(at, 1, AF_INET);
  mem.writeU8(at, 2, port >> 8);
  mem.writeU8(at, 3, port & 255);
  mem.writeU8(at, 4, 127);
  mem.writeU8(at, 7, 1);
  if (socket < 0 || wireConnect(socket, at, 16) === 0) return socket;
  wireClose(socket);
  return -1;
}
// How many bytes came: 0 = the other side left, -1 = nothing yet.
export function readWire(socket: number, into: number, room: number): number { return wireRead(socket, into, room, MSG_DONTWAIT); }
export function writeWire(socket: number, text: string, bytes: number): void { wireWrite(socket, text, bytes, 0); }
export function closeWire(socket: number): void { wireClose(socket); }
// Returns why not, or "".
export function loadCode(path: string): string { return wireOpen(path, NOW_AND_FOR_ALL) === 0 ? wireWhy() : ""; }
export function codeFolder(): string { return wireFolder("TMPDIR"); }
export function leaveApp(): void { wireLeave(0); }
