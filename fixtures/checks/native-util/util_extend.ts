// util._extend (DEP0060): the source's own keys copied onto the target, last
// key first; a non-object source leaves the target; the deprecation warning
// comes once, on the first call. Checked against Node.
import { console } from "native:console";
import process from "native:process";
import util from "native:util";
import "native:string";

process.on("warning", (warning: Error): void => {
  console.log("warning " + warning.name + " " + (warning as Error & { code?: string }).code + ": " + warning.message);
});

const target: Record<string, number> = { a: 1 };
const merged = util._extend(target, { b: 2, c: 3 });
console.log(merged === target, Object.keys(merged).join(","), merged.b, merged.c);
const same = util._extend({ x: 1 }, 5);
console.log(Object.keys(same).join(","));
const again = util._extend({}, { y: "z" });
console.log(again.y);
