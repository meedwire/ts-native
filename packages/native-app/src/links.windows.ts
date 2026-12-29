// Windows: the scheme is registered for the person when the app first listens, and the system opens the program with the address. An app that
// is already open does not get it: Windows starts another one.
import "native:string";
import { foreign } from "native:ffi";
import process from "native:process";
import type { i32, ptr, u32, usize } from "native:ffi";
import { readWide, wideLength, withMemory, withWide } from "@meedwire/native-win32/text";
import { mem } from "native:mem";
import { appInfo } from "./files.windows.ts";
import { linkQueue, type LinkQueue } from "./link-queue.ts";

const registry = foreign.lib("advapi32"), kernel = foreign.lib("kernel32"), shell = foreign.lib("shell32");
const valueSet = registry.fn<(root: usize, key: ptr, name: ptr, kind: u32, data: ptr, bytes: u32) => i32>("RegSetKeyValueW");
const commandLine = kernel.fn<() => ptr>("GetCommandLineW");
const split = shell.fn<(line: ptr, count: ptr) => ptr>("CommandLineToArgvW");
const free = kernel.fn<(at: ptr) => ptr>("LocalFree");

const CURRENT_USER = 0x80000001, TEXT = 1;

function write(key: string, name: string, value: string): void {
  const status = withWide(key, (at: number): number => withWide(name, (named: number): number => withWide(value, (data: number): number =>
    valueSet(CURRENT_USER, at, named, TEXT, data, wideLength(value) * 2))));
  if (status !== 0) throw new Error("native-app: could not register the address of the app (" + status + ")");
}
function register(scheme: string, program: string): void {
  const key = "Software\\Classes\\" + scheme;
  write(key, "", "URL:" + scheme);
  write(key, "URL Protocol", "");
  write(key + "\\shell\\open\\command", "", "\"" + program + "\" \"%1\"");
}
function argument(): string | undefined {
  return withMemory(4, (count: number): string | undefined => {
    const list = mem.addr(split(commandLine(), count));
    if (list === 0) return undefined;
    try { return mem.readU32(count) < 2 ? undefined : readWide(mem.readUsize(list, 8)); } finally { free(list); }
  });
}

let links: LinkQueue | undefined;
function watched(): LinkQueue {
  if (links !== undefined) return links;
  const made = linkQueue(), about = appInfo();
  // With no scheme there is nothing to register and no address comes, as on the other systems.
  if (about.scheme !== undefined) {
    // Who updates the app opens it, and the folder of the program changes with the version.
    register(about.scheme, process.env.NATIVE_UPDATES_LAUNCHER ?? about.program);
    const given = argument();
    if (given !== undefined && given.startsWith(about.scheme + ":")) made.take(given);
  }
  links = made;
  return made;
}

export function onLink(listener: (address: string) => void): () => void { return watched().on(listener); }
