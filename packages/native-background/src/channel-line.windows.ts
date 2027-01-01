// Windows: a named pipe for each process that listens. Its name has what says which program and person this is, and the number of the process.
import "native:string";
import { abi, foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { withWide } from "@meedwire/native-win32/text";
import { bytesOf, hasFailed, hasStarted, isGoing, newEvents } from "./channel-events.ts";
import { take, withMemory } from "./channel-memory.ts";
import { digestOfProcess, ownPerson, ownProgram } from "./channel-program.ts";
import { PIECE, type Line } from "./channel-types.ts";

const kernel = foreign.lib("kernel32"), security = foreign.lib("advapi32"), onExit = foreign.lib("c").fn<(run: ptr) => i32>("atexit");
const lastError = kernel.fn<() => u32>("GetLastError"), close = kernel.fn<(handle: ptr) => i32>("CloseHandle"), ownProcess = kernel.fn<() => u32>("GetCurrentProcessId");
const freeOf = kernel.fn<(at: ptr) => ptr>("LocalFree");
const newPipe = kernel.fn<(name: ptr, how: u32, mode: u32, most: u32, out: u32, into: u32, ms: u32, security: ptr) => ptr>("CreateNamedPipeW");
const answer = kernel.fn<(pipe: ptr, later: ptr) => i32>("ConnectNamedPipe");
const openPipe = kernel.fn<(name: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const startRead = kernel.fn<(pipe: ptr, into: ptr, bytes: u32, got: ptr, later: ptr) => i32>("ReadFile");
const startWrite = kernel.fn<(pipe: ptr, from: ptr, bytes: u32, given: ptr, later: ptr) => i32>("WriteFile");
const callerOf = kernel.fn<(pipe: ptr, process: ptr) => i32>("GetNamedPipeClientProcessId"), serverOf = kernel.fn<(pipe: ptr, process: ptr) => i32>("GetNamedPipeServerProcessId");
const firstFile = kernel.fn<(pattern: ptr, found: ptr) => ptr>("FindFirstFileW"), nextFile = kernel.fn<(search: ptr, found: ptr) => i32>("FindNextFileW");
const endSearch = kernel.fn<(search: ptr) => i32>("FindClose");
const guarded = security.fn<(text: ptr, revision: u32, out: ptr, bytes: ptr) => i32>("ConvertStringSecurityDescriptorToSecurityDescriptorW");

// INVALID_HANDLE_VALUE is -1, and a handle fits in 32 bits.
const NONE = 0xffffffff;
const BOTH_WAYS = 3, LATER = 0x40000000, FIRST = 0x80000, ONLY_THIS_COMPUTER = 8, MOST = 255;
/** Pipes that wait for a caller at the same time: one that is taken is replaced as soon as the program looks. */
const FREE_PIPES = 8;
// The other side of a pipe learns who we are, and cannot act as us.
const READ_WRITE = 0xc0000000, OPEN_EXISTING = 3, ONLY_IDENTIFY = 0x00110000;
const FOUND_BYTES = 592, FOUND_NAME = 44, ZERO = 48, NINE = 57;

function isOpen(handle: number): boolean { return handle > 0 && handle < NONE; }
function failed(what: string): Error { return new Error("native-background: could not " + what + " (" + lastError() + ")"); }

// A new form of the messages takes another number in the middle: the old version of the app may still be open.
function namePrefix(): string { return "\\\\.\\pipe\\native-background-" + ownProgram().slice(0, 32) + "-1-"; }

export const events = newEvents();

function lineOf(pipe: number, processOf: (pipe: number, out: number) => number): Line {
  const reading = events.newLater(), into = take(PIECE), writing = events.newLater(), from = take(PIECE);
  let isGone = !hasStarted(startRead(pipe, into, PIECE, 0, reading));
  return {
    readNow: (out: number): number | undefined => {
      if (isGone) return undefined;
      if (isGoing(reading)) return 0;
      if (hasFailed(reading)) return undefined;
      const got = bytesOf(reading);
      mem.copy(out, into, got);
      // What came is given, also when nothing more can come: the next time says it.
      isGone = !hasStarted(startRead(pipe, into, PIECE, 0, reading));
      return got;
    },
    writeNow: (at: number, bytes: number): number | undefined => {
      if (isGoing(writing)) return 0;
      if (hasFailed(writing)) return undefined;
      const some = Math.min(bytes, PIECE);
      mem.copy(from, at, some);
      return hasStarted(startWrite(pipe, from, some, 0, writing)) ? some : undefined;
    },
    isWriting: (): boolean => isGoing(writing),
    isOurs: (): boolean => isOurs(pipe, processOf),
    hangUp: (): void => {
      close(pipe);
      events.giveBack(reading, into);
      events.giveBack(writing, from);
    },
  };
}
function isOurs(pipe: number, processOf: (pipe: number, out: number) => number): boolean {
  const process = withMemory(4, (at) => processOf(pipe, at) === 0 ? 0 : mem.readU32(at));
  return process !== 0 && digestOfProcess(process) === ownProgram();
}

interface Door { readonly pipe: number; readonly later: number }
let doors: readonly Door[] = [];
/** Runs `run` with what lets only this person open the pipe. */
function withGuard<T>(run: (attributes: number) => T): T {
  return withMemory(32, (at): T => {
    if (withWide("D:P(A;;GA;;;" + ownPerson() + ")", (text) => guarded(text, 1, at + 24, 0)) === 0) throw failed("guard the channel");
    mem.writeU32(at, 0, 24);
    mem.writeUsize(at, 8, mem.readUsize(at, 24));
    const made = run(at);
    freeOf(mem.readUsize(at, 24));
    return made;
  });
}
function openDoors(count: number): void {
  withGuard((guard): void => withWide(namePrefix() + ownProcess(), (name): void => {
    for (let i = 0; i < count; i++) {
      // The first one fails when any other program has already a pipe of this name.
      const pipe = mem.addr(newPipe(name, BOTH_WAYS | LATER | (doors.length === 0 ? FIRST : 0), ONLY_THIS_COMPUTER, MOST, PIECE, PIECE, 0, guard));
      if (!isOpen(pipe)) throw failed("listen for the other processes");
      const later = events.newLater();
      // One that has a caller already does not wait, and is found as the ones that got theirs later.
      answer(pipe, later);
      doors = [...doors, { pipe, later }];
      // The start cleared the event, which may have told of another connection.
      events.poke();
    }
  }));
}
export function listen(on: boolean): void {
  if (on) {
    openDoors(FREE_PIPES);
    return;
  }
  for (const { pipe, later } of doors) {
    close(pipe);
    events.giveBack(later);
  }
  doors = [];
}

export function arrived(): Line[] {
  const lines: Line[] = [], calledNow = (): readonly Door[] => doors.filter(({ later }) => !isGoing(later));
  for (let called = calledNow(); called.length > 0; called = calledNow()) {
    const old = called;
    // The new ones before the old ones go: with none, another program could take the name.
    openDoors(old.length);
    doors = doors.filter((one) => !old.includes(one));
    for (const { pipe, later } of old) {
      events.giveBack(later);
      const line = isOurs(pipe, callerOf) ? lineOf(pipe, callerOf) : undefined;
      if (line === undefined) close(pipe);
      else if (withMemory(1, (at) => line.writeNow(at, 1)) === 1) lines.push(line);
      else line.hangUp();
    }
  }
  return lines;
}

export function present(): number[] {
  const prefix = namePrefix().slice("\\\\.\\pipe\\".length), found: number[] = [], self = ownProcess();
  withMemory(FOUND_BYTES, (at): void => {
    const search = withWide(namePrefix() + "*", (pattern) => mem.addr(firstFile(pattern, at)));
    if (!isOpen(search)) return;
    do {
      let process = 0;
      for (let unit = at + FOUND_NAME + prefix.length * 2; mem.readU16(unit) >= ZERO && mem.readU16(unit) <= NINE; unit += 2) process = process * 10 + mem.readU16(unit) - ZERO;
      if (process !== 0 && process !== self) found.push(process);
    } while (nextFile(search, at) !== 0);
    endSearch(search);
  });
  return found;
}

export function reach(process: number): Line | undefined {
  const pipe = withWide(namePrefix() + process, (name) => mem.addr(openPipe(name, READ_WRITE, 0, 0, OPEN_EXISTING, LATER | ONLY_IDENTIFY, 0)));
  return isOpen(pipe) ? lineOf(pipe, serverOf) : undefined;
}

let ending: (() => void) | undefined;
function native_background_channel_end(): void { ending?.(); }
abi.c(native_background_channel_end);
export function atEnd(run: () => void): void {
  ending = run;
  onExit(foreign.addressOf(native_background_channel_end));
}
