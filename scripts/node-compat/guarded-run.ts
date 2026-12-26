/**
 * Runs a command the rulers do not trust (a compiled Node test) so that it cannot take the
 * machine down. A ported test that relaunches `process.execPath` relaunches ITSELF in a native
 * binary: a fork bomb. Two guards, both outside the runtime:
 *
 *  (a) the child gets its own process group (`detached` = setsid); on timeout and when it ends,
 *      the whole GROUP is killed, so a leftover grandchild never survives the test;
 *  (b) while it runs, every 500 ms the runner counts the processes whose command line starts with
 *      the binary's path. Past `BOMB_LIMIT` it kills them all by pid (looping until none is left),
 *      deletes the binary and reports a `fork-bomb`.
 *
 * Process listing: Linux reads `/proc/<pid>/cmdline`; other systems (macOS) use `pgrep -f`.
 * Not covered: a bomb that forks faster than the 500 ms sample (the group kill still catches it at
 * the end, the limit is only a ceiling for the time in between), a descendant that calls
 * `setsid`/`setpgid` itself (leaves the group but is still found by path), and a runner killed by
 * SIGKILL (the `exit`/SIGINT/SIGTERM hooks cover the rest). Static guard: `out-of-scope.ts`.
 */
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";

export const BOMB_LIMIT = 40;
const SAMPLE_MS = 500;

export interface Exec {
  status: number | null;
  signal: string | null;
  output: string;
  /** Number of processes seen when the bomb limit tripped; undefined when it never did. */
  forkBomb?: number;
}

/** Regex source matching a command line that starts with `binary` (alone or followed by arguments). */
export function commandLinePattern(binary: string): string {
  return `^${binary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`;
}

/** Pids whose command line matches `pattern`, excluding this process. */
export function matchingPids(pattern: string): number[] {
  const regex = new RegExp(pattern);
  if (process.platform === "linux") {
    const pids: number[] = [];
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
      try {
        if (regex.test(readFileSync(`/proc/${name}/cmdline`, "utf8").replaceAll("\0", " ").trimEnd())) pids.push(Number(name));
      } catch {
        // The process ended between the listing and the read.
      }
    }
    return pids;
  }
  const listed = spawnSync("pgrep", ["-f", pattern], { encoding: "utf8" });
  return listed.stdout.split("\n").filter((line) => /^\d+$/.test(line)).map(Number).filter((pid) => pid !== process.pid);
}

function killQuietly(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone.
  }
}

/** SIGKILLs every process matching `pattern`, again and again, until none is left (or 50 rounds). */
export function killAllMatching(pattern: string): void {
  for (let round = 0; round < 50; round++) {
    const pids = matchingPids(pattern);
    if (pids.length === 0) return;
    for (const pid of pids) killQuietly(pid, "SIGKILL");
  }
}

const liveGroups = new Set<number>();
function killLiveGroups(): void {
  for (const group of liveGroups) killQuietly(-group, "SIGKILL");
}
process.on("exit", killLiveGroups);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { killLiveGroups(); process.exit(130); });

/**
 * Runs `cmd` in its own process group. With `watchBinary` (the compiled test), also samples the
 * number of processes running that binary and aborts on a fork bomb.
 */
export function runGuarded(cmd: string, argv: string[], options: { cwd: string; timeoutMs: number; env?: Record<string, string>; watchBinary?: string }): Promise<Exec> {
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { cwd: options.cwd, detached: true, ...(options.env ? { env: { ...process.env, ...options.env } } : {}) });
    const group = child.pid;
    if (group !== undefined) liveGroups.add(group);
    let output = "";
    let finished = false;
    let bomb: number | undefined;
    const pattern = options.watchBinary === undefined ? undefined : commandLinePattern(options.watchBinary);
    const finish = (status: number | null, signal: string | null): void => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearInterval(sampler);
      if (group !== undefined) {
        killQuietly(-group, "SIGKILL");
        liveGroups.delete(group);
      }
      if (pattern !== undefined) killAllMatching(pattern);
      resolve({ status, signal, output, ...(bomb === undefined ? {} : { forkBomb: bomb }) });
    };
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    const timer = setTimeout(() => finish(null, "SIGKILL"), options.timeoutMs);
    const sampler = setInterval(() => {
      if (pattern === undefined || finished) return;
      const count = matchingPids(pattern).length;
      if (count <= BOMB_LIMIT) return;
      bomb = count;
      if (options.watchBinary !== undefined) rmSync(options.watchBinary, { force: true });
      finish(null, "SIGKILL");
    }, SAMPLE_MS);
    child.on("error", () => finish(null, null));
    // `exit` (not `close`): a grandchild holding the pipes must not keep the test waiting.
    child.on("exit", (status, signal) => setTimeout(() => finish(status, signal), 50));
  });
}
