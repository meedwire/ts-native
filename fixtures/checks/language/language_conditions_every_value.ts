// Every way to ask a question about a value (truth, `===`, `<`, `typeof`, `!`, `&&`, `||`) gives the same answer as a
// boolean, in an `if`, in a loop and in `?:`, for every kind of value, with each side evaluated once and in order.
import { console } from "native:console";
import "native:string";

class Box { constructor(readonly n: number) {} }
const zero = Math.min(0, -0), infinity = 1 / Math.abs(zero), nan = infinity - infinity;
const values: unknown[] = [
  0, zero, 1, -1, 0.5, Math.pow(2, 70), infinity, -infinity, nan, true, false, null, undefined, "", "0", "a", "object",
  { x: 1 }, {}, [], [1], (): number => 1, Box, new Box(1), new Error("a"), Symbol("s"),
];
const kinds = ["number", "string", "boolean", "undefined", "function", "object", "symbol", "other"];

function truth(v: unknown): string {
  let out = "";
  if (v) out += "1"; else out += "0";
  out += v ? "1" : "0";
  out += !v ? "0" : "1";
  if (!v) out += "0"; else out += "1";
  let turns = 0;
  while (v && turns < 2) turns++;
  for (; !v && turns < 5; turns++);
  do turns++; while (v && turns < 7);
  return `${out}${turns}`;
}
function constants(v: unknown): string {
  let out = "";
  if (v === null) out += "n";
  if (v === undefined) out += "u";
  if (v == null) out += "l";
  if (v != null) out += "L";
  if (v === true) out += "t";
  if (v !== false) out += "F";
  if (v === 0) out += "0";
  if (1 === v) out += "1";
  if (v !== -1) out += "-";
  if (v === "a") out += "a";
  if ("" !== v) out += "e";
  switch (v) { case 1: out += "x"; break; case "a": out += "y"; break; case undefined: out += "z"; break; case null: out += "w"; break; case true: out += "v"; break; case 0: out += "o"; }
  return out;
}
function typed(v: unknown): string {
  let out = "";
  if (typeof v === "number") out += "n";
  if (typeof v === "string") out += "s";
  if (typeof v === "boolean") out += "b";
  if (typeof v === "undefined") out += "u";
  if (typeof v === "function") out += "f";
  if (typeof v === "object") out += "o";
  if (typeof v === "symbol") out += "y";
  if ("object" !== typeof v) out += "O";
  const object = typeof v === "object", callable = typeof v !== "function", plain = typeof v !== "object" || v === null || Array.isArray(v);
  return `${out} ${object} ${callable} ${plain} ${Array.isArray(v) ? "list" : "-"} ${kinds.filter((kind) => typeof v === kind).join()}`;
}
for (const v of values) console.log(`${truth(v)} ${constants(v)} ${typed(v)}`);

const numbers = [0, zero, 1, 2, -3, 0.5, 1.5, 1e300, Math.pow(2, 53), infinity, -infinity, nan];
let log = "";
function said(name: string, answer: boolean): boolean { log += name; return answer; }
for (const a of numbers) {
  let row = "";
  for (const b of numbers) {
    if (a < b) row += "<"; if (a <= b) row += "l"; if (a > b) row += ">"; if (a >= b) row += "g"; if (a === b) row += "="; if (a !== b) row += "!";
    if (!(a < b)) row += "n"; if (!(a <= b)) row += "m"; if (!(a >= b)) row += "k";
    row += a < b === !(a >= b) ? "." : "?";
    row += a < b && b < 2 || a === b && !(a > 1) ? "Y " : "N ";
  }
  console.log(row);
}
for (const a of ["", "a", "b", "aa"]) { let row = ""; for (const b of ["", "a", "b", "aa"]) { if (a < b) row += "<"; if (a >= b) row += "g"; if (a === b) row += "="; row += " "; } console.log(row); }
for (let bits = 0; bits < 8; bits++) {
  const a = (bits & 1) !== 0, b = (bits & 2) !== 0, c = (bits & 4) !== 0;
  log = "";
  const one = said("a", a) && said("b", b) || said("c", c), two = (said("a", a) || said("b", b)) && !said("c", c), three = !(said("a", a) && !(said("b", b) || said("c", c)));
  log += " ";
  if (said("a", a) && said("b", b) || said("c", c)) log += "1";
  if ((said("a", a) || said("b", b)) && !said("c", c)) log += "2";
  if (!(said("a", a) && !(said("b", b) || said("c", c)))) log += "3";
  console.log(`${one} ${two} ${three} ${log} ${said("a", a) || said("b", b) ? said("c", c) ? "x" : "y" : "z"}`);
}
