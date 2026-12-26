// Typed port of Node's test/common/child_process.js (v22.22.2). The debugging
// fields Node puts on the thrown Error (options, command) go through
// Object.assign, and the env diff through common.getKey/setKey (TS Native
// Strong has no computed keys); the values are the same.
import assert from "native:assert";
import process from "native:process";
import { console } from "native:console";
import { setTimeout } from "native:timers";
import { spawnSync, execFileSync } from "native:child_process";
import util from "native:util";
import "native:string";
import * as common from "./index.ts";

declare global {
  interface ErrorConstructor {
    /** V8: records the stack at the call, omitting frames above `constructorOpt`. */
    captureStackTrace(targetObject: object, constructorOpt?: (...args: never[]) => unknown): void;
  }
}

// Workaround for Windows Server 2008R2
// When CMD is used to launch a process and CMD is killed too quickly, the
// process can stay behind running in suspended state, never completing.
export function cleanupStaleProcess(filename: string): void {
  if (!common.isWindows) {
    return;
  }
  process.once("beforeExit", (): void => {
    const basename = filename.replace(/.*[/\\]/g, "");
    try {
      execFileSync(`${process.env.SystemRoot}\\System32\\wbem\\WMIC.exe`, [
        "process",
        "where",
        `commandline like '%${basename}%child'`,
        "delete",
        "/nointeractive",
      ]);
    } catch {
      // Ignore failures, there might not be any stale process to clean up.
    }
  });
}

// This should keep the child process running long enough to expire
// the timeout.
export const kExpiringChildRunTime = common.platformTimeout(20 * 1000);
export const kExpiringParentTimer = 1;
assert(kExpiringChildRunTime > kExpiringParentTimer);

export function logAfterTime(time: number): void {
  setTimeout((): void => {
    // The following console statements are part of the test.
    console.log("child stdout");
    console.error("child stderr");
  }, time);
}

/** What an output must match: the exact text, a RegExp, or a checker that throws when it does not. */
export type OutputCheck = string | RegExp | ((output: string) => void);

function checkOutput(str: string, check: OutputCheck): { passed: boolean; reason?: string } {
  if ((check instanceof RegExp && !check.test(str)) ||
    (typeof check === "string" && check !== str)) {
    return { passed: false, reason: `did not match ${util.inspect(check)}` };
  }
  if (typeof check === "function") {
    try {
      check(str);
    } catch (error) {
      return {
        passed: false,
        reason: `did not match expectation, checker throws:\n${util.inspect(error)}`,
      };
    }
  }
  return { passed: true };
}

export interface SyncExitExpectations {
  status?: number | null;
  signal?: string | null;
  stderr?: OutputCheck;
  stdout?: OutputCheck;
  trim?: boolean;
}

type SpawnOptions = import("native:child_process").SpawnSyncOptions;
/** spawnSync's arguments: the command, its arguments and the options. */
export type SpawnArgs = [command: string, args?: readonly string[], options?: SpawnOptions];
type SpawnResult = ReturnType<typeof spawnSync>;

function expectSyncExit(caller: (...args: never[]) => unknown, spawnArgs: SpawnArgs, {
  status,
  signal,
  stderr: stderrCheck,
  stdout: stdoutCheck,
  trim = false,
}: SyncExitExpectations): { child: SpawnResult; stderr: string | undefined; stdout: string | undefined } {
  const child = spawnSync(...spawnArgs);
  const failures: string[] = [];
  let stderrStr: string | undefined, stdoutStr: string | undefined;
  if (status !== undefined && child.status !== status) {
    failures.push(`- process terminated with status ${child.status}, expected ${status}`);
  }
  if (signal !== undefined && child.signal !== signal) {
    failures.push(`- process terminated with signal ${child.signal}, expected ${signal}`);
  }

  function logAndThrow(): never {
    const tag = `[process ${child.pid}]:`;
    console.error(`${tag} --- stderr ---`);
    console.error(stderrStr === undefined ? child.stderr.toString() : stderrStr);
    console.error(`${tag} --- stdout ---`);
    console.error(stdoutStr === undefined ? child.stdout.toString() : stdoutStr);
    console.error(`${tag} status = ${child.status}, signal = ${child.signal}`);

    const error = new Error(`${failures.join("\n")}`);
    const options = spawnArgs[2];
    if (typeof options === "object" && options !== null) {
      const envInOptions = options.env;
      // If the env is overridden in the spawn options, include it in the error
      // object for easier debugging.
      if (typeof envInOptions === "object" && envInOptions !== null && envInOptions !== process.env) {
        // Only include the environment variables that are different from
        // the current process.env to avoid cluttering the output.
        const env: Record<string, string | undefined> = {};
        Object.assign(error, { options: { ...options, env } });
        for (const key of Object.keys(envInOptions)) {
          if (common.getKey(envInOptions, key) !== common.getKey(process.env, key)) {
            common.setKey(env, key, common.getKey(envInOptions, key));
          }
        }
      } else {
        Object.assign(error, { options });
      }
    }
    let command = spawnArgs[0];
    const args = spawnArgs[1];
    if (Array.isArray(args)) {
      command += " " + args.join(" ");
    }
    Object.assign(error, { command });
    Error.captureStackTrace(error, caller);
    throw error;
  }

  // If status and signal are not matching expectations, fail early.
  if (failures.length !== 0) {
    logAndThrow();
  }

  if (stderrCheck !== undefined) {
    const text = child.stderr.toString();
    stderrStr = text;
    const { passed, reason } = checkOutput(trim ? text.trim() : text, stderrCheck);
    if (!passed) {
      failures.push(`- stderr ${reason}`);
    }
  }
  if (stdoutCheck !== undefined) {
    const text = child.stdout.toString();
    stdoutStr = text;
    const { passed, reason } = checkOutput(trim ? text.trim() : text, stdoutCheck);
    if (!passed) {
      failures.push(`- stdout ${reason}`);
    }
  }
  if (failures.length !== 0) {
    logAndThrow();
  }
  return { child, stderr: stderrStr, stdout: stdoutStr };
}

/** spawnSync's arguments followed by the expectations, as Node's helpers take them. */
type SpawnArgsThenExpectations = (string | readonly string[] | SpawnOptions | SyncExitExpectations)[];

/**
 * spawnSync's arguments out of the list before the expectations. A lone second argument
 * that is not an array is the options (spawnSync(file, options)); spawnSync treats
 * spawnSync(file, undefined, options) the same way.
 */
function toSpawnArgs(list: SpawnArgsThenExpectations): SpawnArgs {
  const command = list[0] as string;
  if (list.length < 2) return [command];
  const second = list[1];
  if (list.length === 2) {
    return Array.isArray(second) ? [command, second as readonly string[]] : [command, undefined, second as SpawnOptions];
  }
  return [command, second as readonly string[] | undefined, list[2] as SpawnOptions];
}

export function spawnSyncAndExit(...args: SpawnArgsThenExpectations): ReturnType<typeof expectSyncExit> {
  const spawnArgs = toSpawnArgs(args.slice(0, args.length - 1));
  const expectations = args[args.length - 1] as SyncExitExpectations;
  return expectSyncExit(spawnSyncAndExit, spawnArgs, expectations);
}

export function spawnSyncAndExitWithoutError(...args: SpawnArgs): ReturnType<typeof expectSyncExit> {
  return expectSyncExit(spawnSyncAndExitWithoutError, [...args], {
    status: 0,
    signal: null,
  });
}

export function spawnSyncAndAssert(...args: SpawnArgsThenExpectations): ReturnType<typeof expectSyncExit> {
  const spawnArgs = toSpawnArgs(args.slice(0, args.length - 1));
  const expectations = args[args.length - 1] as SyncExitExpectations;
  return expectSyncExit(spawnSyncAndAssert, spawnArgs, {
    status: 0,
    signal: null,
    ...expectations,
  });
}
