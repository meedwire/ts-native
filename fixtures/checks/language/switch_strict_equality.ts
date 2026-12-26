import { console } from "native:console";

// A switch case matches by ===: runtime-built strings and fractional numbers
// match equal literals, -0 matches case 0, NaN matches nothing and objects
// match by identity only.
function negate(value: number): number { return -value; }
function method(name: string): number {
  switch (name) {
    case "GET": return 1;
    case "POST": return 2;
    default: return 0;
  }
}
function classify(value: number): string {
  switch (value) {
    case 0: return 1 / value === -Infinity ? "negative-zero" : "zero";
    case 1.5: return "one-and-half";
    default: return value !== value ? "nan" : "other";
  }
}
type Box = { id: number };
function same(box: Box, first: Box): string {
  switch (box) {
    case first: return "first";
    default: return "other";
  }
}
let half = 3;
half = half / 2;
const built = "G" + "E" + "T";
let posted = "";
const parts = ["PO", "ST"];
for (let i = 0; i < parts.length; i++) posted += parts[i];
if (method(built) !== 1 || method(posted) !== 2 || method("PUT") !== 0) throw new Error("SWITCH_RUNTIME_STRING");
if (classify(negate(0)) !== "negative-zero" || classify(0) !== "zero") throw new Error("SWITCH_SIGNED_ZERO");
if (classify(half) !== "one-and-half" || classify(0 / 0) !== "nan" || classify(2) !== "other") throw new Error("SWITCH_NUMBER");
const first: Box = { id: 1 };
if (same(first, first) !== "first" || same({ id: 1 }, first) !== "other") throw new Error("SWITCH_OBJECT_IDENTITY");
console.log("SWITCH_STRICT_EQUALITY_PASS");
