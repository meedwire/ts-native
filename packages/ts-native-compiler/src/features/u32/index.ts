/** Explicit u32 arithmetic; all operations lower inline and have no runtime module. */
import ts from "typescript";
import { resolveNativeSingletonPass } from "../../optimizer/resolve-singleton-pass.ts";
import { NATIVE_TS_MEM_INTRINSICS, NATIVE_TS_U32_INTRINSICS } from "../ts/catalog.ts";
import type { FeatureModule } from "../contracts.ts";

const U32_METHOD_TO_INTRINSIC: Record<string, string> = {
  from: NATIVE_TS_U32_INTRINSICS.from,
  to: NATIVE_TS_U32_INTRINSICS.to,
  load8: NATIVE_TS_MEM_INTRINSICS.readU8Native,
  load16: NATIVE_TS_MEM_INTRINSICS.readU16Native,
  load: NATIVE_TS_MEM_INTRINSICS.readU32Native,
  store8: NATIVE_TS_MEM_INTRINSICS.writeU8Native,
  store16: NATIVE_TS_MEM_INTRINSICS.writeU16Native,
  store: NATIVE_TS_MEM_INTRINSICS.writeU32Native,
  add: NATIVE_TS_U32_INTRINSICS.add,
  sub: NATIVE_TS_U32_INTRINSICS.sub,
  mul: NATIVE_TS_U32_INTRINSICS.mul,
  and: NATIVE_TS_U32_INTRINSICS.and,
  or: NATIVE_TS_U32_INTRINSICS.or,
  xor: NATIVE_TS_U32_INTRINSICS.xor,
  shl: NATIVE_TS_U32_INTRINSICS.shl,
  ushr: NATIVE_TS_U32_INTRINSICS.ushr,
  eq: NATIVE_TS_U32_INTRINSICS.eq,
  lt: NATIVE_TS_U32_INTRINSICS.lt,
  le: NATIVE_TS_U32_INTRINSICS.le,
  gt: NATIVE_TS_U32_INTRINSICS.gt,
  ge: NATIVE_TS_U32_INTRINSICS.ge,
};

interface NativeU32Bindings {
  names: Set<string>;
}

type NativeU32Capabilities = Record<string, never>;

export const nativeU32Feature: FeatureModule<NativeU32Bindings, NativeU32Capabilities> = {
  id: "native:u32",
  importsLoweredBySymbol: ["u32"],
  collectBindings(program: ts.Program): NativeU32Bindings {
    const names = new Set<string>();
    for (const source of program.getSourceFiles()) {
      if (source.isDeclarationFile) continue;
      for (const stmt of source.statements) {
        if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) ||
          stmt.moduleSpecifier.text !== "native:u32") continue;
        const named = stmt.importClause?.namedBindings;
        if (!named || !ts.isNamedImports(named)) continue;
        for (const entry of named.elements) {
          if ((entry.propertyName?.text ?? entry.name.text) === "u32") names.add(entry.name.text);
        }
      }
    }
    return { names };
  },
  collectRuntimeCapabilities(): void {},
  runtimeCapabilitiesFromManifest(): NativeU32Capabilities { return {}; },
  runtimeModules(): [] { return []; },
  transformStatements(params) {
    return resolveNativeSingletonPass({ statements: params.statements, checker: params.checker, checkerByFile: params.checkerByFile,
      orderedSources: params.orderedSources, moduleName: "native:u32", bindingName: "u32",
      methods: U32_METHOD_TO_INTRINSIC });
  },
  extendSkipNames(namesToSkip, bindings): void {
    for (const name of bindings.names) namesToSkip.add(name);
  },
};
