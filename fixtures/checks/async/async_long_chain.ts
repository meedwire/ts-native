// A loop of awaits that waits for nothing from outside never empties the queue: what already ran has to leave it, in order and with its memory.
import { console } from "native:console";
import process from "native:process";

const megabytes = (): number => process.memoryUsage().rss / 1024 / 1024;
async function fails(at: number): Promise<number> { throw new Error(`erro ${at}`); }

async function walk(turns: number): Promise<number> {
  let total = 0;
  for (let at = 0; at < turns; at++) total += await (at % 2 === 0 ? at : Promise.resolve(1));
  return total;
}
await walk(20_000);
const before = megabytes();
console.log(await walk(1_000_000), megabytes() - before < 48);

// Many at once: the queue is never empty, and each one goes on in its turn.
const order: number[] = [];
async function turnOf(name: number, turns: number): Promise<number> {
  for (let at = 0; at < turns; at++) {
    await null;
    if (at % 97 === 0) order.push(name * 1000 + at);
  }
  return name;
}
const names = await Promise.all(Array.from({ length: 700 }, (_, name) => turnOf(name, 200)));
console.log(names.length, order.length, order.slice(698, 703).join(" "), order.at(-1));

let caught = 0;
for (let at = 0; at < 5000; at++) {
  try { await fails(at); } catch (error) { if (error instanceof Error && error.message === `erro ${at}`) caught++; }
}
console.log(caught);
