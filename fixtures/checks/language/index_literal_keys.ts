// Between the brackets: only a whole number from 0 is a place in a list. `-1`, `1.5` and `"2fa"` read place 0, 1 and 2 (KNOWN_ISSUES §442).
import { console } from "native:console";
const list = [10, 20, 30], words = ["a", "b"];
const NEG = -1;
console.log(list[-1] === undefined);
console.log(list[NEG] === undefined);
const x = list[NEG]; console.log(x === undefined, x);
console.log(words[NEG] === undefined, words[NEG]);
console.log(list[7] === undefined, list[7]);
function read(of: number[], at: number): boolean { return of[at] === undefined; }
console.log(read(list, -1), read(list, 5), read(list, 0));
const odd = { "2fa": "a", "2": "b", "-1": "c", "1.5": "d" };
console.log(odd["2fa"], odd["2"], odd["-1"], odd["1.5"], odd[2]);
const HALF = 1.5; console.log(list[HALF] === undefined, list[1.5] === undefined, list[1], list[-0]);
function pick(of: { "2fa"?: string; "2"?: string }): string | undefined { return of["2fa"]; }
console.log(pick({ "2": "x" }), pick({ "2fa": "y" }));
const ONE = 1;
const messages = { 1: true, 2: "b" };
console.log(messages[ONE], messages[1], messages[2]);
interface Codes { 200: string; 404: string }
const codes: Codes = { 200: "ok", 404: "não" };
function said(of: Codes): string { return of[200] + of[404]; }
console.log(said(codes));
const TABLE = { low: 1, high: 2 } as const;
console.log(messages[TABLE.low], messages[TABLE.high], list[TABLE.high], codes[404]);
let at: 1 | 2 = 1; function bump(): void { at = 2; } bump(); console.log(messages[at], list[at]);
console.log(list[NEG] === undefined, list.at(NEG));
messages[ONE] = false; console.log(messages[1], messages[ONE]);
