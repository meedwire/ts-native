// The text a C function gives back is the program's own from then on: C may write over its bytes or free them.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";

const c = foreign.lib("c");
const duplicate = c.fn<(text: utf8) => ptr>("strdup");
const find = c.fn<(at: ptr, text: utf8) => utf8>("strstr");
const free = c.fn<(at: ptr) => void>("free");
const fill = c.fn<(at: ptr, byte: i32, count: usize) => ptr>("memset");

console.log("NATIVE_FFI_UTF8_RETURN_COPY_START");
const at = duplicate("hello ção");
const text = find(at, "h"), tail = find(at, "ção"), none = find(at, "xyz") as string | null, empty = find(at, "");
mem.writeU8(at, 0, 74);
if (text !== "hello ção") throw new Error("changed under the program: " + text);
fill(at, 88, 11);
free(at);
let kept = "";
for (let i = 0; i < 2000; i++) {
  const again = duplicate("row"), row = find(again, "r");
  free(again);
  if (i % 500 === 0) kept += row;
}
if (text !== "hello ção" || tail !== "ção" || kept !== "rowrowrowrow") throw new Error("freed under the program");
if (none !== null) throw new Error("no text is null");
if (empty !== "hello ção") throw new Error("from the start: " + empty);
console.log("NATIVE_FFI_UTF8_RETURN_COPY_DONE");
