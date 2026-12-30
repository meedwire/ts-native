// What a store keeps outlives the process: run it, and it starts itself again to write, to be killed or to end with no `flush`, to read what was
// left, to find a file cut in the middle and to bring what an older version kept. A store is of one process, so this one only starts the others.
import { spawnSync } from "native:child_process";
import { console } from "native:console";
import { JSON } from "native:json";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "native:fs";
import { process } from "native:process";
import { createKv, dataFolder, deleteKv, deleteStore, existsKv, openStore } from "@meedwire/native-app/storage";

const ID = "dev.nativets.prova.storage";

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error("native_app_storage: " + what);
}
function child(step: string): { status: number | null; signal: string | null; out: string } {
  const done = spawnSync(process.argv[0] ?? "", [step], { encoding: "utf8" });
  return { status: done.status, signal: done.signal, out: String(done.stdout) + String(done.stderr) };
}
function read(): string {
  const done = child("read");
  check(done.status === 0, "read: " + done.out);
  return done.out.trim();
}

const step = process.argv[process.argv.length - 1] ?? "";
if (step === "read") {
  const store = openStore("prova", ID);
  console.log(JSON.stringify([store.read("name"), store.read("gone"), store.keys()]));
} else if (step === "write") {
  const store = openStore("prova", ID);
  check(openStore("prova", ID) === store, "two stores for one name");
  store.write("name", "Pão de queijo 😀 \"x\"\n");
  store.write("gone", "1");
  check(store.remove("gone") && !store.remove("gone"), "remove");
} else if (step === "killed") {
  openStore("prova", ID).write("name", "killed");
  process.kill(process.pid, "SIGKILL");
} else if (step === "exit") {
  openStore("prova", ID).write("name", "left at exit");
  process.exit(0);
} else if (step === "one") {
  openStore("prova", ID).write("name", "only one");
} else if (step === "values") {
  createKv({ id: "prova", appId: ID }).set("count", 42);
  process.kill(process.pid, "SIGKILL");
} else if (step === "held") {
  try {
    openStore("held", ID);
    console.log("opened");
  } catch (error) {
    console.log(error instanceof Error && error.message.includes("already open") ? "refused" : "?");
  }
} else if (process.argv.slice(2).length === 0) {
  // Only the run with no argument starts others: a child that fell here would start itself without end.
  const folder = dataFolder(ID), file = folder + "/prova.kv", old = folder + "/prova.json";
  const home = process.env.HOME ?? "", chosen = process.env.XDG_DATA_HOME ?? "";
  const above = process.platform === "linux" ? (chosen.startsWith("/") ? chosen : home + "/.local/share") : "/Library/Application Support";
  check(folder.endsWith(above + "/" + ID), folder);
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

  check(child("write").status === 0, "write");
  check(existsSync(file) && !existsSync(old), "the file of the store");
  console.log("written " + read());

  const killed = child("killed");
  check(killed.signal === "SIGKILL", "not killed: " + killed.out);
  console.log("killed " + read());

  check(child("exit").status === 0, "exit");
  console.log("exit " + read());

  check(child("values").signal === "SIGKILL", "values not killed");
  const values = createKv({ id: "prova", appId: ID });
  check(createKv({ id: "prova", appId: ID }) === values && values.id === "prova", "one kv for one id");
  console.log("kv " + String(values.getNumber("count")) + " " + values.getAllKeys().join(" "));

  // Deleting one that is open closes it, and takes what was left beside its file.
  const doomedFile = folder + "/doomed.box";
  check(!existsKv("doomed", ID) && !deleteKv("doomed", ID), "a kv that was never there");
  writeFileSync(doomedFile, "not a kv");
  const doomed = createKv({ id: "doomed", appId: ID });
  check(doomed.lost === 8 && existsSync(doomedFile + ".bad"), "the bad file beside");
  doomed.set("a", 1);
  writeFileSync(doomedFile + ".new", "left by a replacement");
  check(existsKv("doomed", ID) && deleteKv("doomed", ID), "delete an open one");
  check(!existsKv("doomed", ID) && !existsSync(doomedFile) && !existsSync(doomedFile + ".bad") && !existsSync(doomedFile + ".new"), "what stays of it");
  let closed = "";
  try { doomed.getNumber("a"); } catch (error) { closed = error instanceof Error ? error.message : ""; }
  check(closed.includes("closed"), "still open: " + closed);
  const fresh = createKv({ id: "doomed", appId: ID });
  check(fresh !== doomed && fresh.length === 0, "a new one under the same id");
  fresh.close();
  check(deleteKv("doomed", ID) && !existsSync(doomedFile), "delete a closed one");
  // A store: also the file of an older version, and what was removed leaves no byte once it is trimmed.
  const shop = folder + "/shop.kv", before = folder + "/shop.json";
  check(!deleteStore("shop", ID), "a store that was never there");
  writeFileSync(before, "[[\"secret\",\"Dona Maria\"],[\"kept\",\"1\"]]");
  const store = openStore("shop", ID);
  store.remove("secret");
  store.trim();
  check(!existsSync(before) && !readFileSync(shop, "utf8").includes("Dona Maria") && store.read("kept") === "1", "what trim leaves");
  writeFileSync(before, "[]");
  check(deleteStore("shop", ID) && !existsSync(shop) && !existsSync(before), "delete an open store");
  check(openStore("shop", ID) !== store && openStore("shop", ID).keys().length === 0, "a new store under the same name");
  check(deleteStore("shop", ID), "delete it again");
  console.log("deleted");

  openStore("held", ID);
  console.log("second " + child("held").out.trim());

  rmSync(file, { force: true });
  check(child("one").status === 0, "one");
  const whole = readFileSync(file);
  for (const cut of [0, 1, 8, Math.floor(whole.length / 2), whole.length - 1]) {
    writeFileSync(file, whole.slice(0, cut));
    check(read() === "[null,null,[]]", "cut at " + cut);
  }
  check(existsSync(file + ".bad"), "what was cut is not kept");

  rmSync(file, { force: true });
  writeFileSync(old, "[[\"name\",\"from before\"],[\"other\",\"2\"]]");
  console.log("brought " + read());
  check(existsSync(old) && existsSync(file), "the old file does not stay");

  rmSync(file, { force: true });
  writeFileSync(old, "[[\"name\",\"cut in the mid");
  check(read() === "[null,null,[]]", "a cut old file");
  const bad = readdirSync(folder).filter((name) => name.startsWith("prova.json.bad-"));
  check(bad.length > 0 && !existsSync(old), "the bad file is not set aside");
  rmSync(folder, { recursive: true, force: true });
  console.log("NATIVE_APP_STORAGE_DONE");
} else {
  throw new Error("native_app_storage: unknown step " + step);
}
