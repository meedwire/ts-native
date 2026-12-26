/** The functions and the numbers of a header of C, written in TypeScript: `c:unistd.h` is a module like any other. */
import { resolve } from "node:path";
import type { CFunction, CIndex } from "./sdk.ts";

const RUNTIME = resolve(import.meta.dir, "runtime/c.ts");
const RESERVED = new Set(["break", "case", "catch", "class", "const", "continue", "debugger", "default", "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "new", "null", "return", "super",
  "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with", "let", "static", "yield", "await", "implements", "interface", "package", "private", "protected", "public", "arguments", "eval"]);

const WHOLE: Record<string, [call: string, least: number, most: number]> = {
  "signed char": ["i8", -128, 127], "unsigned char": ["u8", 0, 255], "short": ["i16", -32768, 32767], "unsigned short": ["u16", 0, 65535],
  "int": ["i32", -2147483648, 2147483647], "unsigned int": ["u32", 0, 4294967295],
};
const LONG = new Set(["long", "long long"]), UNSIGNED_LONG = new Set(["unsigned long", "unsigned long long"]);

/** How a type crosses: `call` is the one of native:ffi, and `ts` the one that the program sees. */
interface Crossing { ts: string; call: string; code: (value: string) => string }

/** `null` for what has no value in TypeScript: a structure, a list of arguments, a `long double`. */
function shapeOf(index: CIndex, written: string, platform: string, arch: string): { kind: "void" | "truth" | "real" | "whole" | "text" | "memory" | "routine"; plain: string } | null {
  const bare = (text: string): string => text.replace(/\b(?:_Nonnull|_Nullable|_Null_unspecified|volatile|restrict|__restrict|struct|union|enum)\b/g, " ").replace(/\s+/g, " ").trim();
  let text = bare(written);
  for (let depth = 0; depth < 16; depth += 1) {
    if (/\bva_list\b|__va_list_tag/.test(text)) return null;
    if (/\([*^]/.test(text)) return { kind: "routine", plain: text };
    const at = /^(.*?) ?\*(?: ?const)?$/.exec(text)?.[1];
    if (at !== undefined) return { kind: at === "const char" || at === "char const" ? "text" : "memory", plain: text };
    text = text.replace(/\bconst\b/g, " ").replace(/\s+/g, " ").trim();
    const under = index.names[text] ?? index.enums[text];
    if (under === undefined || under === text) break;
    // A name for an address that cannot change is still an address, and one for a structure of the same name is not a number.
    text = bare(under);
  }
  if (text === "char") text = platform === "android" && arch !== "x86_64" ? "unsigned char" : "signed char";
  if (text === "void") return { kind: "void", plain: text };
  if (text === "_Bool" || text === "bool") return { kind: "truth", plain: text };
  if (text === "double" || text === "float") return { kind: "real", plain: text };
  return WHOLE[text] !== undefined || LONG.has(text) || UNSIGNED_LONG.has(text) ? { kind: "whole", plain: text } : null;
}
/** A header that does not say is taken as one that may have nothing. */
const canBeNothing = (written: string): boolean => !/_Nonnull(?: *(?:__)?restrict)?$/.test(written);

function typeIn(index: CIndex, written: string, platform: string, arch: string): Crossing | null {
  const shape = shapeOf(index, written, platform, arch), or = canBeNothing(written);
  switch (shape?.kind) {
    case "truth": return { ts: "boolean", call: "u8", code: (value) => `${value} ? 1 : 0` };
    case "real": return { ts: "number", call: shape.plain === "float" ? "f32" : "f64", code: (value) => value };
    case "whole": {
      const signed = LONG.has(shape.plain), [call, least, most] = WHOLE[shape.plain] ?? [signed ? "isize" : "usize", signed ? -Number.MAX_SAFE_INTEGER : 0, Number.MAX_SAFE_INTEGER];
      return { ts: "number", call, code: (value) => `cWholeIn(${value}, ${least}, ${most})` };
    }
    case "text": return { ts: or ? "string | null" : "string", call: or ? "utf8 | null" : "utf8", code: (value) => `${or ? "cTextOrNothingIn" : "cTextIn"}(${value})` };
    case "memory": return { ts: or ? "ptr | null" : "ptr", call: "ptr", code: (value) => or ? `${value} === null ? 0 : ${value}` : value };
    // A program has no address of a function to give, and only nothing may go in its place.
    case "routine": return or ? { ts: "null", call: "ptr", code: () => "0" } : null;
    default: return null;
  }
}
function typeOut(index: CIndex, name: string, written: string, platform: string, arch: string): Crossing | null {
  const shape = shapeOf(index, written, platform, arch), or = canBeNothing(written);
  switch (shape?.kind) {
    case "void": return { ts: "void", call: "void", code: (value) => value };
    case "truth": return { ts: "boolean", call: "u8", code: (value) => `${value} !== 0` };
    case "real": return { ts: "number", call: shape.plain === "float" ? "f32" : "f64", code: (value) => value };
    case "whole": {
      const small = WHOLE[shape.plain];
      return small !== undefined ? { ts: "number", call: small[0], code: (value) => value } : { ts: "number", call: "ptr", code: (value) => `cWholeOut(${value}, ${LONG.has(shape.plain)}, "${name}")` };
    }
    case "text": return { ts: or ? "string | null" : "string", call: or ? "utf8 | null" : "utf8", code: (value) => value };
    case "memory": return { ts: or ? "ptr | null" : "ptr", call: "ptr", code: (value) => or ? `cPlaceOut(${value})` : value };
    default: return null;
  }
}

/** On the stack, Apple packs an argument in its own size, and a call of native:ffi gives it a whole word. */
function fitsCall(calls: readonly string[], platform: string, arch: string): boolean {
  if (arch === "x86_64" || platform === "android") return true;
  const real = calls.filter((call) => call.startsWith("f")).length;
  return real <= 8 && calls.length - real <= 8 || calls.every((call) => !/^(?:[iu](?:8|16|32)|f32)$/.test(call));
}

function writeFunction(index: CIndex, name: string, known: CFunction, platform: string, arch: string): { type: string; binding: string; body: string } | null {
  const answer = typeOut(index, name, known.answer, platform, arch), given: Crossing[] = [], names: string[] = [];
  for (const param of known.params) {
    const one = typeIn(index, param.type, platform, arch);
    if (one === null) return null;
    given.push(one);
    names.push(RESERVED.has(param.name) || names.includes(param.name) ? `${param.name}_${names.length}` : param.name);
  }
  if (answer === null || !fitsCall(given.map((one) => one.call), platform, arch)) return null;
  const list = names.map((one, at) => `${one}: ${given[at]?.ts}`).join(", "), call = answer.code(`cCall_${name}(${names.map((one, at) => given[at]?.code(one)).join(", ")})`);
  return {
    type: `function ${name}(${list}): ${answer.ts}`, body: answer.ts === "void" ? `${call};` : `return ${call};`,
    binding: `const cCall_${name} = cLibrary.fn<(${given.map((one, at) => `v${at}: ${one.call}`).join(", ")}) => ${answer.call}>("${known.symbol}");`,
  };
}

/** `words` has every name that is written in the program. An editor has none: it reads the types of all, but for what the system keeps to itself. */
export function generateC(params: { index: CIndex; words?: ReadonlySet<string>; imported?: ReadonlySet<string>; platform: string; arch: string }): string {
  const { index, words, imported, platform, arch } = params;
  const shows = (name: string): boolean => words?.has(name) ?? (!name.startsWith("_") || imported?.has(name) === true);
  const constants = Object.entries(index.constants).filter(([name]) => shows(name) && !RESERVED.has(name));
  const functions = Object.entries(index.functions).flatMap(([name, known]) => {
    const one = shows(name) && !RESERVED.has(name) && index.constants[name] === undefined ? writeFunction(index, name, known, platform, arch) : null;
    return one === null ? [] : [{ ...one, library: known.library }];
  });
  if (words === undefined) {
    const lines = [...constants.map(([name, value]) => `export declare const ${name}: ${value};`), ...functions.map((one) => `export declare ${one.type};`)];
    return [...lines.some((line) => /\bptr\b/.test(line)) ? ['import type { ptr } from "native:ffi";'] : [], ...lines, "export {};"].join("\n") + "\n";
  }
  const code = [...functions.map((one) => one.binding), ...constants.map(([name, value]) => `export const ${name} = ${value};`), ...functions.map((one) => `export ${one.type} { ${one.body} }`)].join("\n");
  const used = (names: readonly string[]): string => names.filter((name) => new RegExp(`\\b${name}\\b`).test(code)).join(", ");
  const types = used(["ptr", "isize", "usize", "i8", "u8", "i16", "u16", "i32", "u32", "f32", "f64", "utf8"]), helpers = used(["cPlaceOut", "cTextIn", "cTextOrNothingIn", "cWholeIn", "cWholeOut"]);
  const libraries = [...new Set(functions.flatMap((one) => one.library ?? []))];
  return [
    ...functions.length === 0 ? [] : ['import { foreign } from "native:ffi";'],
    ...types === "" ? [] : [`import type { ${types} } from "native:ffi";`],
    ...helpers === "" ? [] : [`import { ${helpers} } from ${JSON.stringify(RUNTIME)};`],
    ...libraries.length === 0 ? [] : ['import { library } from "native:link";', ...libraries.map((name) => `library("${name}");`)],
    ...functions.length === 0 ? [] : ['const cLibrary = foreign.lib("c");'],
    code, "export {};",
  ].join("\n") + "\n";
}
