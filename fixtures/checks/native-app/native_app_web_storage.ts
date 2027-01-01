// `localStorage` and `sessionStorage` as a page writes them, with no import. The file is of the app, so this puts itself in one (a bundle with an id of its
// own) and opens it again: to read what was left, while the window has the file, and as the system opens it for work in the background. A store with
// `persist` and no `storage` is kept there too; where there is none it warns and goes on in memory.
import { spawnSync } from "native:child_process";
import { console } from "native:console";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "native:fs";
import { JSON } from "native:json";
import { process } from "native:process";
import { createStore } from "@meedwire/native-store";
import { persist } from "@meedwire/native-store/middleware";

const ID = "dev.nativets.prova.webstorage", step = process.argv[process.argv.length - 1] ?? "";

function keysOf(storage: Storage): string {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) keys.push(storage.key(i) ?? "none");
  return keys.join("+");
}
function walk(name: string, storage: Storage): void {
  storage.clear();
  storage.setItem("theme", "dark");
  storage.setItem("a", "1");
  storage.setItem("empty", "");
  storage.setItem("theme", "ligth ç 😀");
  console.log(name, storage.length, keysOf(storage), JSON.stringify([storage.getItem("theme"), storage.getItem("empty"), storage.getItem("none")]));
  storage.removeItem("theme");
  storage.removeItem("none");
  storage.setItem("theme", "last");
  console.log(name, keysOf(storage), storage.key(3) === null, storage.key(-1) === null, storage.key(1.5));
  storage.clear();
  console.log(name, storage.length, storage.key(0) === null, storage.getItem("a") === null);
}
const counter = () => createStore<{ count: number }>()(persist(() => ({ count: 0 }), { name: "counter" }));
function opens(program: string, ...words: string[]): string {
  const done = spawnSync(program, words, { encoding: "utf8" });
  return String(done.stdout).trim();
}

if (step === "walk") {
  walk("session", sessionStorage);
  walk("local", localStorage);
  localStorage.setItem("kept", "yes");
  sessionStorage.setItem("kept", "yes");
  counter().setState({ count: 7 });
  console.log(localStorage.getItem("counter"));
  console.log("another process:", opens(process.execPath, "read"));
  process.kill(process.pid, "SIGKILL");
} else if (step === "read" || step.startsWith("--native-background")) {
  try { console.log(typeof localStorage, localStorage.getItem("kept"), sessionStorage.getItem("kept")); } catch (error) { console.log(error instanceof Error ? error.message.slice(0, 84) : "?"); }
  const store = counter(), before = store.getState().count;
  store.setState({ count: before + 1 });
  console.log("store", before, store.getState().count);
} else if (process.argv.slice(2).length === 0) {
  // Only the run with no argument opens others: a child that fell here would open itself without end. A program that is not an app has no folder.
  try { localStorage.setItem("a", "b"); } catch (error) { console.log(error instanceof Error && error.message.includes("this program has no app id") ? "no app" : "?"); }
  const folder = mkdtempSync("/tmp/native-app-web-"), inside = folder + "/Prova.app/Contents", program = inside + "/MacOS/prova";
  mkdirSync(inside + "/MacOS", { recursive: true });
  copyFileSync(process.execPath, program);
  writeFileSync(inside + "/Info.plist", `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${ID}</string><key>CFBundleExecutable</key><string>prova</string></dict></plist>`);
  spawnSync("/bin/chmod", ["755", program]);
  const data = (process.env.HOME ?? "") + "/Library/Application Support/" + ID;
  rmSync(data, { recursive: true, force: true });
  console.log(opens(program, "walk"));
  console.log("again:", opens(program, "read"));
  console.log("queue:", opens(program, "--native-background"));
  console.log("service:", opens(program, "--native-background=printer"));
  console.log(existsSync(data + "/local.storage"));
  rmSync(data, { recursive: true, force: true });
  rmSync(folder, { recursive: true, force: true });
  console.log("NATIVE_APP_WEB_STORAGE_DONE");
}
