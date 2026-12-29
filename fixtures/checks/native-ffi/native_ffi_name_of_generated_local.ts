// A function of the FFI may have the name of a local of the code that the compiler writes: the typed JSON reader has one called `end`.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { i32 } from "native:ffi";
import { JSON } from "native:json";

const c = foreign.lib("c");
const end = c.fn<(value: i32) => i32>("abs");

interface Item { readonly id: string; readonly count: number }

const item = JSON.parse<Item>('{"id":"x","count":2}');
console.log(item.id, item.count, end(-3));

function local(): number {
  const end = 7;
  return end;
}
function inner(end: number): number {
  for (const one of [1, 2]) end += one;
  return end;
}
console.log(local(), inner(4), end(-5));
