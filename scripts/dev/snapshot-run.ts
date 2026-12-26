#!/usr/bin/env bun
/**
 * Runs a long check against a SNAPSHOT of the working tree, so editing can go on
 * while it runs: a git worktree outside the repo, synced with rsync (tracked
 * and untracked files; out/, .cache/, build outputs and node_modules excluded —
 * node_modules and .cache are symlinked).
 *
 *   bun run scripts/dev/snapshot-run.ts --log=/tmp/full.log -- bun run check:compiler
 *
 * Prints the snapshot dir and exits with the command's status.
 */
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const separator = process.argv.indexOf("--");
const options = process.argv.slice(2, separator < 0 ? undefined : separator);
const command = separator < 0 ? [] : process.argv.slice(separator + 1);
const option = (name: string): string | undefined => options.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const snapshot = option("dir") ?? join(tmpdir(), "ntsc-snapshot");
const logPath = option("log");
if (command.length === 0) {
  console.error("usage: snapshot-run.ts [--dir=path] [--log=file] -- <command...>");
  process.exit(2);
}

function run(cmd: string, args: string[], cwd: string): void {
  const result = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${result.stderr || result.stdout}`);
}

if (!existsSync(join(snapshot, ".git"))) {
  mkdirSync(join(snapshot, ".."), { recursive: true });
  run("git", ["worktree", "add", "--detach", snapshot, "HEAD"], ROOT);
}
const excludes = [".git", "node_modules", "out", ".cache", "build", ".gradle", ".cxx", "DerivedData"];
run("rsync", ["-a", "--delete", ...excludes.flatMap((name) => ["--exclude", name]), `${ROOT}/`, `${snapshot}/`], ROOT);

// The same dependencies and download cache, without copying them.
function linkDependencies(dir: string, depth: number): void {
  if (depth > 3) return;
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (!entry.isDirectory() || excludes.includes(entry.name) && entry.name !== "node_modules") continue;
    const relative = dir === "" ? entry.name : `${dir}/${entry.name}`;
    if (entry.name === "node_modules") {
      const target = join(snapshot, relative);
      if (!existsSync(target)) symlinkSync(join(ROOT, relative), target);
      continue;
    }
    linkDependencies(relative, depth + 1);
  }
}
linkDependencies("", 0);
const cacheLink = join(snapshot, ".cache");
if (!existsSync(cacheLink) && existsSync(join(ROOT, ".cache"))) symlinkSync(join(ROOT, ".cache"), cacheLink);
if (existsSync(cacheLink) && !lstatSync(cacheLink).isSymbolicLink()) throw new Error("snapshot .cache is not a link");

console.log(`snapshot: ${snapshot}`);
const result = spawnSync(command[0]!, command.slice(1), { cwd: snapshot, encoding: "utf8", maxBuffer: 1 << 30 });
const output = (result.stdout ?? "") + (result.stderr ?? "");
if (logPath) {
  // Synchronous: process.exit below would drop a stream that has not flushed.
  writeFileSync(logPath, output + `\nexit=${result.status}\n`);
} else {
  process.stdout.write(output);
}
console.log(`exit=${result.status}`);
process.exit(result.status ?? 1);
