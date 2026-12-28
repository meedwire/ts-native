// What Node writes to the errors goes there, and the text has no mark and no color.
import { console } from "native:console";
import "native:string";

function late(name: string): string {
  console.warn("evaluated " + name);
  return name;
}
const text = "café", list = ["a", "b"], yes = list.length === 2;
console.log("log", text, 1, 2.5, true, null, undefined);
console.info("info", text);
console.debug("debug", -3);
console.warn("warn", text, 1, 2.5, true, null, undefined);
console.error("error", late("first"), late("second"));
console.error("%s has %d", text, 7);
console.error(`${text}: ${1 / 3}`);
console.error();
console.warn("");
console.error(...list);
console.error(123456789012, NaN, -Infinity, 0.1 + 0.2);
console.assert(yes, "not written");
console.assert(!yes, "written");
console.assert(!yes);
console.log("CONSOLE_STREAMS_DONE");
