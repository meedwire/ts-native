// What walking a text and asking a RegExp leave for the collector: a list of 2,000 products is searched by 2,000 texts.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { usize } from "native:ffi";
import "native:string";

const live = foreign.lib("c").fn<() => usize>("ntsc_gc_live_bytes"), collect = foreign.lib("c").fn<() => usize>("ntsc_gc_collect");
const PLAIN = "Artisan burger with prato cheese and crunchy bacon", ACCENTED = "Hambúrguer da casa com pão, maçã e orégano", TURNS = 200;
let kept = 0;

function measure(name: string, most: number, run: (text: string) => number, text: string): void {
  kept += run(text);
  collect();
  const from = live();
  for (let i = 0; i < TURNS; i++) kept += run(text);
  const each = (live() - from) / TURNS;
  console.log(name, each <= most ? "ok" : "too much: " + String(each));
}

function letters(text: string): number {
  let count = 0;
  for (const letter of text) if (letter > "a") count += 1;
  return count;
}

const accents = /[\u0300-\u036f]/g;
measure("for of", 16, letters, PLAIN);
measure("for of, five accents", 900, letters, ACCENTED);
measure("known RegExp, test", 16, (text) => accents.test(text) ? 1 : 0, ACCENTED);
measure("known RegExp, replace", 16, (text) => text.replace(accents, "").length, ACCENTED);
measure("known RegExp, one character replaced", 2000, (text) => text.replace(accents, "").length, ACCENTED.normalize("NFD"));
measure("literal in a function", 600, (text) => text.replace(/[0-9]+/g, "").length, PLAIN);
console.log(kept > 0);
