// Windows: the process services tools need before touching the GPU. The tool is an EXE whose top level runs from the
// CRT start-up: arguments arrive as NTWG_ARG<n> environment variables (the harness sets them) and the exit status comes
// from kernel32.
import { foreign } from "native:ffi";
import type { ptr, u32 } from "native:ffi";
import { mem } from "native:mem";
import { win32PagesAlloc } from "@meedwire/native-win32/memory";

const toolKernel = foreign.lib("kernel32");
const toolGetEnvironmentVariable = toolKernel.fn<(name: ptr, buffer: ptr, size: u32) => u32>("GetEnvironmentVariableA");
const toolSetExitCode = toolKernel.fn<(code: u32) => void>("ExitProcess");

// What `cmd` takes in a line.
const ARGUMENT_ROOM = 8192;

export const PLATFORM_INIT_DONE = true;

export function toolArgument(index: number): string {
  const name = "NTWG_ARG" + index;
  const page = win32PagesAlloc(256 + ARGUMENT_ROOM);
  if (page === 0) return "";
  for (let i = 0; i < name.length; i++) mem.writeU8(page, i, name.charCodeAt(i));
  const length = toolGetEnvironmentVariable(page, page + 256, ARGUMENT_ROOM);
  let text = "";
  if (length > 0 && length < ARGUMENT_ROOM) {
    for (let i = 0; i < length; i++) text += String.fromCharCode(mem.readU8(page, 256 + i));
  }
  return text;
}

// Ends the process with status 1 (the exit is immediate: call it last).
export function toolFail(): void {
  toolSetExitCode(1);
}
