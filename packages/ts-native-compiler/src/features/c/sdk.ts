/** What a header of C declares, and the library of the system that has each function: the SDK of Xcode or the NDK of Android. */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { constantOf, keptIndex, readDeclarations, type ClangNode } from "../../pipeline/clang-tree.ts";
import { appleSdk } from "../apple/index.ts";

export interface CFunction {
  /** What the linker calls it, which may not be its name in the header. */
  symbol: string;
  /** What to link for it; nothing for what every program has. */
  library?: string;
  answer: string;
  params: { name: string; type: string }[];
}
/** The types are as the header writes them. */
export interface CIndex {
  functions: Record<string, CFunction>;
  constants: Record<string, number>;
  /** What each `typedef` stands for. */
  names: Record<string, string>;
  /** The integer under each enumeration. */
  enums: Record<string, string>;
}
interface CSdk {
  key: string;
  clang: readonly string[];
  /** The first library that has the symbol, `""` when it is of every program. */
  libraryOf: (symbol: string) => string | undefined;
}

/** Raise it when what is kept changes. */
const FORMAT = 1;
/** The oldest Android that an app runs on: what came later is not in its libraries. */
const OLDEST_ANDROID = 24;
const READ = new Set(["EnumDecl", "FunctionDecl", "TypedefDecl"]);
const MACRO = "tsNativeMacro_";

const indexes = new Map<string, CIndex>();
export function readHeader(platform: string, arch: string, header: string): CIndex {
  if (!/^\w[\w+-]*(?:[./][\w+-]+)*\.h$/.test(header)) throw new Error(`c:${header}: this is not the name of a header, as in c:sys/stat.h`);
  const sdk = platform === "android" ? androidSdk(arch) : appleC(platform, arch), key = `${sdk.key}-${header.replaceAll("/", "_")}-${FORMAT}`;
  const index = indexes.get(key) ?? keptIndex("c", key, () => parse(sdk, platform, header));
  indexes.set(key, index);
  return index;
}

/** A library of the system is found by the symbols that it says it has; the ones of `every` are linked with any program. */
function librariesOf(files: readonly string[], every: readonly string[], symbolsOf: (file: string) => string[]): CSdk["libraryOf"] {
  const known = new Map<string, ReadonlySet<string>>();
  const ordered = [...every, ...files.filter((file) => !every.includes(file)).sort((one, other) => one.length - other.length || one.localeCompare(other))];
  return (symbol) => {
    const found = ordered.find((file) => {
      const symbols = known.get(file) ?? new Set(symbolsOf(file));
      known.set(file, symbols);
      return symbols.has(symbol);
    });
    return found === undefined ? undefined : every.includes(found) ? "" : basename(found).replace(/^lib|\.\w+$/g, "");
  };
}

function appleC(platform: string, arch: string): CSdk {
  const sdk = appleSdk(platform), place = join(sdk.path, "usr/lib");
  // A name with a version or with a mark is another file of a library that is there without it.
  const files = readdirSync(place).filter((name) => /^lib\w+\.tbd$/.test(name) && !name.endsWith("_asan.tbd")).map((name) => join(place, name));
  return {
    key: `${sdk.name}-${sdk.version}-${arch}`,
    clang: ["xcrun", "clang", "-target", sdk.target.replace(/^\w+/, arch), "-isysroot", sdk.path],
    libraryOf: librariesOf(files, [join(place, "libSystem.tbd")], (file) => readFileSync(file, "utf8").split(/[\s,[\]'"]+/).filter((word) => word.startsWith("_")).map((word) => word.slice(1))),
  };
}

export function androidSdk(arch: string): CSdk {
  const roots = join(process.env.ANDROID_HOME ?? join(homedir(), "Library/Android/sdk"), "ndk");
  const newest = existsSync(roots) ? readdirSync(roots).filter((name) => /^\d/.test(name)).sort((one, other) => one.localeCompare(other, "en", { numeric: true })).at(-1) : undefined;
  const ndk = process.env.ANDROID_NDK_HOME ?? (newest === undefined ? undefined : join(roots, newest));
  const host = process.platform === "darwin" ? "darwin-x86_64" : process.platform === "win32" ? "windows-x86_64" : "linux-x86_64";
  const tools = join(ndk ?? "", "toolchains/llvm/prebuilt", host), clang = join(tools, "bin", process.platform === "win32" ? "clang.exe" : "clang");
  if (ndk === undefined || !existsSync(clang)) throw new Error("c: the NDK of Android is not on this machine; install it with Android Studio or set ANDROID_NDK_HOME");
  const triple = `${arch === "x86_64" ? "x86_64" : "aarch64"}-linux-android`, place = join(tools, "sysroot/usr/lib", triple, String(OLDEST_ANDROID));
  const files = readdirSync(place).filter((name) => /^lib\w+\.so$/.test(name) && name !== "libstdc.so").map((name) => join(place, name));
  return {
    key: `android-${basename(ndk)}-${arch}`,
    clang: [clang, "-target", `${triple}${OLDEST_ANDROID}`],
    libraryOf: librariesOf(files, ["c", "m", "dl"].map((name) => join(place, `lib${name}.so`)), (file) => {
      const read = spawnSync(join(tools, "bin", process.platform === "win32" ? "llvm-nm.exe" : "llvm-nm"), ["-D", "--defined-only", "--format=just-symbols", file], { encoding: "utf8", maxBuffer: 1 << 26 });
      if (read.status !== 0) throw new Error(`c: the symbols of ${file} could not be read: ${read.stderr}`);
      return read.stdout.split("\n").map((line) => line.replace(/@.*/, ""));
    }),
  };
}

function parse(sdk: CSdk, platform: string, header: string): CIndex {
  const [clang = "clang", ...flags] = sdk.clang, include = `#include <${header}>`;
  const macros = spawnSync(clang, [...flags, "-x", "c", "-E", "-dM", "-"], { encoding: "utf8", input: `${include}\n`, maxBuffer: 1 << 28 });
  if (macros.status !== 0) {
    throw new Error(macros.stderr.includes(`'${header}' file not found`) ? `c:${header}: the SDK of ${platform} has no header of this name` : `c:${header}: clang could not read it: ${macros.stderr.slice(0, 2000)}`);
  }
  // A name that a header defines may be a number: each one becomes a member of an enumeration, and clang works out the ones that are.
  const numbers = [...macros.stdout.matchAll(/^#define ([A-Za-z_]\w*) ([^{};"#\n]+)$/gm)].map(([, name = ""]) => `enum { ${MACRO}${name} = (${name}) };`);
  const index: CIndex = { functions: {}, constants: {}, names: {}, enums: {} };
  readDeclarations({
    command: [...sdk.clang, "-x", "c", "-w", "-ferror-limit=0"], code: [include, ...numbers].join("\n"), kinds: READ,
    visit(node) { addDeclaration(index, node, platform === "android" ? 0 : 1); },
  });
  for (const [name, known] of Object.entries(index.functions)) {
    const library = sdk.libraryOf(known.symbol);
    if (library === undefined) delete index.functions[name];
    else if (library !== "") known.library = library;
  }
  return index;
}

/** `mark` is how many letters the system puts before the name of a symbol. */
function addDeclaration(index: CIndex, node: ClangNode, mark: number): void {
  if (node.kind === "EnumDecl") {
    let next = 0, least = 0;
    for (const one of node.inner ?? []) {
      if (one.kind !== "EnumConstantDecl" || one.name === undefined) continue;
      const isMacro = one.name.startsWith(MACRO), value = constantOf(one);
      if (value === undefined && isMacro) continue;
      next = value ?? next;
      least = Math.min(least, next);
      if (Number.isSafeInteger(next)) index.constants[isMacro ? one.name.slice(MACRO.length) : one.name] = next;
      next += 1;
    }
    if (node.name !== undefined) index.enums[node.name] = node.fixedUnderlyingType?.qualType ?? (least < 0 ? "int" : "unsigned int");
    return;
  }
  if (node.name === undefined || node.type === undefined) return;
  const type = node.type.qualType;
  if (node.kind === "TypedefDecl") { if (type !== node.name) index.names[node.name] = type; return; }
  const end = type.indexOf("("), given = (node.inner ?? []).filter((one) => one.kind === "ParmVarDecl");
  // `void (*(int))(int)` answers a function, and `int ()` does not say what it takes.
  if (node.variadic === true || end < 0 || /^\((?:[*^]|\))/.test(type.slice(end)) || node.inner?.some((one) => one.kind === "UnavailableAttr") === true) return;
  index.functions[node.name] = {
    symbol: (node.mangledName ?? node.name).slice(node.mangledName === undefined ? 0 : mark), answer: type.slice(0, end).trim(),
    params: given.map((one, at) => ({ name: one.name?.replace(/^_+/, "") || `value${at}`, type: one.type?.qualType ?? "" })),
  };
}
