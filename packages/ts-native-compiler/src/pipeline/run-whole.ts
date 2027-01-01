/** Runs a command and prints what it said when it ends, whole: nothing of it falls in the middle of the line that says how far the compilation is. */
import { spawnSync } from "node:child_process";

/** What it ended with, or null if it did not run. */
export function runWhole(command: string, args: readonly string[], options: { readonly cwd?: string; readonly input?: string } = {}): number | null {
  const { status, stdout, stderr, error } = spawnSync(command, args, { ...options, encoding: "utf8", maxBuffer: Number.POSITIVE_INFINITY });
  if (stdout) console.log(stdout.trimEnd());
  if (stderr) console.error(stderr.trimEnd());
  if (error !== undefined) console.error(`${command}: ${error.message}`);
  return status;
}
