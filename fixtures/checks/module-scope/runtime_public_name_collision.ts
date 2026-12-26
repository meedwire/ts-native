// A program's top-level names that a woven runtime makes public (`parse` of
// native:time behind Date.parse, `once` and `getEventListeners` of
// native:events): the program's own keep working and the runtime's too. They
// were one binding: `function parse` was a duplicate symbol at link, a `const`
// read the other module's value. Checked against Node.
import { console } from "native:console";
import { Date } from "native:date";
import { EventEmitter, once as onceEvent } from "native:events";
import "native:string";

function parse(text: string): string {
  return "user parse " + text;
}
const getEventListeners = "user getEventListeners";
function once(value: number): number {
  return value * 2;
}

const emitter = new EventEmitter();
onceEvent(emitter, "ready").then((args: unknown[]): void => {
  console.log("native once resolved with " + args.length + " argument(s)");
});
const later = (): string => parse("from a closure");
console.log(parse("direct"), later(), getEventListeners, once(21));
console.log(Date.parse("2026-10-04T00:00:00Z"));
emitter.emit("ready", 1);
