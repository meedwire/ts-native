// C may answer a `utf8` with no text (NULL). A call that looks for `null` gets it; one that does not throws there, with what to do. Before, the
// `null` went on as a `string` and the program fell at the first use.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { ptr, utf8 } from "native:ffi";
import "native:string";

const c = foreign.lib("c");
const find = c.fn<(text: utf8, part: utf8) => utf8>("strstr");
const maybe = c.fn<(text: utf8, part: utf8) => utf8 | null>("strstr");
const copy = c.fn<(text: utf8) => ptr>("strdup");
const inside = c.fn<(text: ptr, part: utf8) => utf8>("strstr");
const at = copy("a b c");

function attempt(run: () => string): string {
  try { return run(); } catch (error) { return error instanceof TypeError ? "TypeError " + error.message : "other"; }
}

console.log(find("one two", "two").length, find("one two", "two") + "!", find("one two", "two") === "two", `${inside(at, "b")}`);
console.log(attempt(() => find("one two", "six")));
console.log(attempt(() => { const text: string = inside(at, "z"); return text + text.length; }));
console.log(attempt(() => find("one", "six").toUpperCase()));
console.log(maybe("one two", "six") === null, maybe("one two", "two"));

// Who looks for `null`, even with the type that has none, keeps it.
const none = find("one", "six") as string | null, late = find("one", "six"), wide: string | null = find("one", "six");
console.log(none === null, late === null ? "no text" : late.length, wide ?? "nothing", find("one", "six") ?? "default", find("one", "six")?.length ?? -1);
if (!find("one", "six")) console.log("not there");
