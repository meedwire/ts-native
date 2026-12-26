// Programa medido por scripts/dev/map-cost-check.ts (custo por operacao de Map/Set contra o tamanho).
import { console } from "native:console";
import { Map } from "native:map";
import { Set } from "native:set";
import process from "native:process";

// argv: kind(int|frac|str|obj|set) size mode(0 keys,1 +fill,2 +reps) reps
const kind = process.argv[2] ?? "int";
const size = Number(process.argv[3] ?? "250");
const mode = Number(process.argv[4] ?? "0");
const reps = Number(process.argv[5] ?? "0");

type Obj = { id: number };
const ints: number[] = [];
const fracs: number[] = [];
const strs: string[] = [];
const objs: Obj[] = [];
const none: Obj = { id: -1 };
for (let i = 0; i < size; i += 1) {
  if (kind === "int") ints.push(i * 7 + 1);
  else if (kind === "frac") fracs.push(i + 0.5);
  else if (kind === "str") strs.push("key-" + i);
  else objs.push({ id: i });
}
let sink = 0;
if (mode >= 1) {
  if (kind === "int") {
    const m = new Map<number, number>();
    for (let i = 0; i < size; i += 1) m.set((ints[i] ?? 0), i);
    if (mode >= 2) for (let r = 0; r < reps; r += 1) sink += m.get((ints[(r * 7919) % size] ?? 0)) ?? 0;
    const s = new Set<number>();
    if (mode >= 1) for (let i = 0; i < size; i += 1) s.add((ints[i] ?? 0));
    if (mode >= 2) for (let r = 0; r < reps; r += 1) sink += s.has((ints[(r * 7919) % size] ?? 0)) ? 1 : 0;
  } else if (kind === "frac") {
    const m = new Map<number, number>();
    for (let i = 0; i < size; i += 1) m.set((fracs[i] ?? 0), i);
    if (mode >= 2) for (let r = 0; r < reps; r += 1) sink += m.get((fracs[(r * 7919) % size] ?? 0)) ?? 0;
  } else if (kind === "str") {
    const m = new Map<string, number>();
    for (let i = 0; i < size; i += 1) m.set((strs[i] ?? ""), i);
    if (mode >= 2) for (let r = 0; r < reps; r += 1) sink += m.get((strs[(r * 7919) % size] ?? "")) ?? 0;
  } else {
    const m = new Map<Obj, number>();
    for (let i = 0; i < size; i += 1) m.set((objs[i] ?? none), i);
    if (mode >= 2) for (let r = 0; r < reps; r += 1) sink += m.get((objs[(r * 7919) % size] ?? none)) ?? 0;
  }
}
console.log("sink " + sink);
