/** The classes and the methods of Android that java.ts calls, looked up once on the program's thread. */
import { foreign } from "native:ffi";
import type { i32, ptr, u32, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import "./java.ts";
import { __ntsc_web_room } from "./source.ts";

const __ntsc_web_java_c = foreign.lib("c");
const __ntsc_web_java_dlopen = __ntsc_web_java_c.fn<(name: utf8, flags: i32) => ptr>("dlopen");
const __ntsc_web_java_dlsym = __ntsc_web_java_c.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const __ntsc_web_java_ready = __ntsc_web_java_c.fn<(find: ptr) => u32>("ntsc_web_java_ready");
const __ntsc_web_java_set_table = __ntsc_web_java_c.fn<(table: ptr) => void>("ntsc_web_java_table");
const __ntsc_web_java_class = __ntsc_web_java_c.fn<(name: utf8) => ptr>("ntsc_web_java_class");
const __ntsc_web_java_method = __ntsc_web_java_c.fn<(type: ptr, name: utf8, signature: utf8, fixed: u32) => ptr>("ntsc_web_java_method");
const __ntsc_web_java_call = __ntsc_web_java_c.fn<(kind: u32, object: ptr, method: ptr, a: usize, b: usize) => usize>("ntsc_web_java_call");
const __ntsc_web_java_text = __ntsc_web_java_c.fn<(bytes: utf8) => ptr>("ntsc_web_java_text");
export const __ntsc_web_java_threw = __ntsc_web_java_c.fn<() => u32>("ntsc_web_java_threw");
export const __ntsc_web_java_enter = __ntsc_web_java_c.fn<() => void>("ntsc_web_java_enter");
export const __ntsc_web_java_leave = __ntsc_web_java_c.fn<() => void>("ntsc_web_java_leave");
export const __ntsc_web_java_give = __ntsc_web_java_c.fn<(box: ptr, word: usize, object: ptr) => void>("ntsc_web_java_give");
export const __ntsc_web_java_start = __ntsc_web_java_c.fn<(code: ptr, box: ptr) => u32>("ntsc_web_java_start");

/** java.ts's own words of a box, by their place. */
export const __ntsc_web_java_set = __ntsc_web_java_c.fn<(box: ptr, word: usize, value: usize) => void>("ntsc_web_box_set_own");

let __ntsc_web_java_methods = 0;

/** A class of the system's, or an error that says which. */
export function __ntsc_web_java_type(name: string): number {
  const type = mem.addr(__ntsc_web_java_class(name));
  if (__ntsc_web_java_threw() !== 0 || type === 0) throw new TypeError("Android has no " + name);
  return type;
}

export function __ntsc_web_java_find(type: number, name: string, signature: string, fixed: boolean): number {
  const method = mem.addr(__ntsc_web_java_method(type, name, signature, fixed ? 1 : 0));
  if (__ntsc_web_java_threw() !== 0 || method === 0) throw new TypeError("Android has no method " + name);
  return method;
}

/** Calls and gives what it answers: a reference or a number. */
export function __ntsc_web_java_do(kind: number, object: number, method: number, a: number, b: number): number {
  const answer = __ntsc_web_java_call(kind, object, method, a, b);
  if (__ntsc_web_java_threw() !== 0) throw new TypeError("Android refused the request");
  return answer;
}

/** A String of ASCII, which is what Java's client takes in a header or an address. */
export function __ntsc_web_java_string(text: string): number {
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    if (code === 0 || code > 127) throw new TypeError("Android's client takes only ASCII in an address or a header");
    index += 1;
  }
  return mem.addr(__ntsc_web_java_text(text));
}

/** The table of java.ts, of which a request and a wire each fill their part. */
export function __ntsc_web_java_prepare(): number {
  if (__ntsc_web_java_methods !== 0) return __ntsc_web_java_methods;
  // While the library is still being loaded JNI_OnLoad did not run; Android 12 and later can be asked.
  if (__ntsc_web_java_ready(0) === 0 &&
    __ntsc_web_java_ready(__ntsc_web_java_dlsym(__ntsc_web_java_dlopen("libnativehelper.so", 2), "JNI_GetCreatedJavaVMs")) === 0) {
    throw new TypeError("The network of Android is Java's, and there is no Java here yet");
  }
  const table = __ntsc_web_room(192);
  mem.writeUsize(table, 0, __ntsc_web_java_find(__ntsc_web_java_type("java/lang/Object"), "toString", "()Ljava/lang/String;", false));
  const input = __ntsc_web_java_type("java/io/InputStream");
  mem.writeUsize(table, 64, __ntsc_web_java_find(input, "read", "([B)I", false));
  mem.writeUsize(table, 72, __ntsc_web_java_find(input, "close", "()V", false));
  const output = __ntsc_web_java_type("java/io/OutputStream");
  mem.writeUsize(table, 80, __ntsc_web_java_find(output, "write", "([BII)V", false));
  mem.writeUsize(table, 88, __ntsc_web_java_find(output, "close", "()V", false));
  __ntsc_web_java_set_table(table);
  __ntsc_web_java_methods = table;
  return table;
}
