// native:child_process: spawn (stdout, exit code, signal, stdin, ENOENT and the
// spawn/exit/close order), exec/execFile (env, Command failed), spawnSync (input,
// cwd, timeout) and execSync. Compared with Node.
import { spawn, exec, execFile, spawnSync, execSync } from "native:child_process";
import process from "native:process";
import { console } from "native:console";
import type { Buffer } from "native:buffer";
import { JSON } from "native:json";
import "native:string";

const steps: (() => void)[] = [];
function next(): void {
  const step = steps.shift();
  if (step !== undefined) step();
}

steps.push(() => {
  const events: string[] = [];
  const child = spawn("/bin/echo", ["hello", "world"]);
  let out = "";
  child.stdout!.on("data", (chunk: Buffer) => { out += chunk.toString(); });
  child.on("spawn", () => { events.push("spawn"); });
  child.on("exit", (code: number | null, signal: string | null) => { events.push("exit " + code + " " + signal); });
  child.on("close", (code: number | null) => {
    events.push("close " + code);
    console.log("echo: " + JSON.stringify(out) + " | " + events.join(", ") + " | pid " + (typeof child.pid));
    next();
  });
});

steps.push(() => {
  const child = spawn("sh", ["-c", "exit 3"]);
  child.on("close", (code: number | null, signal: string | null) => {
    console.log("exit 3: " + code + " " + signal + " exitCode=" + child.exitCode);
    next();
  });
});

steps.push(() => {
  const child = spawn("sh", ["-c", "kill -TERM $$"]);
  child.on("exit", (code: number | null, signal: string | null) => {
    console.log("signal: " + code + " " + signal + " signalCode=" + child.signalCode);
    next();
  });
});

steps.push(() => {
  const child = spawn("cat");
  let out = "";
  child.stdout!.on("data", (chunk: Buffer) => { out += chunk.toString(); });
  child.on("close", (code: number | null) => {
    console.log("cat: " + JSON.stringify(out) + " " + code);
    next();
  });
  child.stdin!.write("line one\n");
  child.stdin!.end("line two\n");
});

steps.push(() => {
  const child = spawn("ntsc-no-such-command-xyz", ["a"]);
  child.on("error", (error: Error & { code?: string; errno?: number; syscall?: string; path?: string; spawnargs?: string[] }) => {
    console.log("enoent: " + error.message + " | " + error.code + " " + error.errno + " " + error.syscall + " " + error.path + " " + JSON.stringify(error.spawnargs));
  });
  child.on("close", (code: number | null) => {
    console.log("enoent close: " + code + " pid " + child.pid);
    next();
  });
});

steps.push(() => {
  exec("echo $NTSC_FIXTURE_VAR", { env: { NTSC_FIXTURE_VAR: "from-env", PATH: process.env.PATH } }, (error, stdout, stderr) => {
    console.log("exec env: " + (error === null) + " " + JSON.stringify(stdout) + " " + JSON.stringify(stderr));
    exec("echo oops 1>&2; exit 2", (failure, out, err) => {
      const record = failure as (Error & { code?: number | string; killed?: boolean; signal?: string | null; cmd?: string }) | null;
      console.log("exec failure: " + JSON.stringify(record === null ? null : record.message) + " code=" + (record === null ? "" : record.code) + " killed=" + (record === null ? "" : record.killed) + " cmd=" + (record === null ? "" : record.cmd) + " " + JSON.stringify(out) + " " + JSON.stringify(err));
      execFile("/bin/echo", ["a", "b"], (fileError, fileOut) => {
        console.log("execFile: " + (fileError === null) + " " + JSON.stringify(fileOut));
        next();
      });
    });
  });
});

steps.push(() => {
  const sync = spawnSync("sh", ["-c", "echo out; echo err 1>&2; exit 5"], { encoding: "utf8" });
  console.log("spawnSync: status=" + sync.status + " signal=" + sync.signal + " stdout=" + JSON.stringify(sync.stdout) + " stderr=" + JSON.stringify(sync.stderr) + " pid " + (sync.pid > 0));
  const fed = spawnSync("cat", { input: "fed through stdin" });
  console.log("spawnSync input: " + fed.stdout.toString() + " " + fed.status);
  const where = spawnSync("pwd", { cwd: "/", encoding: "utf8" });
  console.log("spawnSync cwd: " + JSON.stringify(where.stdout));
  const slow = spawnSync("sleep", ["5"], { timeout: 100 });
  const timeout = slow.error as (Error & { code?: string }) | undefined;
  console.log("spawnSync timeout: " + (timeout === undefined ? "none" : timeout.code + " " + timeout.message) + " signal=" + slow.signal + " status=" + slow.status);
  console.log("execSync: " + JSON.stringify(execSync("echo hi").toString()));
  try {
    execSync("exit 4", { stdio: "pipe" });
  } catch (error) {
    if (error instanceof Error) {
      const record = error as Error & { status?: number };
      console.log("execSync failure: " + record.message + " status=" + record.status);
    }
  }
  next();
});

next();
