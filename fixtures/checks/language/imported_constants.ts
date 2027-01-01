import { console } from "native:console";
import { EIGHT, LOW, made, NAME, SIDES, turn, turns } from "./imported_constants_modules/values.ts";
import { OFF, SIZE } from "./imported_constants_modules/index.ts";
import * as all from "./imported_constants_modules/values.ts";

// An imported constant is worth the number written in its place; what the other module changes is still read (KNOWN_ISSUES §672).
function after(at: number): number { return at + EIGHT * 2 + LOW; }
console.log("conta", after(1), SIZE - SIDES, EIGHT > 7 ? NAME : "x", made + EIGHT);

if (OFF) console.log("nunca");
console.log("fora", OFF, all.EIGHT, all.LOW);

// A local name hides the imported one.
function hidden(EIGHT: number): number { return EIGHT + 1; }
console.log("local", hidden(40), [1, 2].map((SIDES) => SIDES * 10).join(","));

const before = turns;
turn();
turn();
console.log("muda", before, turns);
