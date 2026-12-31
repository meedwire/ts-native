// `new Error(message, { cause })` (KNOWN_ISSUES §679): it was accepted and lost.
import { console } from "native:console";
import "native:string";
import { JSON } from "native:json";

function read(path: string): never {
  throw new RangeError(`no ${path}`);
}
function load(path: string): void {
  try {
    read(path);
  } catch (error) {
    throw new Error("could not load", { cause: error });
  }
}
try {
  load("a.txt");
} catch (error) {
  if (error instanceof Error) console.log(error.message, error.cause instanceof RangeError, error.cause instanceof Error ? error.cause.message : "?");
}

const cause = { code: 7 };
const all = [new Error("e", { cause }), new TypeError("t", { cause: "text" }), new RangeError("r", { cause: undefined }), new AggregateError([1, 2], "a", { cause: 3 }), Error("called", { cause: 4 }), new Error("none")];
console.log(all.map((one) => `${one.name}:${one.message}:${typeof one.cause}:${"cause" in one}`).join(" "));
console.log(all[0]?.cause === cause, all[3] instanceof AggregateError ? all[3].errors.length : 0, all[4]?.cause);

console.log(JSON.stringify(all[0]), Object.hasOwn(all[0] ?? {}, "cause"), Object.hasOwn(all[5] ?? {}, "cause"));
let chain: Error = new Error("0");
for (let i = 1; i < 2000; i++) chain = new Error(`${i}`, { cause: chain });
let deep = 0;
for (let at: unknown = chain; at instanceof Error; at = at.cause) deep++;
console.log(deep);
let calls = 0;
const next = (): number => ++calls;
const made = new Error(`${next()}`, { cause: next() });
console.log(made.message, made.cause, calls);
console.log("ERROR_CAUSE_DONE");
