// `{ ...dictionary, field }`: the keys come out in the order they were written (KNOWN_ISSUES §655).
import { console } from "native:console";
import { JSON } from "native:json";
import "native:array";

interface Settings { lat: number; name?: string }
const record: Record<string, unknown> = { name: "Loja", city: "SP" };
const settings = { ...record, lat: 1 };
console.log(JSON.stringify(settings), Object.keys(settings).join());
const both = { first: 1, ...record, last: 2 };
console.log(JSON.stringify(both), Object.keys(both).join());
for (const key in both) console.log(key);
console.log(both.first + both.last, settings.lat * 2);

// Written again, a key keeps the place it had.
const again = { ...record, name: "Outra", x: 1 };
console.log(JSON.stringify(again), again.name, again.x);

// Read by a type, as a parameter and in a loop.
const typed: Settings = { ...record, lat: 2.5 };
const twice = (one: Settings): number => one.lat * 2;
let total = 0;
for (let turn = 0; turn < 1000; turn++) total += twice(typed) + typed.lat;
console.log(total, typed.name, JSON.stringify(typed));

// A dictionary that may be missing, two of them, and one after the other.
const headers = (extra?: Record<string, string>) => ({ accept: "json", ...extra, "content-type": "text", ...record, end: "1" });
console.log(Object.keys(headers({ "x-id": "7" })).join(), Object.keys(headers()).join());
const tags: Record<string, string> = { a: "1" };
const copy = { ...tags, ...{ b: "2" }, ...tags, c: "3" };
console.log(Object.entries(copy).map(([key, value]) => key + value).join());
const dictionary: Record<string, string> = { ...tags, z: "9", d: "4" };
const { a, ...others } = dictionary;
console.log(a, JSON.stringify(others));
