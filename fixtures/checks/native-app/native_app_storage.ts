// What a store keeps outlives the process: run it, and it starts itself again to read what it wrote, to be killed with what was flushed, to end
// with no `flush`, and to find a file cut in the middle.
import { spawnSync } from "native:child_process";
import { console } from "native:console";
import { JSON } from "native:json";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "native:fs";
import { process } from "native:process";
import { setTimeout } from "native:timers";
import { dataFolder, openStore } from "@meedwire/native-app/storage";

const ID = "dev.nativets.prova.storage";

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error("native_app_storage: " + what);
}
function child(step: string): { status: number | null; signal: string | null; out: string } {
  const done = spawnSync(process.argv[0] ?? "", [step], { encoding: "utf8" });
  return { status: done.status, signal: done.signal, out: String(done.stdout) + String(done.stderr) };
}

const step = process.argv[process.argv.length - 1] ?? "";
if (step === "read") {
  const store = openStore("prova", ID);
  console.log(JSON.stringify([store.read("name"), store.read("gone"), store.keys()]));
} else if (step === "killed") {
  const store = openStore("prova", ID);
  store.write("name", "killed");
  store.flush();
  process.kill(process.pid, "SIGKILL");
} else if (step === "exit") {
  openStore("prova", ID).write("name", "left at exit");
  process.exit(0);
} else {
  const folder = dataFolder(ID);
  check(folder.endsWith("/Library/Application Support/" + ID), folder);
  rmSync(folder, { recursive: true, force: true });
  check(dataFolder(ID) === folder && existsSync(folder), "the folder is not made");
  let said = "";
  try { dataFolder(); } catch (error) { said = error instanceof Error ? error.message : ""; }
  check(said.startsWith("native-app: this program has no app id"), "without id: " + said);
  for (const name of ["..", "a/b", "é"]) {
    let refused = false;
    try { openStore(name, ID); } catch { refused = true; }
    check(refused, "took the name " + name);
  }

  const store = openStore("prova", ID);
  check(openStore("prova", ID) === store, "two stores for one name");
  store.write("name", "Pão de queijo 😀 \"x\"\n");
  store.write("gone", "1");
  check(store.remove("gone") && !store.remove("gone"), "remove");
  check(!existsSync(folder + "/prova.json"), "written in the same turn");
  setTimeout((): void => {
    check(existsSync(folder + "/prova.json"), "not written after the turn");
    const again = child("read");
    console.log("reopened " + again.out.trim());

    const killed = child("killed");
    check(killed.signal === "SIGKILL", "not killed: " + killed.out);
    console.log("killed " + child("read").out.trim());

    check(child("exit").status === 0, "exit");
    console.log("exit " + child("read").out.trim());

    const whole = readFileSync(folder + "/prova.json", "utf8");
    for (const cut of [0, 1, Math.floor(whole.length / 2), whole.length - 1]) {
      writeFileSync(folder + "/prova.json", whole.slice(0, cut));
      check(child("read").out.trim() === "[null,null,[]]", "cut at " + cut + ": " + child("read").out);
    }
    const bad = readdirSync(folder).filter((name) => name.startsWith("prova.json.bad-"));
    check(bad.length > 0 && !existsSync(folder + "/prova.json"), "the bad file is not set aside");
    rmSync(folder, { recursive: true, force: true });
    console.log("NATIVE_APP_STORAGE_DONE");
  }, 20);
}
