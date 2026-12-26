// `{ ...x, k: v }`: the properties after a spread add only their own keys; the
// spread values stay. (They used to be overwritten with undefined: the run after
// the spread was given the whole literal's type.) Compared with Node. Key lists
// are printed sorted: a typed layout keeps its type's key order (KNOWN_ISSUES §89).
import { console } from "native:console";

const base = {
  'connection': 'keep-alive',
  'transfer-encoding': 'chunked',
};
const merged = { ...base, 'keep-alive': 'timeout=1' };
console.log(merged.connection + " " + merged["transfer-encoding"] + " " + merged["keep-alive"] + " " + Object.keys(merged).sort().join(","));

const plain = { a: "1", b: "2" };
const tail = { ...plain, c: "3" };
console.log(tail.a + tail.b + tail.c);

const around = { z: 0, ...plain, b: "B", d: 4 };
console.log(String(around.z) + " " + around.a + " " + around.b + " " + String(around.d) + " " + Object.keys(around).sort().join(","));

interface Point { x: number; y: number; label?: string }
const origin: Point = { x: 1, y: 2 };
const moved: Point = { ...origin, y: 5 };
const named: Point = { ...moved, label: "p" };
console.log(String(moved.x) + "," + String(moved.y) + " " + String(moved.label) + " " + String(named.x) + "," + String(named.y) + " " + String(named.label));

const twice = { ...plain, ...base, a: "A" };
console.log(twice.a + " " + twice.b + " " + twice.connection + " " + Object.keys(twice).sort().join(","));
