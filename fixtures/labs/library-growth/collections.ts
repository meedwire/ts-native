import { JSON } from "native:json";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";
import { run, type Case } from "./measure.ts";
import { accented, commas, lines, numbers, words } from "./inputs.ts";

type Item = { id: string; name: string; price: number; tags: string[] };

function items(n: number): Item[] {
  const list: Item[] = [];
  for (let i = 0; i < n; i++) list.push({ id: "p" + i, name: "Produto \"especial\" nº " + i + "\n", price: i * 1.5, tags: ["a", "b"] });
  return list;
}

function pairs(n: number): [string, number][] {
  const out: [string, number][] = [];
  for (let i = 0; i < n; i++) out.push(["k" + i, i]);
  return out;
}

/** A wide object: the keys are only known at run time. */
function record(n: number): Record<string, number> {
  return Object.fromEntries(pairs(n));
}

function table(n: number): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < n; i++) out.set("k" + i, i);
  return out;
}

const cases: Case[] = [
  { name: "array.push", start: 2000, most: 512000, make: (n) => () => { const list: number[] = []; for (let i = 0; i < n; i++) list.push(i); return list.length; } },
  { name: "array.join", start: 1000, most: 256000, make: (n) => { const list = words(n); return () => list.join(",").length; } },
  { name: "array.toString-template", start: 1000, most: 256000, make: (n) => { const list = numbers(n); return () => `${list}`.length; } },
  { name: "array.concat", start: 4000, most: 1024000, make: (n) => { const list = numbers(n); return () => list.concat(list).length; } },
  { name: "array.slice", start: 4000, most: 1024000, make: (n) => { const list = numbers(n); return () => list.slice(1).length; } },
  { name: "array.flat", start: 1000, most: 256000, make: (n) => { const list: number[][] = []; for (let i = 0; i < n; i++) list.push([i, i + 1]); return () => list.flat().length; } },
  { name: "array.flatMap", start: 1000, most: 256000, make: (n) => { const list = numbers(n); return () => list.flatMap((value) => [value, value]).length; } },
  { name: "array.spread", start: 2000, most: 512000, make: (n) => { const list = numbers(n); return () => [...list, ...list].length; } },
  { name: "array.map-filter-reduce", start: 1000, most: 256000, make: (n) => { const list = numbers(n); return () => list.map((value) => value + 1).filter((value) => value % 2 === 0).reduce((total, value) => total + value, 0); } },
  { name: "array.sort", start: 500, most: 128000, make: (n) => { const list = numbers(n); return () => list.slice().sort((a, b) => a - b).length; } },
  { name: "array.sort-already-sorted", start: 500, most: 128000, make: (n) => { const list = numbers(n).sort((a, b) => a - b); return () => list.slice().sort((a, b) => a - b).length; } },
  { name: "array.sort-texts", start: 500, most: 128000, make: (n) => { const list = words(n); return () => list.slice().sort().length; } },
  { name: "array.reverse", start: 2000, most: 512000, make: (n) => { const list = numbers(n); return () => list.slice().reverse().length; } },
  { name: "array.splice-middle-once", start: 4000, most: 1024000, make: (n) => { const list = numbers(n); return () => { const copy = list.slice(); copy.splice(n >> 1, n >> 2); return copy.length; }; } },
  { name: "array.splice-remove-one-by-one", start: 500, most: 64000, make: (n) => { const list = numbers(n); return () => { const copy = list.slice(); while (copy.length > 0) copy.splice(copy.length >> 1, 1); return n; }; } },
  { name: "array.shift-drain", start: 500, most: 64000, make: (n) => { const list = numbers(n); return () => { const queue = list.slice(); let total = 0; while (queue.length > 0) total += queue.shift() ?? 0; return total; }; } },
  { name: "array.unshift-one-by-one", start: 500, most: 64000, make: (n) => () => { const list: number[] = []; for (let i = 0; i < n; i++) list.unshift(i); return list.length; } },
  { name: "array.indexOf-last-once", start: 4000, most: 2048000, make: (n) => { const list = words(n); const last = "item-" + (n - 1); return () => list.indexOf(last) + 1; } },
  { name: "map.set", start: 500, most: 128000, make: (n) => () => table(n).size },
  { name: "map.get", start: 500, most: 128000, make: (n) => { const map = table(n); return () => { let total = 0; for (let i = 0; i < n; i++) total += map.get("k" + i) ?? 0; return total; }; } },
  { name: "map.fill-and-delete-from-start", start: 500, most: 128000, make: (n) => () => { const map = table(n); for (let i = 0; i < n; i++) map.delete("k" + i); return map.size + 1; } },
  { name: "map.queue-delete-and-set", start: 500, most: 128000, make: (n) => () => { const map = table(n); for (let i = 0; i < n; i++) { map.delete("k" + i); map.set("k" + (i + n), i); } return map.size; } },
  { name: "map.iterate", start: 1000, most: 256000, make: (n) => { const map = table(n); return () => { let total = 0; for (const [key, value] of map) total += key.length + value; return total; }; } },
  { name: "map.number-keys", start: 500, most: 128000, make: (n) => () => { const map = new Map<number, number>(); for (let i = 0; i < n; i++) map.set(i, i); return map.size; } },
  { name: "set.add-has-delete", start: 500, most: 128000, make: (n) => { const list = words(n); return () => { const set = new Set<string>(); for (const one of list) set.add(one); let total = 0; for (const one of list) if (set.has(one)) total++; for (const one of list) set.delete(one); return total; }; } },
  { name: "object.fromEntries", start: 250, most: 64000, make: (n) => { const list = pairs(n); return () => Object.keys(Object.fromEntries(list)).length; } },
  { name: "object.keys", start: 500, most: 16000, make: (n) => { const out = record(n); return () => { let total = 0; for (let at = 0; at < 16; at++) total += Object.keys(out).length; return total; }; } },
  { name: "object.entries", start: 500, most: 16000, make: (n) => { const out = record(n); return () => { let total = 0; for (let at = 0; at < 16; at++) total += Object.entries(out).length; return total; }; } },
  { name: "object.values", start: 500, most: 16000, make: (n) => { const out = record(n); return () => { let total = 0; for (let at = 0; at < 16; at++) total += Object.values(out).length; return total; }; } },
  { name: "object.spread-wide", start: 250, most: 64000, make: (n) => { const out = record(n); return () => { const copy: Record<string, number> = { ...out }; return copy["k0"] ?? 1; }; } },
  { name: "json.stringify-list", start: 250, most: 64000, make: (n) => { const list = items(n); return () => JSON.stringify(list).length; } },
  { name: "json.stringify-indented", start: 250, most: 64000, make: (n) => { const list = items(n); return () => JSON.stringify(list, null, 2).length; } },
  { name: "json.stringify-wide-object", start: 250, most: 64000, make: (n) => { const out = record(n); return () => JSON.stringify(out).length; } },
  { name: "json.stringify-long-escaped-text", start: 500, most: 128000, make: (n) => { const text = JSON.stringify(words(n)); return () => JSON.stringify(text).length; } },
  { name: "json.stringify-key-list", start: 250, most: 64000, make: (n) => { const list = items(n); return () => JSON.stringify(list, ["id", "price"]).length; } },
  { name: "json.parse-list", start: 250, most: 64000, make: (n) => { const text = JSON.stringify(items(n)); return () => { const back: unknown = JSON.parse(text); return Array.isArray(back) ? back.length : 0; }; } },
  { name: "json.parse-wide-object", start: 250, most: 64000, make: (n) => { const text = JSON.stringify(record(n)); return () => { const back: unknown = JSON.parse(text); return typeof back === "object" ? 1 : 0; }; } },
  { name: "json.parse-reviver", start: 250, most: 64000, make: (n) => { const text = JSON.stringify(items(n)); return () => { const back: unknown = JSON.parse(text, (key: string, value: unknown): unknown => value); return Array.isArray(back) ? back.length : 0; }; } },
  { name: "regexp.replace-global", start: 250, most: 64000, make: (n) => { const text = commas(n); return () => text.replace(/,/g, ";").length; } },
  { name: "regexp.replace-global-function", start: 250, most: 64000, make: (n) => { const text = commas(n); return () => text.replace(/\d+/g, (found: string) => "<" + found + ">").length; } },
  { name: "regexp.replace-global-accented", start: 250, most: 32000, make: (n) => { const text = accented(n); return () => text.replace(/,/g, ";").length; } },
  { name: "regexp.matchAll", start: 250, most: 64000, make: (n) => { const text = commas(n); return () => { let total = 0; for (const found of text.matchAll(/\d+/g)) total += found[0].length; return total; }; } },
  { name: "regexp.match-global", start: 500, most: 64000, make: (n) => { const text = commas(n); return () => (text.match(/\d+/g) ?? []).length; } },
  { name: "regexp.exec-loop", start: 250, most: 64000, make: (n) => { const text = commas(n); return () => { const pattern = /\d+/g; let total = 0; while (pattern.exec(text) !== null) total++; return total; }; } },
  { name: "regexp.split", start: 250, most: 64000, make: (n) => { const text = commas(n); return () => text.split(/,/).length; } },
  { name: "regexp.split-lines", start: 250, most: 64000, make: (n) => { const text = lines(n); return () => text.split(/\r?\n/).length; } },
  { name: "regexp.test-one-long-match", start: 1000, most: 256000, make: (n) => { const text = commas(n); return () => (/^[\w,-]*$/.test(text) ? 1 : 2); } },
];
run(cases);
