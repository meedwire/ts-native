/** How each type of Java crosses: what the program writes for it, and what is run at each side of a call. */
import type { Nullness } from "./class-file.ts";

/** The names that the generated classes have among themselves. */
export interface JavaNames { shown(name: string): string; exists(name: string): boolean }

/** What a value is while the program runs, for the choice between methods of one name. */
export type Sort = "number" | "boolean" | "text" | "object" | "any" | "bytes" | "list" | "kind" | "nothing";

export interface JavaIn {
  ts: string;
  sort: Sort;
  /** The class, for the sort `object`. */
  owner: string | undefined;
  nullable: boolean;
  /** The interface, when the program may give a function in the place of the object. */
  calls?: string;
  /** Writes the value `from` at the place `at` of the call. */
  put(at: number, from: string): string;
  /** What is made before anything is put, from the argument. */
  make(from: string): string;
  /** Leaves local references for the frame around the call. */
  isLocal: boolean;
  /** Java may write in the array that it gets. */
  back?(made: string, from: string): string;
  mentions: string[];
}
export interface JavaOut {
  ts: string;
  /** The part of the name of the function of JNI: `Object`, `Int`, `Void`. */
  call: string;
  code(answer: string, what: string): string;
  isLocal: boolean;
  /** The class, when the answer is an object. */
  owner: string | undefined;
  nullable: boolean;
  mentions: string[];
}

const TEXTS = new Set(["java/lang/String", "java/lang/CharSequence"]);
export const OBJECT = "java/lang/Object";
const WHOLES: Record<string, [call: string, least: number, most: number]> = { B: ["Byte", -128, 127], S: ["Short", -32768, 32767], C: ["Char", 0, 65535], I: ["Int", -2147483648, 2147483647] };
const NUMBERS = new Set(["I", "J", "F", "D"]);
const classOf = (descriptor: string): string | undefined => descriptor.startsWith("L") ? descriptor.slice(1, -1) : undefined;

/** null for a type that has no form in TypeScript yet: an array of arrays, or of `boolean`, `char` and `short`. */
export function typeIn(names: JavaNames, descriptor: string, nullness: Nullness, kindOf?: string): JavaIn | null {
  const nothing = nullness === "present" ? "" : " | null", nullable = nothing !== "";
  const simple = (ts: string, sort: Sort, put: JavaIn["put"], make: JavaIn["make"]): JavaIn => ({ ts, sort, owner: undefined, nullable: false, put, make, isLocal: false, mentions: [] });
  const made = (ts: string, sort: Sort, make: JavaIn["make"], more: Partial<JavaIn> = {}): JavaIn => ({ ts: ts + nothing, sort, owner: undefined, nullable, put: (at, from) => `androidPutObject(${at}, ${from});`, make, isLocal: true, mentions: [], ...more });
  const whole = WHOLES[descriptor];
  if (whole !== undefined) return simple("number", "number", (at, from) => `androidPutWhole(${at}, ${from});`, (from) => `androidWholeIn(${from}, ${whole[1]}, ${whole[2]})`);
  if (descriptor === "Z") return simple("boolean", "boolean", (at, from) => `androidPutWhole(${at}, ${from} ? 1 : 0);`, (from) => from);
  if (descriptor === "J") return simple("number", "number", (at, from) => `androidPutLong(${at}, ${from});`, (from) => `androidLongIn(${from})`);
  if (descriptor === "F") return simple("number", "number", (at, from) => `androidPutFloat(${at}, ${from});`, (from) => from);
  if (descriptor === "D") return simple("number", "number", (at, from) => `androidPutDouble(${at}, ${from});`, (from) => from);
  if (descriptor === "[B") return made("Uint8Array", "bytes", (from) => `androidBytesOrNothingIn(env_, ${from})`, { back: (array, from) => `androidBytesBack(env_, ${array}, ${from});` });
  if (descriptor.startsWith("[") && NUMBERS.has(descriptor.slice(1))) {
    return made("number[]", "list", (from) => `androidNumbersIn(env_, ${from}, "${descriptor.slice(1)}")`, { back: (array, from) => `androidNumbersBack(env_, ${array}, ${from}, "${descriptor.slice(1)}");` });
  }
  if (descriptor.startsWith("[L")) {
    const item = classOf(descriptor.slice(1)) ?? "";
    if (TEXTS.has(item)) return made("string[]", "list", (from) => `androidListIn(env_, ${from}, androidClass_java_lang_String(env_), (one) => androidTextIn(env_, one))`, { mentions: ["java/lang/String"] });
    if (!names.exists(item)) return null;
    return made(`${names.shown(item)}[]`, "list", (from) => `androidListIn(env_, ${from}, ${names.shown(item)}.nativeKind(env_), (one) => one.nativeReference)`, { mentions: [item] });
  }
  const name = classOf(descriptor);
  if (name === undefined) return null;
  if (TEXTS.has(name)) return made("string", "text", (from) => nullable ? `androidTextOrNothingIn(env_, ${from})` : `androidTextIn(env_, ${from})`);
  if (kindOf !== undefined && name === "java/lang/Class") return made(`AndroidKind<${kindOf}>`, "kind", (from) => nullable ? `${from} === null ? 0 : ${from}.nativeKind(env_)` : `${from}.nativeKind(env_)`, { isLocal: false, mentions: [OBJECT] });
  if (name === OBJECT) return made(`${names.shown(OBJECT)} | string`, "any", (from) => `androidAnyIn(env_, ${from})`, { mentions: [OBJECT] });
  if (!names.exists(name)) return null;
  return made(names.shown(name), "object", (from) => `androidObjectIn(${from})`, { owner: name, isLocal: false, mentions: [name] });
}
/** A parameter that has no form but may be null is one that only takes null. */
export function nothingIn(): JavaIn {
  return { ts: "null", sort: "nothing", owner: undefined, nullable: true, put: (at) => `androidPutObject(${at}, 0);`, make: (from) => from, isLocal: false, mentions: [] };
}

export function typeOut(names: JavaNames, descriptor: string, nullness: Nullness): JavaOut | null {
  const nullable = nullness !== "present";
  const simple = (ts: string, call: string, code: JavaOut["code"]): JavaOut => ({ ts, call, code, isLocal: false, owner: undefined, nullable: false, mentions: [] });
  // Text, bytes and lists are read, and what Java answered goes with the frame.
  const read = (ts: string, code: (answer: string) => string, mentions: string[] = []): JavaOut => ({
    ts: nullable ? `${ts} | null` : ts, call: "Object", isLocal: true, owner: undefined, nullable, mentions,
    code: (answer, what) => nullable ? `androidIsNothing(${answer}) ? null : ${code(answer)}` : code(`androidPresent(${answer}, "${what}")`),
  });
  if (descriptor === "V") return simple("void", "Void", () => "");
  if (descriptor === "Z") return simple("boolean", "Boolean", (answer) => `${answer} !== 0`);
  if (descriptor === "B") return simple("number", "Byte", (answer) => `${answer} << 24 >> 24`);
  if (descriptor === "S") return simple("number", "Short", (answer) => `${answer} << 16 >> 16`);
  if (descriptor === "C") return simple("number", "Char", (answer) => answer);
  if (descriptor === "I") return simple("number", "Int", (answer) => answer);
  if (descriptor === "J") return simple("number", "Long", (answer) => `androidLongOut(${answer})`);
  if (descriptor === "F") return simple("number", "Float", (answer) => answer);
  if (descriptor === "D") return simple("number", "Double", (answer) => answer);
  if (descriptor === "[B") return read("Uint8Array", (answer) => `androidBytesOut(env_, ${answer})`);
  if (descriptor.startsWith("[") && NUMBERS.has(descriptor.slice(1))) return read("number[]", (answer) => `androidNumbersOut(env_, ${answer}, "${descriptor.slice(1)}")`);
  if (descriptor.startsWith("[L")) {
    const item = classOf(descriptor.slice(1)) ?? "";
    if (item === "java/lang/String") return read("(string | null)[]", (answer) => `androidListOut(env_, ${answer}, (one) => androidIsNothing(one) ? null : androidTextOut(env_, one))`);
    if (item === "java/lang/CharSequence") return read("(string | null)[]", (answer) => `androidListOut(env_, ${answer}, (one) => androidIsNothing(one) ? null : androidSequenceOut(env_, one))`);
    if (!names.exists(item)) return null;
    return read(`(${names.shown(item)} | null)[]`, (answer) => `androidListOut(env_, ${answer}, (one) => androidIsNothing(one) ? null : ${names.shown(item)}.nativeWrap(androidOwn(env_, one, "item")))`, [item]);
  }
  const name = classOf(descriptor);
  if (name === "java/lang/String") return read("string", (answer) => `androidTextOut(env_, ${answer})`);
  if (name === "java/lang/CharSequence") return read("string", (answer) => `androidSequenceOut(env_, ${answer})`);
  if (name === undefined || !names.exists(name)) return null;
  const shown = names.shown(name);
  return {
    ts: nullable ? `${shown} | null` : shown, call: "Object", isLocal: false, owner: name, nullable, mentions: [name],
    code: (answer, what) => nullable ? `androidIsNothing(${answer}) ? null : ${shown}.nativeWrap(androidOwn(env_, ${answer}, "${what}"))` : `${shown}.nativeWrap(androidOwn(env_, ${answer}, "${what}"))`,
  };
}
