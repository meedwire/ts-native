// `wire.ts` for Android. The port is the one that `adb reverse` takes to the computer, through the cable.
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";

const wireC = foreign.lib("c"), wireLoader = foreign.lib("dl");
const wireSocket = wireC.fn<(family: i32, kind: i32, protocol: i32) => i32>("socket");
const wireConnect = wireC.fn<(socket: i32, address: ptr, bytes: u32) => i32>("connect");
const wireRead = wireC.fn<(socket: i32, into: ptr, room: usize, flags: i32) => i32>("recv");
const wireWrite = wireC.fn<(socket: i32, from: utf8, bytes: usize, flags: i32) => i32>("send");
const wireClose = wireC.fn<(socket: i32) => i32>("close");
const wireOpen = wireLoader.fn<(path: utf8, how: i32) => ptr>("dlopen");
const wireWhy = wireLoader.fn<() => string>("dlerror");
const wireFile = wireC.fn<(path: utf8, how: utf8) => ptr>("fopen");
const wireLine = wireC.fn<(into: usize, room: i32, file: ptr) => string>("fgets");
const wirePut = wireC.fn<(from: usize, size: usize, count: usize, file: ptr) => usize>("fwrite");
const wireDone = wireC.fn<(file: ptr) => i32>("fclose");
const wireRoom = wireC.fn<(count: usize, bytes: usize) => usize>("calloc");
const wireLeave = wireC.fn<(code: i32) => void>("_exit");
const AF_INET = 2, SOCK_STREAM = 1, MSG_DONTWAIT = 0x40, MSG_NOSIGNAL = 0x4000, NOW = 2;
let folder = "";

// A phone does not have the files of the computer: the program is of one session.
export function channelOf(channel: string): string { return channel; }
export function openWire(port: number, at: number): number {
  const socket = wireSocket(AF_INET, SOCK_STREAM, 0);
  mem.fill(at, 0, 16);
  mem.writeU8(at, 0, AF_INET);
  mem.writeU8(at, 2, port >> 8);
  mem.writeU8(at, 3, port & 255);
  mem.writeU8(at, 4, 127);
  mem.writeU8(at, 7, 1);
  if (socket < 0 || wireConnect(socket, at, 16) === 0) return socket;
  wireClose(socket);
  return -1;
}
export function readWire(socket: number, into: number, room: number): number { return wireRead(socket, into, room, MSG_DONTWAIT); }
export function writeWire(socket: number, text: string, bytes: number): void { wireWrite(socket, text, bytes, MSG_NOSIGNAL); }
export function closeWire(socket: number): void { wireClose(socket); }
// The code finds the names of the program because `CMakeLists.txt` links one that is live as seen by all.
export function loadCode(at: number, bytes: number, name: string): string {
  const path = codeFolder() + "/" + name + ".code", file = wireFile(path, "wb");
  if (file === 0) return "the code could not be written to " + path;
  const all = wirePut(at, 1, bytes, file) === bytes;
  wireDone(file);
  if (!all) return "the code could not be written to " + path;
  return wireOpen(path, NOW) === 0 ? wireWhy() : "";
}
// A process of Android has the name of its app.
function codeFolder(): string {
  if (folder !== "") return folder;
  const file = wireFile("/proc/self/cmdline", "r");
  if (file === 0) return "/data/local/tmp";
  folder = "/data/data/" + wireLine(wireRoom(1, 512), 512, file) + "/code_cache";
  wireDone(file);
  return folder;
}
export function leaveApp(): void { wireLeave(0); }
