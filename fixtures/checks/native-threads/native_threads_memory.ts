// Tasks that make and drop many objects: each thread has its own collector (threads.test.ts forces it to run all the time).
import { JSON } from "native:json";
import "native:string";
import { console } from "native:console";
import { background, parallel, worker } from "native:threads";

interface Node { name: string; value: number; children: Node[] }

function tree(depth: number, name: string): Node {
  const children: Node[] = [];
  if (depth > 0) for (let at = 0; at < 4; at += 1) children.push(tree(depth - 1, name + "/" + at));
  return { name, value: depth * 1.5, children };
}
function weigh(node: Node): number {
  let sum = node.value + node.name.length;
  for (const child of node.children) sum += weigh(child);
  return sum;
}
function work(seed: number): string {
  let total = 0;
  const kept: Node[] = [];
  for (let round = 0; round < 4; round += 1) {
    const made = tree(5, "n" + seed);
    if (round % 2 === 0) kept.push(made);
    total += weigh(made);
  }
  for (const node of kept) total += weigh(node);
  return seed + ":" + total + ":" + kept.length;
}

async function main(): Promise<void> {
  const seeds: number[] = [];
  for (let at = 0; at < 12; at += 1) seeds.push(at);
  const alone = seeds.map(work).join(" ");
  for (let round = 0; round < 3; round += 1) {
    const together = (await parallel(seeds, work)).join(" ");
    console.log("round", round, together === alone);
  }
  const big = await background(() => tree(6, "root"));
  console.log("tree", weigh(big) === weigh(tree(6, "root")));
  const back = await background(() => weigh(big));
  console.log("sent", back === weigh(big));
  const keeper = worker(() => {
    const kept: Node[] = [];
    return (depth: number) => { kept.push(tree(depth, "k")); let sum = 0; for (const node of kept) sum += weigh(node); return sum; };
  });
  let last = 0;
  for (let at = 0; at < 20; at += 1) last = await keeper.send(5);
  console.log("kept", last === weigh(tree(5, "k")) * 20);
  const many: Promise<string>[] = [];
  for (let at = 0; at < 500; at += 1) many.push(background(() => JSON.stringify({ at, text: "t" + at })));
  const texts = await Promise.all(many);
  console.log("many", texts.length, texts[499]);
}
main().then(() => { console.log("NATIVE_THREADS_MEMORY_DONE"); }, (error: unknown) => { console.log("failed", error instanceof Error ? error.message : "?"); });
