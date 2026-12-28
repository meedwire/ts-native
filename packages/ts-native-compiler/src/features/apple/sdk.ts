/**
 * What a framework of Apple declares, read from its headers by the clang that comes with Xcode.
 *
 * What is kept of it, a few MB, stays in the cache for that version of the SDK.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { constantOf, keptIndex, numberOf, readDeclarations, type ClangNode } from "../../pipeline/clang-tree.ts";

export interface AppleType {
  /** As the header writes it, with `_Nullable`. */
  written: string;
  /** Without the names of `typedef`. */
  plain: string;
}
export interface AppleMember {
  kind: "method" | "property";
  /** The selector of a method, the name of a property. */
  name: string;
  isStatic: boolean;
  type: AppleType;
  params: { name: string; type: AppleType }[];
  /** What the answer of the system already counts for whoever asked. */
  retained: boolean;
  getter?: string;
  setter?: string;
  /** Of a protocol: who answers for it may leave it out. */
  optional?: true;
  /** Whoever has the property does not hold the object in it. */
  loose?: true;
}
export interface AppleClass {
  name: string;
  framework: string;
  isProtocol: boolean;
  base?: string;
  /** The name that the runtime knows, when it is another: a class of Swift has the one of its module. */
  runtimeName?: string;
  protocols: string[];
  members: AppleMember[];
}
export interface AppleConstant { framework: string; type?: AppleType; value?: number | string; /** Of a `#define`. */ isMacro?: true }
/** A structure, with the fields in the order of the memory. */
export interface AppleStruct { framework: string; fields: { name: string; type: AppleType }[] }
export interface AppleIndex {
  classes: Record<string, AppleClass>;
  protocols: Record<string, AppleClass>;
  constants: Record<string, AppleConstant>;
  /** The integer under each enumeration. */
  enums: Record<string, string>;
  /** What each `typedef` stands for. */
  names: Record<string, string>;
  structs: Record<string, AppleStruct>;
  functions: Record<string, AppleFunction>;
}
export interface AppleFunction { framework: string; type: AppleType; params: { name: string; type: AppleType }[]; retained: boolean }
export interface AppleSdk { path: string; version: string; name: string; target: string }

/** Raise it when what is kept changes. */
const FORMAT = 8;

const sdks = new Map<string, AppleSdk>();
export function appleSdk(platform: string): AppleSdk {
  const known = sdks.get(platform);
  if (known !== undefined) return known;
  const name = platform === "ios" ? "iphoneos" : platform === "ios-simulator" ? "iphonesimulator" : "macosx";
  const ask = (what: string): string => {
    const answer = spawnSync("xcrun", ["--sdk", name, what], { encoding: "utf8" });
    if (answer.status !== 0) throw new Error(`apple: the ${name} SDK of Xcode is not on this machine`);
    return answer.stdout.trim();
  };
  const version = ask("--show-sdk-version");
  const target = platform === "ios" ? `arm64-apple-ios${version}` : platform === "ios-simulator" ? `arm64-apple-ios${version}-simulator` : `arm64-apple-macosx${version}`;
  const sdk = { path: ask("--show-sdk-path"), version, name, target };
  sdks.set(platform, sdk);
  return sdk;
}

const indexes = new Map<string, AppleIndex | null>();
const headersOf = (sdk: AppleSdk, framework: string): string => join(sdk.path, "System/Library/Frameworks", `${framework}.framework/Headers`);
/**
 * What a program that imports `framework` sees: what it declares and what it includes. `null` when there is no such framework.
 * `IOKit/ps/IOPSKeys` is one header, for a framework that has none with all of it, or leaves that one out.
 */
export function readFramework(sdk: AppleSdk, framework: string): AppleIndex | null {
  const [owner = "", ...rest] = framework.split("/"), header = rest.length === 0 ? owner : rest.join("/");
  const key = `${sdk.name}-${sdk.version}-${framework.replaceAll("/", "+")}-${FORMAT}`;
  const known = indexes.get(key);
  if (known !== undefined) return known;
  const isThere = /^\w+(\/[\w+-]+)*$/.test(framework) && existsSync(join(headersOf(sdk, owner), `${header}.h`));
  if (!isThere && rest.length === 0 && existsSync(headersOf(sdk, owner))) throw new Error(`apple:${owner}: this framework has no header with all of it; import one of its headers, as in apple:${owner}/${oneHeaderOf(headersOf(sdk, owner))}`);
  const index = isThere ? keptIndex("apple", key, () => parseFramework(sdk, framework, `${owner}/${header}`)) : null;
  indexes.set(key, index);
  return index;
}

const READ = new Set(["RecordDecl", "ObjCInterfaceDecl", "ObjCCategoryDecl", "ObjCProtocolDecl", "EnumDecl", "VarDecl", "TypedefDecl", "FunctionDecl"]);

function oneHeaderOf(folder: string): string { return readdirSync(folder).filter((one) => one.endsWith(".h")).sort()[0]?.slice(0, -2) ?? "Header"; }

/** A header is of its framework; one that was asked for, or whose framework has none with all of it, is a module of its own. */
function parseFramework(sdk: AppleSdk, framework: string, header: string): AppleIndex {
  const whole = new Map<string, boolean>();
  return parseHeader(sdk, framework, `#import <${header}.h>`, [], (path) => {
    const owner = frameworkOf(path), inside = new RegExp(`/${owner}\\.framework/(?:Versions/\\w+/)?Headers/(.+)\\.h$`).exec(path)?.[1];
    if (owner === "" || inside === undefined || inside === owner) return owner;
    let isWhole = whole.get(owner);
    if (isWhole === undefined) whole.set(owner, isWhole = !existsSync(headersOf(sdk, owner)) || existsSync(join(headersOf(sdk, owner), `${owner}.h`)));
    return !isWhole || `${owner}/${inside}` === framework ? `${owner}/${inside}` : owner;
  });
}

/** What `code`, which imports a header, declares. `owner` says whose each header is. */
export function parseHeader(sdk: AppleSdk, name: string, code: string, flags: readonly string[], owner: (header: string) => string): AppleIndex {
  const index: AppleIndex = { classes: {}, protocols: {}, constants: {}, enums: {}, names: {}, structs: {}, functions: {} };
  const unnamed = new Map<string, AppleStruct>();
  const wrong = readDeclarations({
    command: ["xcrun", "clang", "-x", "objective-c", "-target", sdk.target, "-isysroot", sdk.path, "-fblocks", ...flags], code, kinds: READ,
    visit(node, header) { addDeclaration(index, node, owner(header), unnamed, header); },
  });
  if (wrong !== "") throw new Error(`apple: clang could not read ${name}: ${wrong.slice(0, 2000)}`);
  addMacros(index, sdk, code, flags, owner);
  return index;
}
/** `#define kKey "text"` and `#define kCount 4` are constants for who reads the header, and no declaration for clang. */
function addMacros(index: AppleIndex, sdk: AppleSdk, code: string, flags: readonly string[], owner: (header: string) => string): void {
  const read = spawnSync("xcrun", ["clang", "-x", "objective-c", "-target", sdk.target, "-isysroot", sdk.path, "-fblocks", ...flags, "-E", "-dD", "-"], { input: `${code}\n`, encoding: "utf8", maxBuffer: 1 << 30 });
  if (read.status !== 0) throw new Error(`apple: clang could not read the constants: ${read.stderr.slice(0, 2000)}`);
  let framework = "";
  for (const [, header, undefinedName, name, given] of read.stdout.matchAll(/^# \d+ "([^"\n]*)".*$|^#undef (\w+)$|^#define (\w+) +(.+)$/gm)) {
    if (header !== undefined) { framework = owner(header); continue; }
    if (undefinedName !== undefined && index.constants[undefinedName]?.isMacro === true) delete index.constants[undefinedName];
    if (name === undefined || given === undefined || framework === "" || name.startsWith("_") || index.constants[name] !== undefined) continue;
    const value = macroOf(given.trim());
    if (value !== undefined) index.constants[name] = { framework, value, isMacro: true };
  }
}
function macroOf(given: string): number | string | undefined {
  const bare = given.replace(/^\((.*)\)$/, "$1").trim(), text = /^(?:@|CFSTR\()?"((?:[^"\\]|\\["\\])*)"\)?$/.exec(bare)?.[1];
  if (text !== undefined) return text.replace(/\\(.)/g, "$1");
  const number = /^(-?(?:0[xX][0-9a-fA-F]+|0|[1-9]\d*))(?:[uU]?[lL]{0,2})$/.exec(bare)?.[1] ?? /^-?\d+\.\d+$/.exec(bare)?.[0];
  const value = number === undefined ? NaN : number.startsWith("-") ? -Number(number.slice(1)) : Number(number);
  return Number.isNaN(value) || Number.isInteger(value) && !Number.isSafeInteger(value) ? undefined : value;
}
function frameworkOf(header: string): string {
  // NSObject and its protocol are of the runtime of the language, which Foundation shows as its own.
  return header.includes("/usr/include/objc/") ? "Foundation" : /.*\/(\w+)\.framework\//.exec(header)?.[1] ?? "";
}

function typeOf(type: ClangNode["type"]): AppleType { return { written: type?.qualType ?? "void", plain: type?.desugaredQualType ?? type?.qualType ?? "void" }; }

function paramsOf(node: ClangNode): { name: string; type: AppleType }[] {
  return (node.inner ?? []).filter((one) => one.kind === "ParmVarDecl").map((one, at) => ({ name: one.name ?? `value${at}`, type: typeOf(one.type) }));
}

/** `null` for what has no fields, or has them where the order alone does not say. */
function structOf(node: ClangNode, framework: string): AppleStruct | null {
  const inner = node.inner ?? [], fields = inner.filter((one) => one.kind === "FieldDecl");
  if (node.tagUsed !== "struct" || fields.length === 0 || inner.some((one) => one.isBitfield === true || /^(Packed|Aligned|MaxFieldAlignment)Attr$|^IndirectFieldDecl$/.test(one.kind))) return null;
  if (fields.some((one) => one.inner?.some((attribute) => attribute.kind === "AlignedAttr") === true)) return null;
  return { framework, fields: fields.map((one) => ({ name: one.name ?? "", type: typeOf(one.type) })) };
}

/** `unnamed` has the structures that wait for the `typedef` that names them. */
function addDeclaration(index: AppleIndex, node: ClangNode, framework: string, unnamed: Map<string, AppleStruct>, header: string): void {
  if (node.kind === "RecordDecl") {
    const struct = structOf(node, framework);
    if (struct !== null && node.name !== undefined) index.structs[node.name] = struct;
    else if (struct !== null && node.id !== undefined) unnamed.set(node.id, struct);
    return;
  }
  if (node.kind === "EnumDecl") {
    const under = node.fixedUnderlyingType;
    if (node.name !== undefined) index.enums[node.name] = under?.desugaredQualType ?? under?.qualType ?? "unsigned int";
    let next = 0;
    for (const one of node.inner ?? []) {
      if (one.kind !== "EnumConstantDecl" || one.name === undefined) continue;
      const value = constantOf(one);
      if (value !== undefined) next = value;
      index.constants[one.name] = { framework, value: next };
      next += 1;
    }
    return;
  }
  if (node.name === undefined) return;
  if (node.kind === "VarDecl") {
    const isUnsigned = /unsigned/.test(node.type?.desugaredQualType ?? node.type?.qualType ?? "");
    const value = node.storageClass === "static" && /^const\b|\bconst$/.test(node.type?.qualType ?? "") ? numberOf(node) : undefined;
    if (node.storageClass === "extern") index.constants[node.name] = { framework, type: typeOf(node.type) };
    else if (value !== undefined && !(isUnsigned && value < 0)) index.constants[node.name] = { framework, value };
    return;
  }
  if (node.kind === "TypedefDecl") {
    // `typedef struct _NSRange {...} NSRange`: the second name is the one that is used.
    const struct = unnamed.get(node.inner?.[0]?.ownedTagDecl?.id ?? "") ?? (/^struct \w+$/.test(node.type?.qualType ?? "") ? index.structs[node.type?.qualType.slice(7) ?? ""] : undefined);
    if (struct !== undefined) index.structs[node.name] = struct;
    if (node.type !== undefined && node.type.qualType !== node.name) index.names[node.name] = node.type.qualType;
    return;
  }
  if (node.kind === "FunctionDecl") {
    const type = node.type?.qualType ?? "", end = type.indexOf("(");
    // `void (*(int))(int)` answers a function, and what is before its name is not the answer.
    if (framework === "" || /^[(][*^]/.test(type.slice(end)) || node.variadic === true || node.storageClass === "static" || end < 0) return;
    const written = type.slice(0, end).trim();
    index.functions[node.name] = { framework, type: { written, plain: written }, params: paramsOf(node), retained: node.inner?.some((one) => one.kind === "CFReturnsRetainedAttr" || one.kind === "NSReturnsRetainedAttr") === true || /Create|Copy/.test(node.name) };
    return;
  }
  const isProtocol = node.kind === "ObjCProtocolDecl", table = isProtocol ? index.protocols : index.classes;
  const name = node.kind === "ObjCCategoryDecl" ? node.interface?.name : node.name;
  if (name === undefined) return;
  // A class is named with `@class` before and after it is declared, also where it never is, and a category adds to one of another framework.
  const full = node.kind !== "ObjCCategoryDecl" && node.inner?.some((one) => one.kind.startsWith("ObjC")) === true;
  const known = table[name] ??= { name, framework: "", isProtocol, protocols: [], members: [] };
  if (full || known.framework === "" && node.kind !== "ObjCCategoryDecl" && (node.super?.name !== undefined || (node.protocols?.length ?? 0) > 0)) known.framework = framework;
  if (node.super?.name !== undefined) known.base = node.super.name;
  for (const one of node.protocols ?? []) if (!known.protocols.includes(one.name)) known.protocols.push(one.name);
  const mayLack = isProtocol ? optionalsOf(header, node) : undefined;
  for (const one of node.inner ?? []) {
    if (one.name === undefined || one.isImplicit === true) continue;
    const optional = mayLack?.(one) === true ? true : undefined;
    if (one.inner?.some((attribute) => attribute.kind === "UnavailableAttr") === true) continue;
    if (one.kind === "ObjCPropertyDecl") {
      const setter = one.readonly === true ? undefined : one.setter?.name ?? `set${one.name.slice(0, 1).toUpperCase()}${one.name.slice(1)}:`;
      known.members.push({ kind: "property", name: one.name, isStatic: one.class === true, type: typeOf(one.type), params: [], retained: isRetained(one.getter?.name ?? one.name, one), getter: one.getter?.name ?? one.name, setter, optional, loose: one.weak === true || one.assign === true || one.unsafe_unretained === true ? true : undefined });
    } else if (one.kind === "ObjCMethodDecl") {
      const params = paramsOf(one);
      if (params.length !== one.name.split(":").length - 1) continue;
      known.members.push({ kind: "method", name: one.name, isStatic: one.instance !== true, type: typeOf(one.returnType), params, retained: one.returnType?.qualType !== "void" && isRetained(one.name, one), optional });
    }
  }
}
const placeIn = (node: ClangNode): number | undefined => node.range?.begin?.offset ?? node.range?.begin?.expansionLoc?.offset;
/** What clang says of a method leaves out whether it is after an `@optional`: the header itself says it. */
function optionalsOf(header: string, protocol: ClangNode): (member: ClangNode) => boolean {
  const from = placeIn(protocol);
  if (from === undefined || !existsSync(header)) return () => false;
  // A byte for each letter, as clang counts them.
  const text = readFileSync(header, "latin1");
  return (member) => {
    const to = placeIn(member);
    if (to === undefined) return false;
    const before = text.slice(from, to).replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
    return before.lastIndexOf("@optional") > before.lastIndexOf("@required");
  };
}
/** The rule of names of Objective-C: who asks for `new…`, `copy…` and `init…` owns the answer. `copy:` of a menu answers nothing. */
function isRetained(selector: string, node: ClangNode): boolean {
  const says = (kind: string): boolean => node.inner?.some((attribute) => attribute.kind === kind) === true;
  if (says("NSReturnsRetainedAttr")) return true;
  if (says("NSReturnsNotRetainedAttr")) return false;
  return /^_*(alloc|new|copy|mutableCopy|init)(?![a-z])/.test(selector);
}
/** What a program that imports many frameworks sees: a class has the categories of all of them. */
export function joinIndexes(all: readonly AppleIndex[]): AppleIndex {
  const [first] = all;
  if (first !== undefined && all.length === 1) return first;
  const joined: AppleIndex = { classes: {}, protocols: {}, constants: {}, enums: {}, names: {}, structs: {}, functions: {} };
  for (const index of all) {
    Object.assign(joined.constants, index.constants);
    Object.assign(joined.enums, index.enums);
    Object.assign(joined.names, index.names);
    Object.assign(joined.structs, index.structs);
    Object.assign(joined.functions, index.functions);
    for (const kind of ["classes", "protocols"] as const) {
      for (const one of Object.values(index[kind])) {
        const known = joined[kind][one.name];
        if (known === undefined) { joined[kind][one.name] = { ...one, protocols: [...one.protocols], members: [...one.members] }; continue; }
        known.base ??= one.base;
        if (known.framework === "") known.framework = one.framework;
        known.runtimeName ??= one.runtimeName;
        for (const protocol of one.protocols) if (!known.protocols.includes(protocol)) known.protocols.push(protocol);
        const has = new Set(known.members.map((member) => `${member.isStatic}${member.kind}${member.name}`));
        known.members.push(...one.members.filter((member) => !has.has(`${member.isStatic}${member.kind}${member.name}`)));
      }
    }
  }
  return joined;
}
