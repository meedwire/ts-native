// `await` outside of every function: a module waits for those it imports, and one that does not depend on the wait runs meanwhile.
import { console } from "native:console";
import "native:string";
import { log, lines } from "./log.ts";
import { answer, Box, state, twice } from "./slow.ts";
import quick from "./quick.ts";
import { total } from "./user.ts";
import { late } from "./late.ts";
import { shapes } from "./shapes.ts";

log("index starts");
void Promise.resolve().then(() => log("microtask"));
const first = await Promise.resolve("one");
const [left, { right }] = await Promise.all([Promise.resolve(1), Promise.resolve({ right: 2 })]);
function sum(): number { return left + right + answer; }
let caught = "";
try {
  await Promise.reject(new RangeError("refused"));
} catch (error) {
  caught = error instanceof RangeError ? error.message : "other";
} finally {
  caught += "!";
}
const list: string[] = [];
for (let at = 0; at < 3; at++) {
  const value = await Promise.resolve(at * 2);
  list.push(`${value}`);
}
for (const one of [Promise.resolve("x"), Promise.resolve("y")]) list.push(await one);
if (list.length > 2) { const inner = await Promise.resolve("inner"); list.push(inner); }
const later = async (): Promise<string> => `${await Promise.resolve(first)} ${sum()}`;
let text = "";
for (let at = 0; at < 20000; at++) text = `${first}${at}`.slice(0, 20);
class Local { static readonly name2 = first; value = left; }
console.log(lines.join("\n"));
console.log(first, left, right, sum(), caught, list.join(","), await later(), text);
console.log(answer, state, twice(), Box.made, new Box(3).value, quick, total, late, Local.name2, new Local().value, shapes);
export {};
