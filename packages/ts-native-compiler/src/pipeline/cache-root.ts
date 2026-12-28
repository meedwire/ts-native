/**
 * What the toolchain writes on this machine besides what was asked of it: one folder for every project and every worktree, with a limit.
 *
 *   <root>/<kind>/<name>    a file or a folder made once and only read after; the name has the digest of all that changes what is in it
 *   <root>/bounded/<name>/  what keeps itself under a limit of its own (a database)
 *   <root>/scratch/<pid>-*  the work of a process: it goes with the process, or when another one sees that the process is gone
 *
 * `TS_NATIVE_CACHE` is the folder and `TS_NATIVE_CACHE_MAX_MB` the limit of the entries. Above it the ones not used for longest go.
 */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const BOUNDED = "bounded", SCRATCH = "scratch", MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
/** An entry used this recently may be open in another process. */
const IN_USE = 10 * MINUTE;
const UNUSED = 30 * DAY;

export function cacheRoot(): string {
  const given = process.env.TS_NATIVE_CACHE;
  if (given !== undefined && given !== "") return given;
  return process.platform === "darwin" ? join(homedir(), "Library/Caches/ts-native") : join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "ts-native");
}

export function cacheLimit(): number {
  const given = Number(process.env.TS_NATIVE_CACHE_MAX_MB ?? "");
  return (Number.isFinite(given) && given > 0 ? given : 2048) * 1024 * 1024;
}

/** The folder of what has its own limit. */
export function boundedFolder(name: string): string { return join(cacheRoot(), BOUNDED, name); }
/** Where the folders of `scratchFolder` are. */
export function scratchRoot(): string { return join(cacheRoot(), SCRATCH); }

let sweepAtExit = false;
/**
 * The path of an entry. If it is there it counts as used now; if not, the caller makes it in a `scratchFolder` and gives it to `keep`.
 */
export function kept(kind: string, name: string): string {
  const path = join(cacheRoot(), kind, name), now = new Date();
  // Not there, or of another user: the caller sees which by `existsSync`.
  try { utimesSync(path, now, now); } catch { /* see above */ }
  return path;
}

/** Puts what was made in the place of the entry. Two processes may make the same: the first one stays. */
export function keep(made: string, place: string): void {
  mkdirSync(join(place, ".."), { recursive: true });
  try { renameSync(made, place); } catch (error) {
    if (!existsSync(place)) throw error;
    rmSync(made, { recursive: true, force: true });
  }
  if (sweepAtExit) return;
  sweepAtExit = true;
  process.once("exit", () => { sweepCache(); });
}

const mine = new Set<string>();
let removesAtExit = false;
/** A new folder for the work of this process. */
export function scratchFolder(name: string): string {
  const root = scratchRoot();
  mkdirSync(root, { recursive: true });
  if (!removesAtExit) {
    removesAtExit = true;
    removeAbandoned();
    process.once("exit", () => { for (const folder of mine) rmSync(folder, { recursive: true, force: true }); });
  }
  const folder = mkdtempSync(join(root, `${process.pid}-${name}-`));
  mine.add(folder);
  return folder;
}
export function removeScratch(folder: string): void {
  rmSync(folder, { recursive: true, force: true });
  mine.delete(folder);
}

export interface CacheEntry { kind: string; name: string; path: string; bytes: number; used: number }
/** The entries, the one not used for longest first. */
export function cacheEntries(): CacheEntry[] {
  const root = cacheRoot(), out: CacheEntry[] = [];
  for (const kind of namesIn(root)) {
    if (kind === BOUNDED || kind === SCRATCH) continue;
    for (const name of namesIn(join(root, kind))) {
      const path = join(root, kind, name);
      try { out.push({ kind, name, path, bytes: bytesOf(path), used: statSync(path).mtimeMs }); } catch { /* another process took it */ }
    }
  }
  return out.sort((a, b) => a.used - b.used);
}

export interface Swept { removed: number; freed: number; left: number }
/** Leaves the entries under the limit, and nothing of the processes that are gone. */
export function sweepCache(limit = cacheLimit(), now = Date.now()): Swept {
  let freed = removeAbandoned(), removed = 0;
  const entries = cacheEntries(), before = entries.reduce((sum, one) => sum + one.bytes, 0);
  // Down to a part of the limit: otherwise each new entry would sweep again.
  let left = before;
  const aim = before > limit ? limit * 0.8 : Number.POSITIVE_INFINITY;
  for (const one of entries) {
    if (now - one.used < IN_USE || left <= aim && now - one.used < UNUSED) break;
    if (!take(one.path)) continue;
    left -= one.bytes;
    freed += one.bytes;
    removed += 1;
  }
  return { removed, freed, left };
}

/** Takes away all that no process may have open: the entries, and what has its own limit. */
export function clearCache(now = Date.now()): Swept {
  const swept = sweepCache(0, now), bounded = join(cacheRoot(), BOUNDED);
  for (const name of namesIn(bounded)) {
    const path = join(bounded, name), bytes = bytesOf(path);
    if (now - lastWritten(path) < IN_USE || !take(path)) { swept.left += bytes; continue; }
    swept.freed += bytes;
    swept.removed += 1;
  }
  return swept;
}

/** Out of its place in one step, so that nobody finds the half of an entry. */
function take(path: string): boolean {
  const folder = scratchFolder("gone");
  try { renameSync(path, join(folder, basename(path))); } catch { return false; } finally { removeScratch(folder); }
  return true;
}

function removeAbandoned(): number {
  let freed = 0;
  const root = scratchRoot(), starts = new Map<number, number>();
  for (const name of namesIn(root)) {
    const path = join(root, name), owner = Number(name.split("-")[0]);
    try {
      if (owner === process.pid && mine.has(path) || isAlive(owner, statSync(path).birthtimeMs, starts)) continue;
      const bytes = bytesOf(path);
      rmSync(path, { recursive: true, force: true });
      freed += bytes;
    } catch { /* another process takes it away at the same time */ }
  }
  return freed;
}

/**
 * Whether the process that made a folder at `made` still runs. The system gives the number of a process that ended to a new one.
 * `starts` has when each process began: a process leaves many folders, and asking the system starts a program.
 */
function isAlive(pid: number, made: number, starts: Map<number, number>): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EPERM")) return false;
  }
  if (process.platform === "win32") return true;
  let started = starts.get(pid);
  if (started === undefined) {
    const said = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
    started = Date.parse((said.stdout ?? "").trim());
    starts.set(pid, started);
  }
  // `ps` counts in whole seconds. Some disks do not know when a folder was made.
  return Number.isNaN(started) || made <= 0 || started <= made + 2000;
}

function namesIn(folder: string): string[] {
  try { return readdirSync(folder); } catch { return []; }
}
/** When a file, or any in a folder, was last written. */
export function lastWritten(path: string): number {
  const about = lstatSync(path, { throwIfNoEntry: false });
  if (about === undefined) return 0;
  return about.isDirectory() ? namesIn(path).reduce((last, name) => Math.max(last, lastWritten(join(path, name))), about.mtimeMs) : about.mtimeMs;
}
/** What a file, or all that is in a folder, takes on the disk. Links are not followed. */
export function bytesOf(path: string): number {
  const about = statSync(path, { throwIfNoEntry: false });
  if (about === undefined) return 0;
  if (!about.isDirectory()) return about.size;
  try {
    return readdirSync(path, { withFileTypes: true }).reduce((sum, one) => one.isSymbolicLink() ? sum : sum + bytesOf(join(path, one.name)), 0);
  } catch { return 0; }
}
