// What an app that is being developed asks of macOS and of the simulator of iOS: a connection to this same computer, and code that is loaded while it runs.
// `wire.android.ts` is the same for Android. No other build has it.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { loadImage } from "@meedwire/ts-native-compiler/load-image";

const wireC = foreign.lib("c");
const wireSocket = wireC.fn<(family: i32, kind: i32, protocol: i32) => i32>("socket");
const wireConnect = wireC.fn<(socket: i32, address: ptr, bytes: u32) => i32>("connect");
const wireOption = wireC.fn<(socket: i32, level: i32, name: i32, value: ptr, bytes: u32) => i32>("setsockopt");
const wireRead = wireC.fn<(socket: i32, into: ptr, room: usize, flags: i32) => i32>("recv");
const wireWrite = wireC.fn<(socket: i32, from: utf8, bytes: usize, flags: i32) => i32>("send");
const wireClose = wireC.fn<(socket: i32) => i32>("close");
const wireFile = wireC.fn<(path: utf8, how: utf8) => ptr>("fopen");
const wireLine = wireC.fn<(into: usize, room: i32, file: ptr) => string>("fgets");
const wireDone = wireC.fn<(file: ptr) => i32>("fclose");
const wireRoom = wireC.fn<(count: usize, bytes: usize) => usize>("calloc");
const wireLeave = wireC.fn<(code: i32) => void>("_exit");
const AF_INET = 2, SOCK_STREAM = 1, MSG_DONTWAIT = 0x80, SOL_SOCKET = 0xffff, SO_NOSIGPIPE = 0x1022;

// The program knows a file, which only this person reads, and not what is in it: the same program is of any session of `ts-native dev`.
export function channelOf(path: string): string {
  const file = wireFile(path, "r");
  if (file === 0) return "";
  const said = wireLine(wireRoom(1, 128), 128, file);
  wireDone(file);
  return said;
}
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
// Returns why not, or "". It goes to memory: the system would first read all of a library in a file, for 200 to 350 ms.
export function loadCode(at: number, bytes: number, _name: string): string { return loadImage(at, bytes); }
export function leaveApp(): void { wireLeave(0); }
