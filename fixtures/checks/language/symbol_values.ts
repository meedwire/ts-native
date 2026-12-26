// Symbol values against Node: typeof "symbol", identity (each Symbol() is new),
// description, String()/toString(), Symbol.for/keyFor (one registry), a symbol
// in a list of invalid values, and Node's "Received type symbol (...)" in
// ERR_INVALID_ARG_TYPE.
import { console } from "native:console";
import net from "native:net";
import "native:string";

const a: symbol = Symbol("test");
const b: symbol = Symbol("test");
const empty: symbol = Symbol();
console.log(typeof a, a === b, a === a, a.description, empty.description === undefined);
console.log(String(a), a.toString(), String(empty));
console.log(Symbol.for("k") === Symbol.for("k"), Symbol.keyFor(Symbol.for("k")), Symbol.keyFor(a) === undefined);

const values: unknown[] = [-1, "x", {}, true, [], Symbol("v")];
console.log(values.map((value: unknown): string => typeof value).join(","));

try {
  // @ts-expect-error: an invalid port on purpose (ERR_INVALID_ARG_TYPE).
  net.connect({ port: Symbol("test") });
} catch (error) {
  if (error instanceof Error) console.log((error as Error & { code?: string }).code, error.message);
}
