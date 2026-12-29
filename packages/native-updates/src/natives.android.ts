// A library that another one opened by hand is not of any Java class: the system looks for the natives of a class only in the libraries that Java itself
// loaded. So each `Java_…` that the library offers is given to its class here, with the types that the class says the method has.
import { foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { Map } from "native:map";
import { mem } from "native:mem";
import "native:string";

const dl = foreign.lib("dl"), c = foreign.lib("c"), java = foreign.table("jni", { receiver: 0 });
const find = dl.fn<(library: ptr, name: utf8) => ptr>("dlsym");
const whose = dl.fn<(address: ptr, about: ptr) => i32>("dladdr");
const room = c.fn<(bytes: usize) => ptr>("malloc"), free = c.fn<(at: ptr) => void>("free"), keep = c.fn<(text: utf8) => ptr>("strdup");
const findClass = java.fn<(env: ptr, name: utf8) => ptr>("FindClass");
const classOf = java.fn<(env: ptr, object: ptr) => ptr>("GetObjectClass");
const method = java.fn<(env: ptr, kind: ptr, name: utf8, types: utf8) => ptr>("GetMethodID");
const ask = java.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => ptr>("CallObjectMethodA");
const askWhole = java.fn<(env: ptr, object: ptr, method: ptr, values: ptr) => i32>("CallIntMethodA");
const length = java.fn<(env: ptr, list: ptr) => i32>("GetArrayLength");
const element = java.fn<(env: ptr, list: ptr, at: i32) => ptr>("GetObjectArrayElement");
const letters = java.fn<(env: ptr, text: ptr, copied: ptr) => ptr>("GetStringUTFChars");
const lettersDone = java.fn<(env: ptr, text: ptr, at: ptr) => void>("ReleaseStringUTFChars");
const forget = java.fn<(env: ptr) => void>("ExceptionClear");
const enter = java.fn<(env: ptr, references: i32) => i32>("PushLocalFrame");
const leave = java.fn<(env: ptr, result: ptr) => ptr>("PopLocalFrame");
const register = java.fn<(env: ptr, kind: ptr, methods: ptr, count: i32) => i32>("RegisterNatives");

const DYNAMIC = 2, STRINGS = 5, SYMBOLS = 6, GNU_HASH = 0x6ffffef5, NATIVE = 0x100;

export function textAt(at: number): string {
  let text = "";
  for (let i = 0; ; i++) {
    const letter = mem.readU8(at, i);
    if (letter === 0) return text;
    text += String.fromCharCode(letter);
  }
}

/** What the library offers that begins with `Java_`, by the table that the linker itself uses. */
function offered(library: number): string[] {
  const about = room(32), names: string[] = [];
  const found = whose(find(library, "JNI_OnLoad"), about), base = mem.readUsize(about, 8);
  free(about);
  if (found === 0) return names;
  let dynamic = 0;
  for (let at = base + mem.readUsize(base, 32), left = mem.readU16(base, 56); left > 0; left--, at += 56) if (mem.readU32(at) === DYNAMIC) dynamic = base + mem.readUsize(at, 16);
  let symbols = 0, strings = 0, hash = 0;
  for (let at = dynamic; at !== 0 && mem.readUsize(at) !== 0; at += 16) {
    const tag = mem.readUsize(at), value = base + mem.readUsize(at, 8);
    if (tag === SYMBOLS) symbols = value; else if (tag === STRINGS) strings = value; else if (tag === GNU_HASH) hash = value;
  }
  if (symbols === 0 || strings === 0 || hash === 0) return names;
  // The last chain says where the table ends.
  const buckets = mem.readU32(hash), first = mem.readU32(hash, 4), table = hash + 16 + mem.readU32(hash, 8) * 8, chains = table + buckets * 4;
  let last = 0;
  for (let i = 0; i < buckets; i++) last = Math.max(last, mem.readU32(table, i * 4));
  if (last < first) return names;
  while (mem.readU32(chains, (last - first) * 4) % 2 === 0) last++;
  for (let i = first; i <= last; i++) {
    const name = strings + mem.readU32(symbols, i * 24);
    if (mem.readU32(name) === 0x6176614a && mem.readU8(name, 4) === 0x5f) names.push(textAt(name));
  }
  return names;
}

function word(env: ptr, object: ptr, name: string, types: string): string {
  const text = ask(env, object, method(env, classOf(env, object), name, types), 0);
  if (mem.addr(text) === 0) return "";
  const at = letters(env, text, 0), read = textAt(mem.addr(at));
  lettersDone(env, text, at);
  return read;
}

const WHOLE = new Map<string, string>([["void", "V"], ["boolean", "Z"], ["byte", "B"], ["char", "C"], ["short", "S"], ["int", "I"], ["long", "J"], ["float", "F"], ["double", "D"]]);
/** The type, as JNI writes it. `Class.getName` gives `int`, `[I`, `java.lang.String` and `[Ljava.lang.String;`. */
function written(name: string): string { return WHOLE.get(name) ?? (name.startsWith("[") ? name : "L" + name + ";").replaceAll(".", "/"); }
/** A name as the linker sees it. */
function mangled(name: string): string { return name.replaceAll("_", "_1").replaceAll(".", "_").replaceAll("/", "_").replaceAll("$", "_00024"); }

/** How many methods got their function. */
export function giveNatives(env: ptr, library: number): number {
  const classes = new Map<string, string[]>();
  for (const name of offered(library)) {
    // `_1` is a letter of a name; the last `_` that is not one parts the class and the method.
    let cut = name.length - 1;
    while (cut > 5 && !(name.charAt(cut) === "_" && !"0123".includes(name.charAt(cut + 1)))) cut--;
    const kind = name.slice(5, cut), list = classes.get(kind);
    if (list === undefined) classes.set(kind, [name]); else list.push(name);
  }
  let given = 0;
  for (const [kind, names] of classes) {
    if (enter(env, 16) !== 0) { forget(env); continue; }
    const owner = findClass(env, kind.replaceAll("_1", "\u0001").replaceAll("_00024", "$").replaceAll("_", "/").replaceAll("\u0001", "_"));
    if (mem.addr(owner) === 0) { forget(env); leave(env, 0); continue; }
    const all = ask(env, owner, method(env, classOf(env, owner), "getDeclaredMethods", "()[Ljava/lang/reflect/Method;"), 0), count = mem.addr(all) === 0 ? 0 : length(env, all);
    if (count === 0) forget(env);
    const rows = room(24 * names.length);
    let row = 0;
    for (let i = 0; i < count && row < names.length; i++) {
      if (enter(env, 32) !== 0) { forget(env); break; }
      const one = element(env, all, i);
      if (Math.floor(askWhole(env, one, method(env, classOf(env, one), "getModifiers", "()I"), 0) / NATIVE) % 2 === 1) {
        const name = word(env, one, "getName", "()Ljava/lang/String;"), symbol = "Java_" + kind + "_" + mangled(name);
        if (names.includes(symbol)) {
          const takes = ask(env, one, method(env, classOf(env, one), "getParameterTypes", "()[Ljava/lang/Class;"), 0);
          let types = "(";
          for (let k = 0; k < length(env, takes); k++) types += written(word(env, element(env, takes, k), "getName", "()Ljava/lang/String;"));
          types += ")" + written(word(env, ask(env, one, method(env, classOf(env, one), "getReturnType", "()Ljava/lang/Class;"), 0), "getName", "()Ljava/lang/String;"));
          mem.writePtr(rows, row * 24, keep(name));
          mem.writePtr(rows, row * 24 + 8, keep(types));
          mem.writePtr(rows, row * 24 + 16, find(library, symbol));
          row++;
        }
      }
      leave(env, 0);
    }
    if (row > 0 && register(env, owner, rows, row) === 0) given += row; else forget(env);
    free(rows);
    leave(env, 0);
  }
  return given;
}
