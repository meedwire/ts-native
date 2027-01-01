/**
 * What a command made, and all that it looked at to make it: with nothing of that changed, a second time has nothing to do.
 *
 * The list is not written by hand. A compilation runs with `trace-preload.ts`, which writes down each file it read, each name it looked for
 * and each folder it listed, its own code included. What a program of the system reads by itself (clang, swiftc, codesign) is in the key,
 * by the version of the tools. In doubt the answer is to make it again.
 *
 * Nothing here loads the compiler: who asks has to know in a few milliseconds.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { dirname, join, resolve } from "node:path";
import { cacheRoot } from "../pipeline/cache-root.ts";
import { DepStates, depsFromTrace, readBuildTrace, type Dep } from "./deps.ts";

const VERSION = 1;

/** What a dependency was, and by which marks of the disk it is the same with no need to read it. */
export type Seen = readonly [dep: Dep, state: string, mark: string];
type Made = readonly [path: string, mark: string];
export interface BuildRecord {
  readonly version: typeof VERSION;
  readonly key: string;
  readonly deps: readonly Seen[];
  readonly made: readonly Made[];
  /** Of who writes it. */
  readonly notes: Readonly<Record<string, string>>;
}

/** The system changes `ctime` when it writes a file, and no program can put it back. */
function markOf(path: string): string {
  const about = statSync(path, { throwIfNoEntry: false });
  return about === undefined ? "-" : `${about.ino} ${about.size} ${about.mtimeMs} ${about.ctimeMs}`;
}
/** Of what was made: opening an app writes in the `ctime` of its files. */
export function markOfMade(path: string): string {
  const about = statSync(path, { throwIfNoEntry: false });
  return about === undefined ? "-" : `${about.ino} ${about.size} ${about.mtimeMs}`;
}
export const digestOf = (text: string | Buffer): string => createHash("sha256").update(text).digest("hex");

/** All the files in a folder, or the file itself. */
export function filesIn(path: string): string[] {
  const about = statSync(path, { throwIfNoEntry: false });
  if (about === undefined) return [];
  return about.isDirectory() ? readdirSync(path).sort().flatMap((name) => filesIn(join(path, name))) : [path];
}
/** The same for what a command reads: a folder is also the names in it. */
export function depsIn(path: string): Dep[] {
  const about = statSync(path, { throwIfNoEntry: false });
  if (about?.isDirectory() !== true) return [`f:${path}`];
  return [`d:${path}`, ...readdirSync(path).sort().flatMap((name) => depsIn(join(path, name)))];
}

const linkOf = (path: string): string => { try { return readlinkSync(path); } catch { return ""; } };
const realOf = (path: string): string => { try { return realpathSync(path); } catch { return path; } };
/** The tools that the system gives, by the marks of their files. */
function toolsOf(): string[] {
  const clang = Bun.which("clang") ?? "", tools = [clang, markOfMade(realOf(clang))];
  if (process.platform !== "darwin") return tools;
  const folder = process.env.DEVELOPER_DIR || linkOf("/var/db/xcode_select_link") || "/Library/Developer/CommandLineTools";
  tools.push(folder);
  for (const bin of ["Toolchains/XcodeDefault.xctoolchain/usr/bin", "usr/bin"]) for (const tool of ["clang", "ld", "swift-frontend"]) tools.push(markOfMade(join(folder, bin, tool)));
  for (const sdks of ["Platforms/MacOSX.platform/Developer/SDKs", "SDKs"]) tools.push(linkOf(join(folder, sdks, "MacOSX.sdk")), markOfMade(join(folder, sdks, "MacOSX.sdk/SDKSettings.json")));
  return tools;
}
// These change how a program is made and not what it is, or are in the key by another way.
const NOT_OF_BUILD = /^NTSC_(?:ASM_JOBS|LIVE_|PROGRESS$|BUILD_TRACE_|CHECK_)|^TS_NATIVE_CACHE/;
const OF_BUILD = /^(?:NTSC_|TS_NATIVE_|SDKROOT$|MACOSX_DEPLOYMENT_TARGET$|CPATH$|C_INCLUDE_PATH$|LIBRARY_PATH$|CCC_OVERRIDE_OPTIONS$|BUN_OPTIONS$)/;
/** The key of a command: what it was asked, by whom, and with which tools. `also`: the variables that only who asks knows. */
export function buildKey(asked: unknown, also?: RegExp): string {
  const env = Object.entries(process.env).filter(([name]) => (OF_BUILD.test(name) || also?.test(name) === true) && !NOT_OF_BUILD.test(name)).sort();
  return digestOf(JSON.stringify([VERSION, asked, env, Bun.version, process.platform, process.arch, release(), toolsOf()]));
}

/** The record, if its files are there and nothing that it was made of changed. */
export function currentRecord(file: string, key: string): BuildRecord | undefined {
  let record: BuildRecord;
  try { record = JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; }
  if (record.version !== VERSION || record.key !== key || record.made.some(([path, mark]) => markOfMade(path) !== mark)) return undefined;
  const states = new DepStates("/");
  let marked = false;
  const deps: Seen[] = [];
  for (const [dep, state, mark] of record.deps) {
    const now = markOf(dep.slice(2));
    if (now !== mark && states.state(dep) !== state) return undefined;
    marked ||= now !== mark;
    deps.push([dep, state, now]);
  }
  // Touched, or listed again, and with the same in it: the next time does not have to read it.
  if (marked) writeRecord(file, { ...record, deps });
  return record;
}

export function writeRecord(file: string, record: BuildRecord): void {
  mkdirSync(dirname(file), { recursive: true });
  const half = `${file}.${process.pid}`;
  writeFileSync(half, JSON.stringify(record));
  renameSync(half, file);
}
export const forgetRecord = (file: string): void => rmSync(file, { force: true });
export const madeOf = (files: readonly string[]): Made[] => files.map((path) => [path, markOfMade(path)]);

/** `deps` as they are now: of a file that was read a moment ago by who asks. */
export function seenNow(deps: readonly Dep[]): Seen[] {
  const states = new DepStates("/");
  return deps.map((dep) => { const mark = markOf(dep.slice(2)); return [dep, states.state(dep), mark]; });
}

export interface Tracer {
  /** What goes to Bun before the name of the program. */
  readonly bun: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** What the command looked at, or undefined if something of it changed since: what was made may be of neither. `out`: where it wrote. */
  readonly seen: (out: string) => Seen[] | undefined;
}
/** Traces the command that begins now, which runs in `folder`. `file` is only for this. */
export function traceBuild(file: string, folder: string): Tracer {
  const started = Date.now();
  rmSync(file, { force: true });
  mkdirSync(dirname(file), { recursive: true });
  return {
    bun: [`--preload=${join(import.meta.dir, "trace-preload.ts")}`],
    env: { NTSC_BUILD_TRACE_OUT: file },
    seen: (out) => {
      const trace = readBuildTrace(file);
      rmSync(file, { force: true });
      if (trace === null) return undefined;
      const traced = depsFromTrace(trace, "/", [out, cacheRoot(), "/dev"]);
      // Bun reads these of the folder where it runs, and tells nobody.
      for (const name of [".env", ".env.local", ".env.development", ".env.development.local", "bunfig.toml"]) traced.deps.push(`f:${resolve(folder, name)}`);
      // A record has whole paths: `/` is not the folder where who asks is.
      const seen = seenNow(traced.deps.map((dep) => `${dep.slice(0, 2)}${resolve("/", dep.slice(2))}`));
      return new DepStates("/").stableSince(traced, started) ? seen : undefined;
    },
  };
}
