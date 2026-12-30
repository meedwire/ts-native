// The whole API of a `Kv`: each kind of value, the getter of the wrong kind, the object that is not what is asked, `trim`, `importAllFrom`, and
// what stays after closing.
import "native:string";
import { console } from "native:console";
import { mkdirSync, readFileSync, rmSync } from "native:fs";
import { JSON } from "native:json";
import { tmpdir } from "native:os";
import { process } from "native:process";
import { openKvAt } from "@meedwire/native-kv";

interface Order {
  id: number;
  items: string[];
}
interface Paid {
  id: number;
  items: string[];
  paid: boolean;
}

function check(holds: boolean, what: string): void {
  if (!holds) throw new Error("kv_types: " + what);
}
function refused(run: () => void): string {
  try { run(); } catch (error) { return error instanceof Error ? error.name + ": " + error.message : "?"; }
  return "";
}

const folder = tmpdir() + "/native-kv-types-" + String(process.pid), path = folder + "/a.kv";
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });

// The bytes of the format, with the CRC-32 that zlib gives: each system computes it its own way.
const format = openKvAt(folder + "/format.kv");
format.set("a", "b");
format.close();
console.log("format " + readFileSync(folder + "/format.kv").join(","));

const box = openKvAt(path);
check(box.lost === 0 && box.getAllKeys().length === 0, "a new store");
check(box.id === path && box.length === 0 && box.byteSize === 0, "a new store: id and sizes");
const heard: string[] = [];
const listener = box.addOnValueChangedListener((key: string): void => { heard.push(key); });
box.set("theme", "escuro 😀");
box.set("volume", 0.5);
box.set("sound", false);
box.set("logo", new Uint8Array([1, 0, 255]));
box.set("theme", "escuro 😀");
box.setObject("order/42", { id: 42, items: ["pão"] });

console.log("text " + String(box.getString("theme")));
console.log("number " + String(box.getNumber("volume")));
console.log("flag " + String(box.getBoolean("sound")));
const logo = box.getBuffer("logo");
console.log("bytes " + (logo === undefined ? "none" : new Uint8Array(logo).join(",")));
console.log("object " + JSON.stringify(box.getObject<Order>("order/42")));
check(box.getString("none") === undefined && box.getNumber("none") === undefined && box.getBoolean("none") === undefined, "a key that is not there");
check(box.getBuffer("none") === undefined && box.getObject<Order>("none") === undefined, "buffer and object that are not there");

for (const wrong of [
  refused((): void => { box.getNumber("theme"); }),
  refused((): void => { box.getString("volume"); }),
  refused((): void => { box.getBoolean("logo"); }),
  refused((): void => { box.getBuffer("sound"); }),
  refused((): void => { box.getString("order/42"); }),
]) check(wrong.startsWith("TypeError: "), "the wrong kind: " + wrong);
check(refused((): void => { box.getNumber("theme"); }).includes("theme"), "the error does not name the key");
check(refused((): void => { box.getObject<Paid>("order/42"); }) !== "", "an object with a field missing was taken");
console.log("refused");

check(box.contains("volume") && !box.contains("none"), "contains");
console.log("keys " + box.getAllKeys().sort().join(" ") + " | " + box.getAllKeys("order/").join(" "));
check(box.remove("volume") && !box.remove("none"), "what remove says");
check(!box.contains("volume") && box.getNumber("volume") === undefined, "remove");
console.log("heard " + heard.join(" "));
listener.remove();
box.set("after", 1);
check(!heard.includes("after"), "a listener that left");
// The storage that `persist` takes, over the same values.
const state = box.state();
state.setItem("draft", "{\"n\":1}");
check(state.getItem("draft") === "{\"n\":1}" && box.getString("draft") === "{\"n\":1}", "state");
state.removeItem("draft");
check(state.getItem("draft") === null && !box.contains("draft"), "state after removing");
console.log("state");

// An `ArrayBuffer` goes in and a copy comes out.
const raw = new ArrayBuffer(2);
new Uint8Array(raw).set(new Uint8Array([7, 9]));
box.set("raw", raw);
new Uint8Array(raw)[0] = 0;
const back = box.getBuffer("raw");
console.log("buffer " + (back === undefined ? "none" : new Uint8Array(back).join(",")));
box.remove("raw");
const before = box.byteSize;
check(before === readFileSync(path).length, "byteSize");
box.trim();
check(box.byteSize < before && box.byteSize === readFileSync(path).length, "trim");
console.log("trimmed " + String(box.length));
const copy = openKvAt(folder + "/copy.kv");
copy.set("theme", "claro");
copy.set("own", 1);
console.log("imported " + String(copy.importAllFrom(box)) + " has " + String(copy.length) + " " + String(copy.getString("theme")) + " " + JSON.stringify(copy.getObject<Order>("order/42")));
copy.close();
box.flush();
box.close();
check(refused((): void => { box.set("late", 1); }).includes("closed"), "a closed store took a value");

const again = openKvAt(path);
console.log("reopened " + again.getAllKeys().sort().join(" ") + " lost " + String(again.lost));
console.log("kept " + String(again.getString("theme")) + " " + String(again.getBoolean("sound")) + " " + JSON.stringify(again.getObject<Order>("order/42")));
again.clearAll();
check(again.length === 0 && again.getAllKeys().length === 0, "clearAll");
again.close();
const empty = openKvAt(path);
check(empty.length === 0 && empty.lost === 0, "clearAll does not stay");
empty.close();
rmSync(folder, { recursive: true, force: true });
console.log("NATIVE_KV_TYPES_DONE");
