// Several threads, each with objects that gain keys and die at the same time: the memory one gives back is never another's, and what stays is right.
import { console } from "native:console";
import { background } from "native:threads";
import "native:string";
type Names = "a" | "b" | "c" | "d" | "e" | "f";
interface Bag { a?: string; b?: string; c?: string; d?: string; e?: string; f?: string }
const names: readonly Names[] = ["a", "b", "c", "d", "e", "f"];
function churn(seed: number): number {
  const kept: Bag[] = [];
  let wrong = 0;
  for (let i = 0; i < 12_000; i++) {
    const one: Bag = {};
    for (let k = 0; k < names.length; k++) { const name = names[(k + i + seed) % names.length]!; one[name] = name + (i + seed); }
    if (i % 120 === 0) kept.push(one);
    if (one.a !== "a" + (i + seed) || one.f !== "f" + (i + seed)) wrong += 1;
  }
  for (let j = 0; j < kept.length; j++) for (const name of names) if (kept[j]![name] !== name + (j * 120 + seed)) wrong += 1;
  return wrong;
}
// A function that gained keys does not go: its copy would be without them.
function labeled(): number { return 1; }
labeled.label = "one";
async function main(): Promise<void> {
  let wrong = 0;
  for (let round = 0; round < 2; round++) {
    const tasks: Promise<number>[] = [];
    for (let t = 0; t < 4; t++) { const seed = round * 100 + t; tasks.push(background(() => churn(seed))); }
    wrong += churn(round);
    for (const one of await Promise.all(tasks)) wrong += one;
  }
  console.log("wrong", wrong);
  try {
    console.log(labeled.label, await background(labeled));
  } catch (error) {
    console.log(labeled.label, error instanceof Error ? error.message : "");
  }
}
await main();
