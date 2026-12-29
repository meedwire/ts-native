// structuredClone in a program with threads: both write messages, but the copy refuses a function even when the threads have a copy of its code; and the
// copy made inside a thread, with a cycle and a Map.
import { console } from "native:console";
import { Map } from "native:map";
import { background } from "native:threads";

interface Node { name: string; next?: Node; seen: Map<string, number[]> }
const job = (): number => 7;
const box: { f: unknown; n: number } = { f: job, n: 1 };
try { console.log(structuredClone(box).n); } catch { console.log("refused"); }

function walk(from: number): string {
  const first: Node = { name: "a", seen: new Map<string, number[]>([["x", [from, 2]]]) };
  first.next = { name: "b", next: first, seen: first.seen };
  const copy = structuredClone(first);
  first.seen.get("x")!.push(9); first.name = "z";
  return `${copy.name} ${copy.next?.next === copy} ${copy.next?.seen === copy.seen} ${copy.seen.get("x")?.join()}`;
}
console.log(walk(1));
console.log(await background(job), await background(() => walk(5)));
