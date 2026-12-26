import { dlopen, FFIType } from "bun:ffi";
import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { registerHostJobsFunction } from "./index.ts";

const EVENT = `
import { abi, type i32 } from "native:ffi";
let state = 0;
function endOfEvent(): void {}
async function load(): Promise<number> { return 7; }
async function pressed(): Promise<void> {
  state = 1;
  state += await load();
  try { await Promise.reject(new Error("no")); } catch { state += 100; }
}
function host_press(): i32 { void pressed(); const during = state; endOfEvent(); return during; }
function host_state(): i32 { return state; }
abi.c(host_press);
abi.c(host_state);
`;
const folders: string[] = [];
afterEach(() => {
  registerHostJobsFunction("");
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});
function assemblyOf(source: string): { folder: string; assembly: string } {
  const folder = mkdtempSync(join(tmpdir(), "ntsc-host-jobs-"));
  folders.push(folder);
  writeFileSync(join(folder, "event.ts"), source);
  const result = compileToAssembly({ entry: join(folder, "event.ts"), artifactMode: "shared", platform: "darwin", format: "macho", arch: process.arch === "arm64" ? "arm64" : "x86_64" });
  expect(result.success, JSON.stringify(result.diagnostics ?? "")).toBe(true);
  return { folder, assembly: result.assembly! };
}

test.skipIf(process.platform !== "darwin")("what is after an await runs at the end of the event of a host, with no timer", () => {
  registerHostJobsFunction("endOfEvent");
  const { folder, assembly } = assemblyOf(EVENT), library = join(folder, "event.dylib");
  writeFileSync(join(folder, "event.s"), assembly);
  const linked = spawnSync("clang", ["-dynamiclib", "-o", library, join(folder, "event.s")], { encoding: "utf8" });
  expect(linked.status, linked.stderr).toBe(0);
  const { symbols, close } = dlopen(library, {
    main: { args: [], returns: FFIType.i32 }, host_press: { args: [], returns: FFIType.i32 }, host_state: { args: [], returns: FFIType.i32 },
  });
  try {
    symbols.main();
    expect(symbols.host_press()).toBe(1);
    expect(symbols.host_state()).toBe(108);
    symbols.host_press();
    expect(symbols.host_state()).toBe(108);
  } finally { close(); }
}, 120000);

const REJECTED = `
import "native:string";
import { abi, type i32 } from "native:ffi";
let told = 0;
let places = "";
function endOfEvent(): void {}
function rejected(error: unknown, place: string): void {
  told += error instanceof TypeError && error.message === "no" ? 1 : 100;
  places += place.slice(place.lastIndexOf("/") + 1) + ";";
}
async function load(): Promise<number> { throw new TypeError("no"); }
async function pressed(): Promise<void> { await load(); }
async function careful(): Promise<void> { try { await load(); } catch { told += 10; } }
function host_press(): i32 { void pressed(); void careful(); endOfEvent(); return told; }
function host_place(): i32 { return places === "event.ts:11;event.ts:11;" ? 1 : 0; }
abi.c(host_press);
abi.c(host_place);
`;

test.skipIf(process.platform !== "darwin")("a promise that nothing handled goes to the function of the host, with its place, and the program goes on", () => {
  registerHostJobsFunction("endOfEvent", "rejected");
  const { folder, assembly } = assemblyOf(REJECTED), library = join(folder, "event.dylib");
  writeFileSync(join(folder, "event.s"), assembly);
  const linked = spawnSync("clang", ["-dynamiclib", "-o", library, join(folder, "event.s")], { encoding: "utf8" });
  expect(linked.status, linked.stderr).toBe(0);
  const { symbols, close } = dlopen(library, {
    main: { args: [], returns: FFIType.i32 }, host_press: { args: [], returns: FFIType.i32 }, host_place: { args: [], returns: FFIType.i32 },
  });
  try {
    symbols.main();
    expect(symbols.host_press()).toBe(11);
    expect(symbols.host_press()).toBe(22);
    expect(symbols.host_place()).toBe(1);
  } finally { close(); }
}, 120000);

test("a program with no promises pays nothing for it", () => {
  registerHostJobsFunction("endOfEvent", "rejectedPromise");
  const { assembly } = assemblyOf(`
import { abi, type i32 } from "native:ffi";
function endOfEvent(): void {}
function rejectedPromise(_error: unknown, _place: string): void {}
function host_press(): i32 { endOfEvent(); return 1; }
abi.c(host_press);
`);
  expect(assembly).not.toContain("__ntsc_async_drain");
  expect(assembly).not.toContain("rejectedPromise");
}, 60000);
