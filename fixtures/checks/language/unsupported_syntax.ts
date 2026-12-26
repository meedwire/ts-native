// What JavaScript has and ts-native does not: each one is refused where it is written, with what to write in its place.
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import { Date } from "native:date";
function count(first: number): number { return first + arguments.length; }
namespace Values { export const one = 1; }
async function load(): Promise<void> { const lib = await import("./enum_modules/mode.ts"); console.log(lib.five()); }
debugger;
class Table extends Map<string, number> {}
class Names extends Set<string> {}
class Stack extends Array<number> {}
class Day extends Date {}
class Later extends Promise<number> {}
const holes = new Array<number>(3);
const called = Array<number>(3);
const spread = new Array<number>(...[1, 2]);
class Weak extends WeakMap<object, number> {}
