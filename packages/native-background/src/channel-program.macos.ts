// Which program a process runs, as the system says it: where its file is.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { digestOf } from "./channel-digest.ts";
import { withMemory } from "./channel-memory.ts";

const system = foreign.lib("c"), ownProcess = system.fn<() => i32>("getpid");
const programOf = system.fn<(token: ptr, out: ptr, bytes: u32) => i32>("proc_pidpath_audittoken"), programAt = system.fn<(process: i32, out: ptr, bytes: u32) => i32>("proc_pidpath");

const PATH_BYTES = 4096;

function digestOfProgram(find: (out: number) => number): string | undefined {
  return withMemory(PATH_BYTES, (at): string | undefined => {
    const bytes = find(at);
    return bytes > 0 ? digestOf(at, bytes) : undefined;
  });
}
/** By the token of the process: its number alone could be, by now, the one of another. */
export function programOfToken(token: number): string | undefined { return digestOfProgram((out) => programOf(token, out, PATH_BYTES)); }

let own: string | undefined;
export function ownProgram(): string {
  own ??= digestOfProgram((out) => programAt(ownProcess(), out, PATH_BYTES));
  if (own === undefined) throw new Error("native-background: macOS does not say where the program is");
  return own;
}
