import { JSON } from "native:json";
import "native:string";
import { run, type Case } from "./measure.ts";

const words = (n: number): string[] => {
  const list: string[] = [];
  for (let i = 0; i < n; i++) list.push("item-" + i);
  return list;
};

const cases: Case[] = [
  { name: "loop.text-plus-part", start: 250, most: 256000, make: (n) => { const list = words(n); return () => { let text = ""; for (const part of list) text += part; return text.length; }; } },
  { name: "array.join", start: 1000, most: 512000, make: (n) => { const list = words(n); return () => list.join(",").length; } },
  { name: "json.stringify-wide-list", start: 500, most: 128000, make: (n) => { const list = words(n); return () => JSON.stringify(list).length; } },
];
run(cases);
