/** `--module=<Name>`: what a library exports, as a module of Swift or an object of Kotlin with the types that the program wrote. */
import type ts from "typescript";
import type { TopLevelStmt } from "../../ir/nodes.ts";
import type { FeatureModule } from "../contracts.ts";
import { collectNativeAbiAnnotations } from "../ffi/abi-annotation.ts";
import { writeBridge } from "./bridge.ts";
import { readExports, type ProgramExports } from "./read.ts";

export { buildKotlin } from "./kotlin.ts";
export { buildSwift } from "./swift.ts";
export type { ProgramExports } from "./read.ts";

/** What is wrong with the name, if anything is. */
export function moduleNameError(name: string, platform: string, isShared: boolean): string | undefined {
  if (platform !== "darwin" && platform !== "ios" && platform !== "ios-simulator" && platform !== "android") return `--module is for Swift and Kotlin, and this program is for ${platform}`;
  if (!isShared) return "--module needs --artifact=shared: a program that runs by itself is called by nobody";
  if (platform === "android") return /^([a-z_]\w*\.)*[A-Z]\w*$/.test(name) ? undefined : `--module=${name} is not the name of an object of Kotlin, like com.example.Total`;
  return /^[A-Z]\w*$/.test(name) ? undefined : `--module=${name} is not the name of a module of Swift, like Total`;
}

/** The exports of the entry, and the module of the program that calls each of them. `written` are the files made for this program. */
export function exportsOf(params: { program: ts.Program; entry: string; written: readonly string[]; module: string; platform: string }): { exports: ProgramExports; bridge: string | undefined } {
  const { program, entry } = params, source = program.getSourceFile(entry);
  if (source === undefined) return { exports: { functions: [], missing: [], c: [] }, bridge: undefined };
  const own = [source, ...params.written.flatMap((path) => program.getSourceFile(path) ?? [])];
  const exports = readExports(program, source, own, collectNativeAbiAnnotations(program, own).cFunctionKeys);
  return { exports, bridge: exports.functions.length === 0 ? undefined : writeBridge(entry, exports.functions, params.platform === "android" ? params.module : undefined) };
}

/** Nothing of a program imports it: `--module` asks for it, and what it adds is a module of the program, made before any pass. */
export const exportsFeature: FeatureModule<null, null> = {
  id: "exports",
  collectBindings: () => null,
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest: () => null,
  runtimeModules: () => [],
  transformStatements: (params): TopLevelStmt[] => params.statements,
  extendSkipNames(): void {},
};
