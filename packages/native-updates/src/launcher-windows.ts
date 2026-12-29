// The launcher on Windows: `<Name>.exe`, which the installer brings and no update replaces, beside the folder `app` with the version it brought.
//
//   <Name>.exe           this program
//   app/version.json     which app it is, its program and the version of the installer (`Shipped`)
//   app/...              the version
//   %LOCALAPPDATA%/<id>/updates   the versions that came by the network, the state, and `open`
//
// `open` is a file that nobody else may write while the app runs: the launcher takes it, the app gets it as an inheritance, and the system gives it back
// when the last of them ends, however it ends. So the state has one writer at a time, and a second click on the icon shows the window that is there.
import { foreign } from "native:ffi";
import type { i32, ptr, u32 } from "native:ffi";
import { JSON } from "native:json";
import { mem } from "native:mem";
import "native:string";
import { win32FileBytes, win32FileText, win32KeepFile, win32LocalFolder } from "@meedwire/native-win32/files";
import { win32PagesFree } from "@meedwire/native-win32/memory";
import { win32WindowOf } from "@meedwire/native-win32/process-window";
import { readUtf8, readWide, withMemory, withWide } from "@meedwire/native-win32/text";
import type { DeviceState, Installed } from "./device.ts";
import { type End, launch, type Shipped, type System } from "./launch.ts";
import { AGAIN, argumentsOf } from "./launcher-again.ts";
import { readState, writeState } from "./state-text.ts";

const kernel = foreign.lib("kernel32"), user = foreign.lib("user32");
const programPath = kernel.fn<(module: ptr, out: ptr, units: u32) => u32>("GetModuleFileNameW");
const commandLine = kernel.fn<() => ptr>("GetCommandLineW");
const makeFolder = kernel.fn<(path: ptr, security: ptr) => i32>("CreateDirectoryW");
const openFile = kernel.fn<(path: ptr, access: u32, share: u32, security: ptr, how: u32, flags: u32, like: ptr) => ptr>("CreateFileW");
const readFile = kernel.fn<(file: ptr, into: ptr, bytes: u32, got: ptr, later: ptr) => i32>("ReadFile");
const writeFile = kernel.fn<(file: ptr, from: ptr, bytes: u32, gone: ptr, later: ptr) => i32>("WriteFile");
const seek = kernel.fn<(file: ptr, low: i32, high: ptr, from: u32) => u32>("SetFilePointer");
const closeHandle = kernel.fn<(handle: ptr) => i32>("CloseHandle");
const makeEvent = kernel.fn<(security: ptr, byHand: i32, set: i32, name: ptr) => ptr>("CreateEventW");
const clearEvent = kernel.fn<(event: ptr) => i32>("ResetEvent");
const setVariable = kernel.fn<(name: ptr, value: ptr) => i32>("SetEnvironmentVariableW");
const startup = kernel.fn<(into: ptr) => void>("GetStartupInfoW");
const start = kernel.fn<(program: ptr, line: ptr, process: ptr, thread: ptr, inherit: i32, flags: u32, environment: ptr, folder: ptr, startup: ptr, made: ptr) => i32>("CreateProcessW");
const waitFor = kernel.fn<(count: u32, handles: ptr, all: i32, ms: u32) => u32>("WaitForMultipleObjects");
const waitOne = kernel.fn<(handle: ptr, ms: u32) => u32>("WaitForSingleObject");
const exitCode = kernel.fn<(process: ptr, into: ptr) => i32>("GetExitCodeProcess");
const terminate = kernel.fn<(process: ptr, code: u32) => i32>("TerminateProcess");
const errorMode = kernel.fn<(mode: u32) => u32>("SetErrorMode");
const lastError = kernel.fn<() => u32>("GetLastError");
const ticks = kernel.fn<() => u32>("GetTickCount");
const sleep = kernel.fn<(ms: u32) => void>("Sleep");
const metric = user.fn<(index: i32) => i32>("GetSystemMetrics");
const allowFront = user.fn<(process: u32) => i32>("AllowSetForegroundWindow");
const isSmall = user.fn<(window: ptr) => i32>("IsIconic");
const show = user.fn<(window: ptr, how: i32) => i32>("ShowWindow");
const toFront = user.fn<(window: ptr) => i32>("SetForegroundWindow");

const PATH_UNITS = 32768, STARTUP_BYTES = 104, WRITE = 0x40000000, READ = 0x80000000, SHARE_READ = 1, SHARE_WRITE = 2, OPEN_ALWAYS = 4, OPEN_EXISTING = 3, NORMAL = 0x80;
const NONE = 0xffffffff, SHUTTING_DOWN = 0x2000, RESTORE = 9, ENDED = 0, WELL = 1, GONE = 2000;
/** How long a new version has to say that it is well. A machine that is slow to open it the first time, with an antivirus, takes some seconds. */
const LONGEST_MS = 60_000;
/** Windows keeps a program that failed for seconds, to report it, and may ask the person what to do. A version that is watched ends at once: the code
 * says what it was. Any other gets the mode of the system, not the one of the launcher. */
const NO_REPORT = 3, SYSTEM_MODE = 0x04000000;
/** How long the app that asked to open again has to close. */
const CLOSING_MS = 15_000;

function handle(value: ptr): number {
  const at = mem.addr(value);
  return at > 0 && at < NONE ? at : 0;
}
/** For what the app gets as an inheritance. */
function inherited<T>(run: (security: number) => T): T {
  return withMemory(24, (at) => {
    mem.writeU32(at, 0, 24);
    mem.writeU32(at + 16, 0, 1);
    return run(at);
  });
}

/** Takes `open`; 0 while the app has it. */
function hold(path: string): number {
  return inherited((security) => withWide(path, (name) => handle(openFile(name, WRITE, SHARE_READ, security, OPEN_ALWAYS, NORMAL, 0))));
}

/** The window of the app that is open comes to the front. */
function showOpened(path: string): void {
  const file = withWide(path, (name) => handle(openFile(name, READ, SHARE_READ | SHARE_WRITE, 0, OPEN_EXISTING, NORMAL, 0)));
  if (file === 0) return;
  withMemory(16, (at) => {
    if (readFile(file, at, 4, at + 8, 0) === 0 || mem.readU32(at + 8) !== 4) return;
    const window = win32WindowOf(mem.readU32(at));
    if (window === 0) return;
    if (isSmall(window) !== 0) show(window, RESTORE);
    toFront(window);
  });
  closeHandle(file);
}

function give(name: string, value: string): void { withWide(name, (at) => withWide(value, (what) => setVariable(at, what))); }

class Windows implements System {
  constructor(
    private readonly updates: string, private readonly installed: string, private readonly program: string, private readonly args: string,
    private readonly lock: number, private readonly well: number,
  ) {}

  load(): DeviceState | null {
    const { address, bytes } = win32FileBytes(this.updates + "\\state", 1 << 22);
    if (address === 0) return null;
    const text = readUtf8(address, bytes);
    win32PagesFree(address);
    try { return readState(text); } catch { return null; }
  }
  save(state: DeviceState): void { if (!win32KeepFile(this.updates + "\\state", writeState(state))) throw new Error("the disk does not take the state"); }

  run(version: Installed, watch: boolean): End {
    const program = (version.folder === "" ? this.installed : this.updates + "\\" + version.folder) + "\\" + this.program.replaceAll("/", "\\");
    clearEvent(this.well);
    return withMemory(STARTUP_BYTES + 24 + 24, (from) => {
      const made = from + STARTUP_BYTES, both = made + 24, began = ticks();
      startup(from);
      if (watch) errorMode(NO_REPORT);
      const line = "\"" + program + "\"" + (this.args === "" ? "" : " " + this.args);
      if (withWide(program, (path) => withWide(line, (words) => start(path, words, 0, 0, 1, watch ? 0 : SYSTEM_MODE, 0, 0, from, made))) === 0) return { how: "missing", code: lastError() };
      const process = mem.readUsize(made), id = mem.readU32(made + 16);
      closeHandle(mem.readUsize(made + 8));
      allowFront(id);
      mem.writeU32(both, 0, id);
      seek(this.lock, 0, 0, 0);
      writeFile(this.lock, both, 4, both + 8, 0);
      try {
        if (!watch) return { how: "open" };
        mem.writeUsize(both, 0, process);
        mem.writeUsize(both + 8, 0, this.well);
        const what = waitFor(2, both, 0, LONGEST_MS);
        if (what === WELL) return { how: "open" };
        if (what !== ENDED) {
          terminate(process, 1);
          waitOne(process, GONE);
          return { how: "silent" };
        }
        exitCode(process, both);
        return metric(SHUTTING_DOWN) !== 0 ? { how: "leaving" } : { how: "ended", code: mem.readU32(both), ms: ticks() - began };
      } finally { closeHandle(process); }
    });
  }
}

/** Opens the app that is beside this program. Gives the code to end with. */
export function runLauncher(): number {
  const own = withMemory(PATH_UNITS * 2, (at) => { programPath(0, at, PATH_UNITS); return readWide(at); });
  const installed = own.slice(0, own.lastIndexOf("\\")) + "\\app", about = win32FileText(installed + "\\version.json");
  if (about === "") return 2;
  const { id, program, version } = JSON.parse<Shipped>(about), folder = win32LocalFolder(id), updates = folder + "\\updates", open = updates + "\\open";
  if (folder === "") return 3;
  withWide(updates, (at) => makeFolder(at, 0));
  let args = argumentsOf(readWide(mem.addr(commandLine())));
  const again = args.startsWith(AGAIN);
  if (again) args = args.slice(AGAIN.length).trim();
  let lock = hold(open);
  for (const began = ticks(); lock === 0 && again && ticks() - began < CLOSING_MS;) { sleep(20); lock = hold(open); }
  if (lock === 0) {
    if (args === "") { showOpened(open); return 0; }
    // An address or a file for the app: only another one of it takes them, and that one does not touch the updates.
    give("NATIVE_UPDATES", "");
    const other = new Windows(updates, installed, program, args, 0, 0);
    return other.run(other.load()?.current ?? version, false).how === "open" ? 0 : 1;
  }
  const well = inherited((security) => handle(makeEvent(security, 1, 0, 0)));
  give("NATIVE_UPDATES", lock + "," + well);
  give("NATIVE_UPDATES_FOLDER", updates);
  give("NATIVE_UPDATES_INSTALLED", installed);
  give("NATIVE_UPDATES_LAUNCHER", own);
  return launch(version, new Windows(updates, installed, program, args, lock, well));
}
