/** What each module of Node gives and what `native:` gives of it: the names of the two, from the types and from Node itself. */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { compileToAssembly, createCompilerSession } from "../../packages/ts-native-compiler/src/index.ts";

const ROOT = join(import.meta.dir, "../.."), NAMES = join(import.meta.dir, "node-names.json");
export interface NodeNames { version: string; modules: Record<string, string[]> }
export interface ModuleSupport { name: string; native: string | null; has: string[]; lacks: string[]; own: string[] }
/** The one with another name here, and the ones that are an object more than a list of functions. */
const OTHER: Record<string, string> = { perf_hooks: "performance", string_decoder: "buffer", worker_threads: "threads" }, OBJECTS = new Set(["console", "process"]);
/** Another name of a module of the list. */
const SAME = new Set(["sys", "assert/strict", "path/posix", "path/win32", "constants"]);

/** Asks the Node of this machine and writes what it says: `--node`. */
export function askNode(): void {
  const script = `const modules = {}; for (const name of require("module").builtinModules) if (!name.startsWith("_")) modules[name] = Object.keys(require(name)).filter((one) => !one.startsWith("_") && one !== "default").sort(); console.log(JSON.stringify({ version: process.version, modules }));`;
  const said = spawnSync("node", ["--no-warnings", "-e", script], { encoding: "utf8" });
  if (said.status !== 0) throw new Error(said.stderr);
  const { version, modules } = JSON.parse(said.stdout) as NodeNames;
  writeFileSync(NAMES, `{ "version": ${JSON.stringify(version)}, "modules": {\n${Object.entries(modules).map(([name, all]) => `  ${JSON.stringify(name)}: ${JSON.stringify(all)}`).join(",\n")}\n} }\n`);
}
export const nodeNames = (): NodeNames => JSON.parse(readFileSync(NAMES, "utf8")) as NodeNames;

/** The values each `native:` module gives. */
export function nativeNames(): Map<string, string[]> {
  const program = ts.createProgram([join(ROOT, "packages/ts-native-types/index.d.ts")], { types: [], skipLibCheck: true }), checker = program.getTypeChecker(), out = new Map<string, string[]>();
  for (const module of checker.getAmbientModules()) {
    const name = /^"native:([\w/]+)"$/.exec(module.name)?.[1];
    if (name === undefined) continue;
    let given = checker.getExportsOfModule(module).filter((one) => ((one.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(one) : one).flags & ts.SymbolFlags.Value);
    const object = OBJECTS.has(name) ? given.find((one) => one.name === name) : undefined;
    if (object !== undefined) given = checker.getPropertiesOfType(checker.getTypeOfSymbolAtLocation(object, object.valueDeclaration!));
    out.set(name, given.map((one) => one.name).filter((one) => one !== "default" && !one.startsWith("_")).sort());
  }
  return out;
}

export function moduleSupport(): ModuleSupport[] {
  const native = nativeNames();
  return Object.entries(nodeNames().modules).filter(([name]) => !SAME.has(name)).map(([name, all]) => {
    const own = OTHER[name] ?? name, given = native.get(own);
    if (given === undefined) return { name, native: null, has: [], lacks: all, own: [] };
    return { name, native: own, has: all.filter((one) => given.includes(one)), lacks: all.filter((one) => !given.includes(one)), own: OTHER[name] === undefined || name === "perf_hooks" ? given.filter((one) => !all.includes(one)) : [] };
  });
}

/** The names the types give and the compiler refuses, as `module.name: what it says`. */
export function refusedNames(folder: string): string[] {
  mkdirSync(folder, { recursive: true });
  const session = createCompilerSession(), out: string[] = [];
  for (const { native, has } of moduleSupport()) {
    if (native === null || has.length === 0) continue;
    const file = join(folder, `${native.replace("/", "-")}.ts`), object = OBJECTS.has(native);
    writeFileSync(file, `${object ? `import { ${native} } from "native:${native}";` : has.map((name) => `import { ${name} } from "native:${native}";`).join(" ")}\nfunction use<T>(value: T): T { return value; }\n${has.map((name) => `use(${object ? `${native}.` : ""}${name});`).join("\n")}\n`);
    const { success, diagnostics } = compileToAssembly({ entry: file, diagnosticsOnly: true }, session);
    if (!success) out.push(...diagnostics.filter((one) => one.severity === "error").map((one) => `${native}: ${one.formatted}`));
  }
  return out;
}
