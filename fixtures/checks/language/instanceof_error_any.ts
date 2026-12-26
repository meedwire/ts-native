import { console } from "native:console";

// `x instanceof Error` is a heap-kind test valid for any value, not only for a
// catch variable.
function describe(value: unknown): string {
  return value instanceof Error ? "error:" + value.message : "other";
}

const made = new Error("made");
const values: unknown[] = [made, "text", 5, null, undefined];
let out = "";
for (let index = 0; index < values.length; index++) out += describe(values[index]) + " ";
console.log(out);
let caught: unknown = null;
try {
  throw new Error("thrown");
} catch (error) {
  caught = error;
}
console.log("caught " + describe(caught) + " " + (made instanceof Error));
console.log("INSTANCEOF_ERROR_ANY_DONE");
