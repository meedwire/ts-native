// A list that the types say is there and is not: a TypeError where it is read, as in JavaScript, and not the end of the program (KNOWN_ISSUES §623).
import { console } from "native:console";
import "native:array";
import { Map } from "native:map";

function sum(list: number[]): number { let total = 0; for (let k = 0; k < list.length; k += 1) total += list[k]!; return total; }
function size(list: readonly number[]): number { return list.length; }
function each(list: readonly string[]): string { let all = ""; for (const one of list) all += one; return all; }
function last(list: number[]): number { return list.pop() ?? 0; }
function cut(list: number[]): void { list.length = 0; }

const table: number[][] = [[1, 2], [3]], words: string[][] = [["a", "b"]], byName = new Map<string, number[]>([["a", [1]]]);
const deep: { list?: number[] }[] = [{ list: [4] }, {}];
const at = table.length + 3;
const tell = (name: string, run: () => string | number): void => {
  try { console.log(name, run()); } catch (error) { console.log(name, error instanceof TypeError ? "TypeError" : "another error"); }
};

tell("length", () => table[at]!.length);
tell("length of a field", () => deep[1]!.list!.length);
tell("length from a map", () => byName.get("b")!.length);
tell("argument", () => sum(table[at]!));
tell("readonly argument", () => size(table[at]!));
tell("for of", () => each(words[at]!));
tell("map", () => table[at]!.map((one) => one + 1).join());
tell("push", () => table[at]!.push(1));
tell("pop", () => last(table[at]!));
tell("splice", () => table[at]!.splice(0, 1).length);
tell("cut", () => { cut(table[at]!); return "cut"; });
tell("optional", () => table[at]?.length ?? -1);
tell("the ones that are there", () => [sum(table[0]!), size(table[1]!), each(words[0]!), deep[0]!.list!.length, byName.get("a")!.length].join());
let count = 0;
for (let i = 0; i < 3; i += 1) {
  try { count += table[i]!.length; } catch { count += 100; }
}
console.log(count, table.length, last(table[0]!));
