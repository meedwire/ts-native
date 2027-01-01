// Which program a process runs, and for whom, as Windows says it.
import { foreign } from "native:ffi";
import { stringFromCharCode } from "native:string";
import type { i32, ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { digestOf } from "./channel-digest.ts";
import { withMemory } from "./channel-memory.ts";

const kernel = foreign.lib("kernel32"), security = foreign.lib("advapi32");
const close = kernel.fn<(handle: ptr) => i32>("CloseHandle"), ownProcess = kernel.fn<() => u32>("GetCurrentProcessId");
const openProcess = kernel.fn<(access: u32, inherit: i32, process: u32) => ptr>("OpenProcess");
const programOf = kernel.fn<(process: ptr, how: u32, out: ptr, units: ptr) => i32>("QueryFullProcessImageNameW");
const lower = foreign.lib("user32").fn<(text: ptr, units: u32) => u32>("CharLowerBuffW");
const openToken = security.fn<(process: ptr, access: u32, token: ptr) => i32>("OpenProcessToken");
const tokenSays = security.fn<(token: ptr, what: i32, out: ptr, room: u32, needed: ptr) => i32>("GetTokenInformation");
const personBytes = security.fn<(person: ptr) => u32>("GetLengthSid"), personText = security.fn<(person: ptr, text: ptr) => i32>("ConvertSidToStringSidW"), freeOf = kernel.fn<(at: ptr) => ptr>("LocalFree");

const ASK_LITTLE = 0x1000, READ_TOKEN = 8, PERSON = 1, PATH_UNITS = 4096, PERSON_ROOM = 256;

/** Runs `run` with the person of a process, as Windows numbers them. */
function withPerson<T>(process: number, run: (person: number) => T): T | undefined {
  return withMemory(PERSON_ROOM + 16, (at): T | undefined => {
    if (openToken(process, READ_TOKEN, at) === 0) return undefined;
    const token = mem.readUsize(at), isSaid = tokenSays(token, PERSON, at + 16, PERSON_ROOM, at + 8) !== 0;
    close(token);
    return isSaid ? run(mem.readUsize(at, 16)) : undefined;
  });
}
/** What says who a process is: the person, and the file of the program. */
export function digestOfProcess(number: number): string | undefined {
  const process = mem.addr(openProcess(ASK_LITTLE, 0, number));
  if (process === 0) return undefined;
  const digest = withPerson(process, (person): string | undefined => withMemory(PERSON_ROOM + PATH_UNITS * 2, (at): string | undefined => {
    const bytes = personBytes(person), path = at + 8 + bytes;
    mem.writeU32(at, 0, PATH_UNITS - PERSON_ROOM);
    if (programOf(process, 0, path, at) === 0) return undefined;
    mem.copy(at + 8, person, bytes);
    // Windows opens a file by any mix of large and small letters, and says the path as it was asked for.
    return digestOf(at + 8, bytes + lower(path, mem.readU32(at)) * 2);
  }));
  close(process);
  return digest;
}
let own: string | undefined;
export function ownProgram(): string {
  own ??= digestOfProcess(ownProcess());
  if (own === undefined) throw new Error("native-background: Windows does not say who the program is");
  return own;
}
/** The person of this process, as `S-1-5-…`. */
export function ownPerson(): string {
  const process = mem.addr(openProcess(ASK_LITTLE, 0, ownProcess()));
  const text = withPerson(process, (person) => withMemory(8, (at): string => {
    if (personText(person, at) === 0) return "";
    const wide = mem.readUsize(at);
    let read = "";
    for (let i = 0; mem.readU16(wide, i) !== 0; i += 2) read += stringFromCharCode(mem.readU16(wide, i));
    freeOf(wide);
    return read;
  }));
  close(process);
  if (text === undefined || text === "") throw new Error("native-background: Windows does not say who the person is");
  return text;
}
