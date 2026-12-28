/** A type of a header as the program sees it, and the code that takes a value across. */
import type { AppleIndex, AppleType } from "./sdk.ts";

interface Crossing {
  /** The type in TypeScript. */
  ts: string;
  /** The classes and protocols that `ts` names, and the structures, as `#Name`. */
  names: string[];
}
/** What the program gives. */
export interface Giving extends Crossing {
  /** The types in the call (native:ffi), one for each register: a structure may take many. `null` when the call cannot take it that way. */
  calls: string[] | null;
  /** What each one receives of `value`. `place` tells apart the structures of the same call that go in memory. */
  codes: (value: string, place: number) => string[];
  /** The type and the code when it goes by memory: a structure is written whole at an address. */
  stored: [type: string, code: (value: string) => string];
  /** The code makes an object that the pool of the call gives back. */
  pooled: boolean;
}
/** What the system answers. */
export interface Answer extends Crossing {
  /** The type in the call, or `struct`, which no call answers: `code` reads it from an address. */
  call: string;
  code: (value: string, what: string) => string;
  /** The same after the pool of the call has ended, `kept` when the answer has to be retained before that. Without it, the pool has what `code` reads. */
  after?: { kept: boolean; code: (value: string, what: string) => string };
}

const WHOLE: Record<string, [call: string, least: number, most: number]> = {
  "char": ["i8", -128, 127], "signed char": ["i8", -128, 127], "unsigned char": ["u8", 0, 255], "short": ["i16", -32768, 32767], "unsigned short": ["u16", 0, 65535],
  "int": ["i32", -2147483648, 2147483647], "unsigned int": ["u32", 0, 4294967295],
};
const LONG = new Set(["long", "long long"]), UNSIGNED_LONG = new Set(["unsigned long", "unsigned long long"]);
/** What Core Foundation and Foundation both call by a name of their own. */
const BRIDGED: Record<string, string> = {
  __CFString: "NSString", __CFData: "NSData", __CFArray: "NSArray", __CFDictionary: "NSDictionary", __CFMutableDictionary: "NSMutableDictionary", __CFURL: "NSURL",
  __CFNumber: "NSNumber", __CFDate: "NSDate", __CFError: "NSError", __CFSet: "NSSet", __CFLocale: "NSLocale",
};
const BYTES: Record<string, number> = { i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4 };
export const bytesOf = (call: string): number => BYTES[call] ?? 8;

interface Shape { kind: "void" | "truth" | "whole" | "real" | "object" | "struct" | "memory" | "letters"; plain: string; names: string[]; item?: Shape; canBeNothing: boolean }

/** `null` for a type that has no value in TypeScript yet: a block, a pointer to what the header does not show. */
function shapeOf(index: AppleIndex, type: AppleType): Shape | null {
  const canBeNothing = !/_Nonnull\s*$/.test(type.written);
  let text = type.written.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b(?:\([^()]*\))?/g, " ").replace(/\b(?:_Nonnull|_Nullable|_Null_unspecified|_Nullable_result|const|volatile|__kindof|__strong|__unsafe_unretained|__autoreleasing|__weak|struct|enum)\b/g, " ").replace(/\s+/g, " ").trim();
  for (let depth = 0; depth < 12 && text !== "id" && text !== "CFTypeRef" && text !== "SEL" && index.structs[text] === undefined; depth += 1) {
    if (text === "BOOL" || text === "bool" || text === "_Bool" || text === "Boolean") return { kind: "truth", plain: text, names: [], canBeNothing: false };
    const under = index.enums[text];
    if (under !== undefined && under !== text) { text = under; continue; }
    const named = index.names[text];
    if (named === undefined) break;
    text = named.replace(/\b(?:const|struct|enum|_Nonnull|_Nullable)\b/g, " ").replace(/\s+/g, " ").trim();
  }
  if (index.structs[text] !== undefined) return layoutOf(index, text) === null ? null : { kind: "struct", plain: text, names: [`#${text}`], canBeNothing: false };
  // The name of a method, by itself.
  if (text === "SEL") return { kind: "letters", plain: text, names: [], canBeNothing: /_Nullable/.test(type.written) };
  if (text === "void") return { kind: "void", plain: text, names: [], canBeNothing: false };
  if (text === "double" || text === "float") return { kind: "real", plain: text, names: [], canBeNothing: false };
  if (WHOLE[text] !== undefined || LONG.has(text) || UNSIGNED_LONG.has(text)) return { kind: "whole", plain: text, names: [], canBeNothing: false };
  if (text === "id" || text === "CFTypeRef") return { kind: "object", plain: "id", names: ["NSObject"], canBeNothing };
  const any = /^id ?<([\w, ]+)>$/.exec(text);
  if (any?.[1] !== undefined) return { kind: "object", plain: "id", names: any[1].split(",").map((one) => `@${one.trim()}`), canBeNothing };
  const pointer = /^(\w+) ?(?:<(.*)>)? ?\*$/.exec(text);
  const name = pointer?.[1] === undefined ? undefined : BRIDGED[pointer[1]] ?? pointer[1];
  if (name !== undefined && index.classes[name] !== undefined) {
    const inside = pointer?.[2];
    const item = name === "NSArray" ? inside === undefined ? { kind: "object" as const, plain: "id", names: ["NSObject"], canBeNothing: false } : shapeOf(index, { written: `${inside} _Nonnull`, plain: inside }) : undefined;
    if (item === null || item !== undefined && item.kind !== "object") return null;
    return { kind: "object", plain: name, names: [name], canBeNothing, item };
  }
  // The type that a generic class leaves open.
  if (/^(ObjectType|KeyType|ValueType)$/.test(text)) return { kind: "object", plain: "id", names: ["NSObject"], canBeNothing };
  const at = /^([\w ]+?) ?\*$/.exec(text)?.[1];
  if (at === undefined || at === "id" || at === "Class" || at === "SEL") return null;
  if (at === "char" && /\bconst char ?\*/.test(type.written)) return { kind: "letters", plain: at, names: [], canBeNothing };
  // A structure may point to another of its own.
  const what = index.structs[at] !== undefined ? { kind: "struct" } : shapeOf(index, { written: at, plain: at });
  return what === null || what.kind === "object" || what.kind === "memory" || what.kind === "letters" ? null : { kind: "memory", plain: at, names: [], canBeNothing };
}

/** A structure as the program sees it: `at` is where the field is, in bytes. */
interface Field { name: string; at: number; shape: Shape; inside?: Layout }
export interface Layout { bytes: number; align: number; fields: Field[] }
/** `null` when a field has no value in TypeScript. */
export function layoutOf(index: AppleIndex, name: string): Layout | null {
  const known = index.structs[name];
  if (known === undefined) return null;
  const layout: Layout = { bytes: 0, align: 1, fields: [] };
  for (const field of known.fields) {
    const shape = shapeOf(index, field.type);
    if (shape === null || shape.kind === "object" || shape.kind === "void" || shape.kind === "letters") return null;
    const inside = shape.kind === "struct" ? layoutOf(index, shape.plain) ?? undefined : undefined;
    if (shape.kind === "struct" && inside === undefined) return null;
    const bytes = inside?.bytes ?? bytesOf(callOf(shape)), align = inside?.align ?? bytes, at = Math.ceil(layout.bytes / align) * align;
    layout.fields.push({ name: field.name, at, shape, inside });
    layout.bytes = at + bytes;
    layout.align = Math.max(layout.align, align);
  }
  layout.bytes = Math.ceil(layout.bytes / layout.align) * layout.align;
  return layout;
}
function leavesOf(layout: Layout, path: string, at: number): { path: string; at: number; shape: Shape }[] {
  return layout.fields.flatMap((field) => field.inside === undefined ? [{ path: `${path}.${field.name}`, at: at + field.at, shape: field.shape }] : leavesOf(field.inside, `${path}.${field.name}`, at + field.at));
}

/** The type of the call for what takes one register. */
function callOf(shape: Shape): string {
  if (shape.kind === "truth") return "u8";
  if (shape.kind === "real") return shape.plain === "float" ? "f32" : "f64";
  if (shape.kind !== "whole") return "ptr";
  return WHOLE[shape.plain]?.[0] ?? (LONG.has(shape.plain) ? "isize" : "usize");
}

/** The types that a structure takes in the registers of a call, or `memory` when an address goes in its place. `null` for what goes in another way. */
function registersOf(layout: Layout, arch: string): string[] | "memory" | null {
  const calls = leavesOf(layout, "", 0).map((leaf) => callOf(leaf.shape)), [first] = calls;
  if (arch === "x86_64") return layout.bytes <= 16 && calls.every((call) => bytesOf(call) === 8) ? calls : null;
  if (calls.length <= 4 && (first === "f64" || first === "f32") && calls.every((call) => call === first)) return calls;
  return layout.bytes > 16 ? "memory" : calls.every((call) => call !== "f64" && bytesOf(call) === 8) ? calls : null;
}

/**
 * The call puts each argument where the system looks for it: true when all of them have a register of their own, or the
 * whole word of the stack that the ones without a register get.
 */
export function fitsCall(arch: string, first: number, given: readonly Giving[]): boolean {
  let whole = first, real = 0;
  for (const { calls } of given) {
    if (calls === null) return false;
    const reals = calls.filter((call) => call.startsWith("f")).length;
    const fits = whole + calls.length - reals <= (arch === "x86_64" ? 6 : 8) && real + reals <= 8;
    if (!fits && (calls.length > 1 || arch !== "x86_64" && calls.some((call) => bytesOf(call) < 8))) return false;
    whole += calls.length - reals;
    real += reals;
  }
  return true;
}

/** The interface of a structure, and what writes it to memory and reads it from there. */
export function writeStruct(index: AppleIndex, name: string, places: number): { type: string; code: string; names: string[] } {
  const layout = layoutOf(index, name) ?? { bytes: 0, align: 1, fields: [] };
  const type = `interface ${name} { ${layout.fields.map((field) => `${field.name}: ${field.inside === undefined ? field.shape.kind === "truth" ? "boolean" : field.shape.kind === "memory" ? "ptr" : "number" : field.shape.plain}`).join("; ")} }`;
  const written = leavesOf(layout, "value", 0).flatMap(({ path, at, shape }, order) => [`const part${order} = ${path};`, `mem.${WRITES[callOf(shape)]}(at, ${at}, ${scalarIn(shape, `part${order}`)});`]);
  const read = (inside: Layout, from: number): string => `{ ${inside.fields.map((field) => `${field.name}: ${field.inside === undefined ? readScalar(field.shape, from + field.at) : read(field.inside, from + field.at)}`).join(", ")} }`;
  const code = [
    ...Array.from({ length: places }, (_, place) => `const appleRoom_${name}_${place} = appleRoom(${layout.bytes});`),
    `function applePut_${name}(value: ${name}, at: ptr): ptr {`, ...written.map((line) => `  ${line}`), "  return at;", "}",
    `function appleTake_${name}(at: ptr): ${name} { return ${read(layout, 0)}; }`,
  ].join("\n");
  return { type, code, names: layout.fields.flatMap((field) => field.shape.names) };
}
const WRITES: Record<string, string> = { ptr: "writePtr", usize: "writeUsize", isize: "writeUsize", f64: "writeF64", f32: "writeF32", i32: "writeI32", u32: "writeU32", i16: "writeI16", u16: "writeU16", i8: "writeI8", u8: "writeU8" };
export function writtenAs(call: string): string { return WRITES[call] ?? "writePtr"; }
/** How a value that a call answers with the type `call` is read from memory: an integer of 64 bits may not fit in a number, and stays a `ptr`. */
export function readAs(call: string): string { return bytesOf(call) === 8 && call !== "f64" ? "readPtr" : writtenAs(call).replace("write", "read"); }
function readScalar(shape: Shape, at: number): string {
  const call = callOf(shape), value = `mem.${readAs(call)}(at, ${at})`;
  if (shape.kind === "truth") return `${value} !== 0`;
  return call === "usize" || call === "isize" ? `appleWholeOut(${value}, ${call === "isize"})` : value;
}
function scalarIn(shape: Shape, value: string): string {
  if (shape.kind === "truth") return `${value} ? 1 : 0`;
  if (shape.kind !== "whole") return value;
  const [, least, most] = WHOLE[shape.plain] ?? ["", LONG.has(shape.plain) ? "-9007199254740991" : 0, "9007199254740991"];
  return `${value} >= ${least} && ${value} <= ${most} ? ${value} : appleWholeIn(${value}, ${least}, ${most})`;
}

/** The name in TypeScript of a class, or of a protocol (`@Name`), which gives way to a class of the same name. */
export function shownName(index: AppleIndex, name: string): string {
  const bare = name.slice(1);
  return !name.startsWith("@") ? name : index.classes[bare] === undefined ? bare : `${bare}Protocol`;
}

function conforms(index: AppleIndex, name: string, protocol: string): boolean {
  const known = index.classes[name];
  return known !== undefined && (known.protocols.some((one) => one === protocol || inherits(index, one, protocol)) || known.base !== undefined && conforms(index, known.base, protocol));
}
function inherits(index: AppleIndex, name: string, protocol: string): boolean {
  return index.protocols[name]?.protocols.some((one) => one === protocol || inherits(index, one, protocol)) === true;
}

/** What the program gives. */
export function typeIn(index: AppleIndex, type: AppleType, arch: string): Giving | null {
  const shape = shapeOf(index, type);
  const block = shape === null ? blockOf(index, type) : null;
  if (block !== null) {
    const form = blockForm(index, block, "given", arch);
    if (form !== null) return { ...oneIn(form.canBeNothing ? `(${form.ts}) | null` : form.ts, "ptr", (value) => `${form.canBeNothing ? `${value} === null ? 0 : ` : ""}appleGives_${form.key}(${value})`, [...form.names, `^given ${block.written}`], true) };
  }
  // Nothing is all that a program can give in place of an address that may be missing, or of a block with what has no form here.
  if (shape === null && /_Nullable/.test(type.written) && /\*|\^/.test(type.written)) return oneIn("null", "ptr", () => "0");
  if (shape === null || shape.kind === "void") return null;
  if (shape.kind !== "struct") return crossIn(index, shape);
  const layout = layoutOf(index, shape.plain);
  if (layout === null) return null;
  const registers = registersOf(layout, arch), put = (value: string, place: number): string => `applePut_${shape.plain}(${value}, appleRoom_${shape.plain}_${place})`;
  return {
    ts: shape.plain, names: shape.names, pooled: false, calls: registers === "memory" ? ["ptr"] : registers, stored: ["struct", (value) => put(value, 0)],
    codes: (value, place) => registers === "memory" ? [put(value, place)] : leavesOf(layout, value, 0).map((leaf) => scalarIn(leaf.shape, leaf.path)),
  };
}
function oneIn(ts: string, call: string, code: (value: string) => string, names: string[] = [], pooled = false): Giving {
  return { ts, names, pooled, calls: [call], codes: (value) => [code(value)], stored: [call, code] };
}
function crossIn(index: AppleIndex, shape: Shape): Giving {
  if (shape.kind === "truth" || shape.kind === "real" || shape.kind === "whole") return oneIn(shape.kind === "truth" ? "boolean" : "number", callOf(shape), (value) => scalarIn(shape, value));
  const nothing = shape.canBeNothing ? " | null" : "", or = shape.canBeNothing ? "OrNothing" : "";
  if (shape.kind === "memory") return oneIn(`ptr${nothing}`, "ptr", (value) => shape.canBeNothing ? `${value} === null ? 0 : ${value}` : value);
  if (shape.plain === "SEL") return oneIn(`string${nothing}`, "ptr", (value) => shape.canBeNothing ? `${value} === null ? 0 : appleName(${value})` : `appleName(${value})`);
  if (shape.kind === "letters") return oneIn(`string${nothing}`, "ptr", (value) => `appleLetters${or}In(${value})`, [], true);
  if (shape.plain === "NSString") return oneIn(`string${nothing}`, "ptr", (value) => `appleText${or}In(${value})`, [], true);
  if (shape.plain === "NSData") return oneIn(`Uint8Array${nothing}`, "ptr", (value) => `appleBytes${or}In(${value})`, [], true);
  if (shape.item !== undefined) {
    const item = crossIn(index, shape.item);
    return oneIn(`readonly ${/[ |]/.test(item.ts) ? `(${item.ts})` : item.ts}[]${nothing}`, "ptr", (value) => `${shape.canBeNothing ? `${value} === null ? 0 : ` : ""}appleListIn(${value}, (one: ${item.ts}): ptr => ${item.stored[1]("one")})`, item.names, true);
  }
  const known = shape.names.map((one) => shownName(index, one)).join(" & ");
  const values = shape.plain !== "id" ? [] : [["NSString", "string"], ["NSData", "Uint8Array"]].filter(([name = ""]) => shape.names.every((one) => !one.startsWith("@") || conforms(index, name, one.slice(1)))).map(([, type]) => ` | ${type}`);
  if (values.length > 0) return oneIn(`${known}${values.join("")}${nothing}`, "ptr", (value) => `appleAnyIn(${value})`, shape.names, true);
  return oneIn(`${known}${nothing}`, "ptr", (value) => `${shape.canBeNothing ? `${value} === null ? 0 : ` : ""}${referenceOf(value)}`, shape.names);
}

/** What the system answers. `owner` is the class that `instancetype` stands for, and `retained` says that the answer is already the program's. */
/** The address of an object. Most calls find it there, and only the one of a released object goes for the error. */
export function referenceOf(value: string): string { return `${value}.nativeHeld ?? nativeReferenceOf(${value})`; }
export function typeOut(index: AppleIndex, type: AppleType, owner: string, retained: boolean, arch = "arm64"): Answer | null {
  // NSObject.h, older than the marks, has `new` and `init` without them: an answer that is nothing is thrown.
  const own = /\binstancetype\b/.test(type.written);
  const shape: Shape | null = own ? { kind: "object", plain: owner, names: [owner], canBeNothing: /_Nullable/.test(type.written) } : shapeOf(index, type);
  if (shape !== null) return crossOut(index, shape, retained, own);
  const block = blockOf(index, type), form = block === null ? null : blockForm(index, block, "taken", arch);
  if (block === null || form === null) return null;
  return { ts: form.canBeNothing ? `(${form.ts}) | null` : form.ts, call: "ptr", names: [...form.names, "NSObject", `^taken ${block.written}`], code: (value, what) => `${form.canBeNothing ? `appleIsNothing(${value}) ? null : ` : ""}appleTakes_${form.key}(${value}, "${what}")` };
}
/** What is not of the pool is read when it has ended. */
function plainOut(ts: string, call: string, code: Answer["code"]): Answer { return { ts, call, code, after: { kept: false, code }, names: [] }; }
function crossOut(index: AppleIndex, shape: Shape, retained: boolean, own: boolean): Answer {
  if (shape.kind === "void") return plainOut("void", "void", (value) => value);
  if (shape.kind === "truth") return plainOut("boolean", "u8", (value) => `${value} !== 0`);
  if (shape.kind === "real") return plainOut("number", callOf(shape), (value) => value);
  if (shape.kind === "struct") return { ts: shape.plain, call: "struct", code: (value) => `appleTake_${shape.plain}(${value})`, names: shape.names };
  if (shape.kind === "whole") {
    const small = WHOLE[shape.plain];
    if (small !== undefined) return plainOut("number", small[0], (value) => value);
    return plainOut("number", "ptr", (value) => `appleWholeOut(${value}, ${LONG.has(shape.plain)})`);
  }
  const nothing = shape.canBeNothing ? " | null" : "", or = shape.canBeNothing ? "OrNothing" : "";
  const present = (value: string, what: string): string => shape.canBeNothing ? value : `applePresent(${value}, "${what}")`;
  const ours = (value: string): string => retained ? `appleGivenBack(${value})` : value;
  if (shape.kind === "memory") return plainOut(`ptr${nothing}`, "ptr", (value, what) => shape.canBeNothing ? `appleIsNothing(${value}) ? null : ${value}` : present(value, what));
  if (shape.plain === "SEL") return plainOut(`string${nothing}`, "ptr", (value) => `${shape.canBeNothing ? `appleIsNothing(${value}) ? null : ` : ""}appleSelectorOut(${value})`);
  if (shape.kind === "letters") return { ts: `string${nothing}`, call: "ptr", code: (value, what) => `appleLetters${or}Out(${present(value, what)})`, names: [] };
  if (shape.plain === "NSString" && !own) return { ts: `string${nothing}`, call: "ptr", code: (value, what) => `appleText${or}Out(${present(ours(value), what)})`, names: [] };
  if (shape.plain === "NSData" && !own) return { ts: `Uint8Array${nothing}`, call: "ptr", code: (value, what) => `appleBytes${or}Out(${present(ours(value), what)})`, names: [] };
  if (shape.item !== undefined && !own) {
    const item = crossOut(index, shape.item, false, false);
    return { ts: `${item.ts.includes("|") ? `(${item.ts})` : item.ts}[]${nothing}`, call: "ptr", code: (value, what) => `${shape.canBeNothing ? `appleIsNothing(${value}) ? null : ` : ""}appleListOut(${present(ours(value), what)}, (one: ptr): ${item.ts} => ${item.code("one", what)})`, names: item.names };
  }
  // Of an object that answers to more than one protocol, the program sees the first.
  const name = shape.names[0] ?? "NSObject", known = shownName(index, name);
  const wrap = (kept: string): Answer["code"] => (value, what) => `${shape.canBeNothing ? `appleIsNothing(${value}) ? null : ` : ""}${known}.nativeWrap(${kept}(${value}, "${what}"))`;
  return { ts: `${known}${nothing}`, call: "ptr", code: wrap(retained ? "applePresent" : "appleKept"), after: { kept: !retained, code: wrap("applePresent") }, names: [name] };
}

/** A block, as the header writes it: what it takes and what it answers. */
interface Block { written: string; canBeNothing: boolean; answer: AppleType; params: AppleType[] }
/** `null` for a type that is not of a block. */
function blockOf(index: AppleIndex, type: AppleType): Block | null {
  let text = type.written.replace(/\b(?:__strong|const|__autoreleasing|__weak)\b/g, " ").replace(/\s+/g, " ").trim();
  const canBeNothing = !/_Nonnull\s*$/.test(text) && !/\(\^\s*_Nonnull/.test(text);
  for (let depth = 0; depth < 12 && !text.includes("(^"); depth += 1) {
    const named = index.names[text.replace(/\b_N\w+|\b_Null\w+/g, " ").trim()];
    if (named === undefined) return null;
    text = named;
  }
  const at = text.indexOf("(^"), open = text.indexOf("(", text.indexOf(")", at));
  if (at <= 0 || open < 0 || !text.endsWith(")")) return null;
  const params: string[] = [];
  let depth = 0, from = open + 1;
  for (let i = from; i < text.length; i += 1) {
    if (depth === 0 && (text[i] === "," || i === text.length - 1)) { params.push(text.slice(from, i).trim()); from = i + 1; }
    if (/[(<]/.test(text[i] ?? "")) depth += 1; else if (/[)>]/.test(text[i] ?? "")) depth -= 1;
  }
  const written = (one: string): AppleType => ({ written: one, plain: one });
  return { written: text, canBeNothing, answer: written(text.slice(0, at).trim()), params: params.filter((one) => one !== "" && one !== "void").map(written) };
}
interface BlockForm {
  key: string;
  ts: string;
  canBeNothing: boolean;
  names: string[];
  /** The functions of the generated file, for the program (`code`) and for the thread that the system calls in (`raw`). */
  code: () => string;
  raw: { name: string; code: string } | null;
}
const letterOf = (call: string): string => call === "ptr" ? "p" : call === "usize" ? "L" : call === "isize" ? "l" : call;
/** `given`: the program has the function and the system calls it. `taken`: the other way. */
function blockForm(index: AppleIndex, block: Block, side: "given" | "taken", arch: string): BlockForm | null {
  const key = block.written.replaceAll("*", "P").replaceAll("^", "B").replace(/\W+/g, "_"), form = (ts: string, names: string[], raw: BlockForm["raw"], code: () => string): BlockForm => ({ key, ts, names, raw, code, canBeNothing: block.canBeNothing });
  const listed = (types: readonly { ts: string }[], answer: string): string => `(${types.map((one, at) => `v${at}: ${one.ts}`).join(", ")}) => ${answer}`;
  if (side === "taken") {
    const params = block.params.map((one) => typeIn(index, one, arch)), given = params.filter((one) => one !== null), answer = typeOut(index, block.answer, "NSObject", false, arch);
    if (given.length !== params.length || answer === null || answer.call === "struct" || !fitsCall(arch, 1, given)) return null;
    const names = [...given.flatMap((one) => one.names), ...answer.names], seen = new Map<string, number>(), calls = given.flatMap((one) => one.calls ?? []), ts = listed(given, answer.ts);
    const values = given.flatMap((one, at) => { const place = seen.get(one.ts) ?? 0; seen.set(one.ts, place + 1); return one.codes(`v${at}`, place); });
    return form(ts, names, null, () => {
      const run = `run_(${["mem.readPtr(at_, 16)", "at_", ...values].join(", ")})`;
      return `const appleCalls_${key} = foreign.indirect<(${["block: ptr", ...calls.map((one, at) => `v${at}: ${one}`)].join(", ")}) => ${answer.call}>();
function appleTakes_${key}(block: ptr, what: string): ${ts} {
  const held_ = NSObject.nativeWrap(appleBlockKept(block, what)), run_ = appleCalls_${key};
  return (${given.map((one, at) => `v${at}: ${one.ts}`).join(", ")}): ${answer.ts} => {
    const pool_ = applePool(), at_ = nativeReferenceOf(held_);
    try { ${answer.call === "void" ? `${run};` : `const answer_ = ${run}; return ${answer.code("answer_", "a block")};`} } finally { appleEnd(pool_); }
  };
}`;
    });
  }
  const answer = typeIn(index, block.answer, arch), isVoid = shapeOf(index, block.answer)?.kind === "void";
  if (!isVoid && (answer === null || answer.stored[0] === "struct")) return null;
  const outs: Answer[] = [], registers: string[] = [], writes: string[] = [], reads: string[] = [], types: string[] = [];
  // The kinds of the words: 1 = an object, 2 = a block. An address of memory is only good during the call.
  let at = 16, kinds = 0, waits = !isVoid;
  for (const [order, param] of block.params.entries()) {
    const out = typeOut(index, param, "NSObject", false, arch), shape = shapeOf(index, param), type = encodingOf(index, param);
    if (out === null || type === null) return null;
    const layout = shape?.kind === "struct" ? layoutOf(index, shape.plain) : null, inside = layout === null ? null : registersOf(layout, arch);
    if (layout !== null && !Array.isArray(inside)) return null;
    const leaves = layout === null ? [{ at: 0, call: shape === null ? "ptr" : callOf(shape) }] : leavesOf(layout, "", 0).map((leaf) => ({ at: leaf.at, call: callOf(leaf.shape) }));
    for (const leaf of leaves) {
      const name = `v${registers.length}`;
      registers.push(`${name}: ${leaf.call}`);
      writes.push(`mem.${writtenAs(leaf.call)}(room, ${at + leaf.at}, ${name});`);
    }
    if (shape === null || shape.kind === "object") kinds += (shape === null ? 2 : 1) * 4 ** ((at - 16) / 8);
    if (shape?.kind === "memory" || shape?.kind === "letters") waits = true;
    reads.push(`const v${order} = ${out.code(out.call === "struct" ? `mem.addr(room_) + ${at}` : `mem.${readAs(out.call)}(room_, ${at})`, "a block")};`);
    outs.push(out);
    types.push(type);
    at += Math.ceil((layout?.bytes ?? 8) / 8) * 8;
  }
  const back = isVoid || answer === null ? "void" : answer.stored[0];
  // The registers of the call have all of them, and `kinds` has two bits for each word.
  if (registers.filter((one) => !/: f\d+$/.test(one)).length > (arch === "x86_64" ? 5 : 7) || registers.filter((one) => /: f\d+$/.test(one)).length > 8 || at > 16 + 8 * 15) return null;
  const ts = listed(outs, isVoid ? "void" : answer?.ts ?? "void"), names = [...outs.flatMap((one) => one.names), ...answer?.names ?? []];
  const name = `appleRuns_${letterOf(back)}__${registers.map((one) => letterOf(one.slice(one.indexOf(": ") + 2))).join("_")}__${kinds}${waits ? "w" : ""}_${at}`;
  const raw = `export function ${name}(${["block: usize", ...registers].join(", ")}): ${back} {
  const room = calledRoomOf(${at});
  ${writes.join("\n  ")}
  ${back === "void" ? `if (calledBlock(block, room, ${kinds}, ${waits ? 1 : 0}) !== 0) calledRoomBack(room);` : `calledBlock(block, room, ${kinds}, 1);\n  const answer = mem.${back === "ptr" ? "readUsize" : readAs(back)}(room, 0);\n  calledRoomBack(room);\n  return answer;`}
}
abi.c(${name});`.replaceAll(": ptr", ": usize").replaceAll("mem.writePtr", "mem.writeUsize");
  const said = `${isVoid ? "v" : encodingOf(index, block.answer) ?? "v"}@?${types.join("")}`;
  return form(ts, names, { name, code: raw }, () => {
    const call = `does(${outs.map((_, order) => `v${order}`).join(", ")})`;
    return `function appleGives_${key}(does: ${ts}): ptr {
  return appleBlock(foreign.addressOf(${name}), "${said.replaceAll('"', '\\"')}", (room_: ptr): void => {
    ${[...reads, back === "void" || answer === null ? `${call};` : `const answer_ = ${call}; mem.${writtenAs(back)}(room_, 0, ${answered(answer, "answer_")});`].join(" ")}
  });
}`;
  });
}
/** What the program answers to the system: an object goes with the pool that is open. */
export function answered(answer: Giving, value: string): string { const code = answer.stored[1](value); return answer.stored[0] === "ptr" && answer.names.length > 0 ? `appleAnswerObject(${code})` : code; }
/** The functions of a block that a member named in its `names`, as `^given …` or `^taken …`. */
export function writeBlock(index: AppleIndex, mark: string, arch: string): BlockForm | null {
  const side = mark.startsWith("^given ") ? "given" : "taken", written = mark.slice(7), block = blockOf(index, { written, plain: written });
  return block === null ? null : blockForm(index, block, side, arch);
}

const LETTERS: Record<string, string> = { u8: "C", i8: "c", i16: "s", u16: "S", i32: "i", u32: "I", isize: "q", usize: "Q", f32: "f", f64: "d" };
/** The type as the runtime of Objective-C writes it. `null` for what has no form here. */
export function encodingOf(index: AppleIndex, type: AppleType): string | null {
  const of = (shape: Shape): string => {
    if (shape.kind === "void") return "v";
    if (shape.kind === "truth") return "B";
    if (shape.kind === "object") return "@";
    if (shape.kind === "memory") return "^v";
    if (shape.kind === "letters") return shape.plain === "SEL" ? ":" : "*";
    if (shape.kind === "struct") return `{${shape.plain}=${(layoutOf(index, shape.plain)?.fields ?? []).map((field) => of(field.shape)).join("")}}`;
    return LETTERS[callOf(shape)] ?? "Q";
  };
  const shape = shapeOf(index, type);
  return shape !== null ? of(shape) : blockOf(index, type) === null ? null : "@?";
}
