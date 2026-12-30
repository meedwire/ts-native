// What `set` gave to the system outlives a process killed with no `flush`, also after the file was rewritten, and while a process holds the file
// no other opens it. The program starts itself again for each part.
import "native:string";
import { spawnSync } from "native:child_process";
import { console } from "native:console";
import { mkdirSync, readFileSync, rmSync } from "native:fs";
import { tmpdir } from "native:os";
import { process } from "native:process";
import { openKvAt } from "@meedwire/native-kv";

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error("kv_killed: " + what);
}
function child(step: string, folder: string): { signal: string | null; out: string } {
  const done = spawnSync(process.argv[0] ?? "", [folder, step], { encoding: "utf8" });
  return { signal: done.signal, out: String(done.stdout) + String(done.stderr) };
}

const step = process.argv[process.argv.length - 1] ?? "", given = process.argv[process.argv.length - 2] ?? "";
if (step === "write") {
  const box = openKvAt(given + "/a.kv");
  box.set("name", "written and killed");
  process.kill(process.pid, "SIGKILL");
} else if (step === "rewrite") {
  const box = openKvAt(given + "/a.kv");
  // Enough old values for the store to rewrite its file more than once.
  for (let turn = 0; turn < 500; turn++) box.set("big/" + String(turn % 3), "x".repeat(1000) + String(turn));
  box.set("last", 500);
  process.kill(process.pid, "SIGKILL");
} else if (step === "open") {
  try {
    openKvAt(given + "/a.kv").close();
    console.log("opened");
  } catch (error) {
    console.log(error instanceof Error ? error.message : "?");
  }
} else if (process.argv.slice(2).length === 0) {
  // Only the run with no argument starts others: a child that fell here would start itself without end.
  const folder = tmpdir() + "/native-kv-killed-" + String(process.pid), path = folder + "/a.kv";
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  const killed = child("write", folder);
  check(killed.signal === "SIGKILL", "not killed: " + killed.out);
  const box = openKvAt(path);
  console.log("killed " + String(box.getString("name")) + " lost " + String(box.lost));
  const held = child("open", folder).out.trim();
  check(held.includes(path) && held.includes("already open"), "a second process: " + held);
  console.log("held");
  box.close();
  check(child("open", folder).out.trim() === "opened", "not let go");

  const rewritten = child("rewrite", folder);
  check(rewritten.signal === "SIGKILL", "not killed after rewriting: " + rewritten.out);
  const again = openKvAt(path);
  const big = again.getString("big/1");
  console.log("rewritten " + String(again.getNumber("last")) + " " + String(again.getString("name")) + " " + (big === undefined ? "none" : big.slice(1000)) + " lost " + String(again.lost));
  check(readFileSync(path).length < 100000, "the file was never rewritten");
  again.close();
  rmSync(folder, { recursive: true, force: true });
  console.log("NATIVE_KV_KILLED_DONE");
} else {
  throw new Error("kv_killed: unknown step " + step);
}
