// macOS: a socket for each process that listens, in a folder that only this person opens. The name of the socket is the number of the process.
import { abi, foreign } from "native:ffi";
import type { i32, isize, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { ADD, newEvents, ONCE } from "./channel-events.ts";
import { withMemory } from "./channel-memory.ts";
import { ownProgram, programOfToken } from "./channel-program.ts";
import { PIECE, type Line } from "./channel-types.ts";

const system = foreign.lib("c");
const lastError = system.fn<() => ptr>("___error"), ownProcess = system.fn<() => i32>("getpid"), ownUser = system.fn<() => u32>("geteuid");
const ask = system.fn<(process: i32, signal: i32) => i32>("kill"), onExit = system.fn<(run: ptr) => i32>("atexit");
const folderOf = system.fn<(what: i32, out: ptr, bytes: usize) => usize>("confstr"), textAt = system.fn<(at: ptr, what: utf8) => utf8>("strstr");
const make = system.fn<(path: utf8, mode: i32) => i32>("mkdir"), protect = system.fn<(path: utf8, mode: i32) => i32>("chmod"), erase = system.fn<(path: utf8) => i32>("unlink");
const openFolder = system.fn<(path: utf8) => ptr>("opendir"), nextIn = system.fn<(folder: ptr) => ptr>("readdir"), closeFolder = system.fn<(folder: ptr) => i32>("closedir");
const numberAt = system.fn<(at: ptr) => i32>("atoi"), sizeOf = system.fn<(text: utf8) => usize>("strlen"), put = system.fn<(to: ptr, text: utf8, bytes: usize) => ptr>("memcpy");
const socket = system.fn<(family: i32, kind: i32, protocol: i32) => i32>("socket"), close = system.fn<(file: i32) => i32>("close");
const control = system.fn<(file: i32, what: i32, value: i32) => i32>("fcntl", { variadicFixedArity: 2 });
const setOption = system.fn<(file: i32, level: i32, option: i32, value: ptr, bytes: u32) => i32>("setsockopt");
const getOption = system.fn<(file: i32, level: i32, option: i32, value: ptr, bytes: ptr) => i32>("getsockopt");
const bind = system.fn<(file: i32, address: ptr, bytes: u32) => i32>("bind"), connect = system.fn<(file: i32, address: ptr, bytes: u32) => i32>("connect");
const open = system.fn<(file: i32, waiting: i32) => i32>("listen"), accept = system.fn<(file: i32, address: ptr, bytes: ptr) => i32>("accept");
const receive = system.fn<(file: i32, into: ptr, bytes: usize, how: i32) => isize>("recv"), send = system.fn<(file: i32, from: ptr, bytes: usize, how: i32) => isize>("send");
const userOf = system.fn<(file: i32, user: ptr, group: ptr) => i32>("getpeereid");

const CACHE_FOLDER = 65538, ONLY_OWNER = 448, PATH_BYTES = 4096, ADDRESS_BYTES = 106, LONGEST_ADDRESS = 103;
const UNIX = 1, STREAM = 1, SET_CLOSE_ON_EXEC = 2, SET_FLAGS = 4, CLOSE_ON_EXEC = 1, NO_WAIT = 4, SOCKET = 0xffff, NO_SIGNAL = 0x1022, LOCAL = 0, PEER_TOKEN = 6, TOKEN_BYTES = 32;
const PEEK = 2, WAITING = 128, NOBODY = 3, WOULD_WAIT = 35, REFUSED = 61;
const CAN_READ = -1, CAN_WRITE = -2;

function errorNow(): number { return mem.readI32(lastError()); }

let folder: string | undefined;
// A new form of the messages takes another number at the end: the old version of the app may still be open.
function ownFolder(): string {
  if (folder !== undefined) return folder;
  const root = withMemory(PATH_BYTES, (at): string => {
    if (folderOf(CACHE_FOLDER, at, PATH_BYTES) === 0) throw new Error("native-background: macOS gives this person no folder for the channels");
    return textAt(at, "");
  });
  const path = root + ownProgram().slice(0, 16) + "-1";
  make(path, ONLY_OWNER);
  // Only the owner of a folder changes who opens it, so this also says whose it is.
  if (protect(path, ONLY_OWNER) !== 0) throw new Error("native-background: could not make the folder " + path);
  folder = path;
  return path;
}
function addressOf(process: number): string { return ownFolder() + "/" + process; }
function withAddress(path: string, run: (address: number) => number): number {
  const bytes = sizeOf(path);
  if (bytes > LONGEST_ADDRESS) throw new Error("native-background: the path of the channel is too long for macOS: " + path);
  return withMemory(ADDRESS_BYTES, (at): number => {
    mem.writeU8(at, 0, ADDRESS_BYTES);
    mem.writeU8(at, 1, UNIX);
    put(at + 2, path, bytes);
    return run(at);
  });
}

export const events = newEvents();

function prepared(file: number): number {
  control(file, SET_CLOSE_ON_EXEC, CLOSE_ON_EXEC);
  control(file, SET_FLAGS, NO_WAIT);
  // Without this a message to a process that ended would end this one.
  withMemory(4, (at): void => {
    mem.writeU32(at, 0, 1);
    setOption(file, SOCKET, NO_SIGNAL, at, 4);
  });
  return file;
}
function isOurs(file: number): boolean {
  return withMemory(TOKEN_BYTES + 8, (at): boolean => {
    if (userOf(file, at, at + 4) !== 0 || mem.readU32(at) !== ownUser()) return false;
    mem.writeU32(at, 0, TOKEN_BYTES);
    return getOption(file, LOCAL, PEER_TOKEN, at + 8, at) === 0 && programOfToken(at + 8) === ownProgram();
  });
}

function lineOf(file: number): Line {
  events.watch(file, CAN_READ, ADD, 0);
  return {
    readNow: (into: number): number | undefined => {
      const got = receive(file, into, PIECE, 0);
      if (got > 0) return got;
      return got < 0 && errorNow() === WOULD_WAIT ? 0 : undefined;
    },
    writeNow: (from: number, bytes: number): number | undefined => {
      const given = send(file, from, bytes, 0);
      if (given >= 0) return given;
      if (errorNow() !== WOULD_WAIT) return undefined;
      events.watch(file, CAN_WRITE, ADD | ONCE, 0);
      return 0;
    },
    // The system keeps what it took, also after the end of who wrote it.
    isWriting: (): boolean => false,
    isOurs: (): boolean => isOurs(file),
    hangUp: (): void => { close(file); },
  };
}

let door: number | undefined;
export function listen(on: boolean): void {
  const path = addressOf(ownProcess());
  // Also before: a process that fell may have had this number.
  erase(path);
  if (door !== undefined) close(door);
  door = undefined;
  if (!on) return;
  const file = prepared(socket(UNIX, STREAM, 0));
  if (withAddress(path, (at) => bind(file, at, ADDRESS_BYTES)) !== 0 || open(file, WAITING) !== 0) {
    const code = errorNow();
    close(file);
    throw new Error("native-background: could not listen at " + path + " (" + code + ")");
  }
  door = file;
  events.watch(file, CAN_READ, ADD, 0);
}

export function arrived(): Line[] {
  const lines: Line[] = [];
  for (let file = door === undefined ? -1 : accept(door, 0, 0); file >= 0; file = door === undefined ? -1 : accept(door, 0, 0)) {
    prepared(file);
    // Who writes before the greeting is not this program, or was not it when it wrote.
    const isGood = withMemory(1, (at) => receive(file, at, 1, PEEK) <= 0 && isOurs(file) && send(file, at, 1, 0) === 1);
    if (isGood) lines.push(lineOf(file)); else close(file);
  }
  return lines;
}

export function present(): number[] {
  const all = openFolder(ownFolder()), found: number[] = [], own = ownProcess();
  if (mem.addr(all) === 0) return found;
  for (let entry = mem.addr(nextIn(all)); entry !== 0; entry = mem.addr(nextIn(all))) {
    // The name is after 8 bytes in the entry of Intel, where the byte before it is its length, and after 21 in the one of Apple, where that byte is the zero on top of a number.
    const process = numberAt(entry + (mem.readU8(entry, 7) === 0 ? 21 : 8));
    if (process > 0 && process !== own) found.push(process);
  }
  closeFolder(all);
  return found;
}

export function reach(process: number): Line | undefined {
  const path = addressOf(process), file = prepared(socket(UNIX, STREAM, 0));
  if (withAddress(path, (at) => connect(file, at, ADDRESS_BYTES)) === 0) return lineOf(file);
  const isLeft = errorNow() === REFUSED;
  close(file);
  // What a process that fell left behind. One that is alive may only be about to listen.
  if (isLeft && ask(process, 0) !== 0 && errorNow() === NOBODY) erase(path);
  return undefined;
}

let ending: (() => void) | undefined;
function native_background_channel_end(): void { ending?.(); }
abi.c(native_background_channel_end);
export function atEnd(run: () => void): void {
  ending = run;
  onExit(foreign.addressOf(native_background_channel_end));
}
