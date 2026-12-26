/**
 * Shared TypeScript compiler options for the native compiler pipeline.
 */
import ts from "typescript";

export function createNativeTsCompilerOptions(
  overrides: ts.CompilerOptions = {},
): ts.CompilerOptions {
  return {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    // ES2023 is what Node 22 implements (Array.prototype.at/findLast, Object.hasOwn, Error cause).
    lib: ["lib.es2023.d.ts", "lib.esnext.disposable.d.ts"],
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    // A lib é sempre a embutida no typescript que o compilador carrega. Ligado (padrão no
    // TS 5.x), cada `/// <reference lib>` procurava `@typescript/lib-*` subindo todos os
    // node_modules a partir do diretório atual: ~7.800 statSync por compilação, e uma lib
    // que dependia de onde o CLI foi chamado. O TS 6 já desliga por padrão.
    libReplacement: false,
    ...overrides,
  };
}

/**
 * Select variant and platform modules before generic files; simulator shares the iOS fallback.
 * A variant is a compile-time choice that is not a platform (`--variant=<name>` or
 * `NTSC_VARIANTS=<a,b>`): `x.<name>.ts` wins over `x.<platform>.ts`, which wins over `x.ts`.
 */
export function platformModuleSuffixes(platform?: string, variants: readonly string[] = []): string[] {
  const chosen = variants.map((name) => `.${name}`);
  if (platform === "ios-simulator") return [...chosen, ".ios-simulator", ".ios", ""];
  if (platform === "darwin") return [...chosen, ".macos", ""];
  return platform ? [...chosen, `.${platform}`, ""] : [...chosen, ""];
}

const VARIANT_NAME = /^[a-z][a-z0-9-]*$/;

/** Variants from the options plus `NTSC_VARIANTS` (comma separated), without repeats, in order. */
export function resolveModuleVariants(fromOptions: readonly string[] | undefined): string[] {
  const names = [...(fromOptions ?? []), ...(process.env.NTSC_VARIANTS ?? "").split(",")]
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  const out: string[] = [];
  for (const name of names) {
    if (!VARIANT_NAME.test(name)) throw new Error(`[compile] variante invalida '${name}': use letras minusculas, digitos e hifen`);
    if (!out.includes(name)) out.push(name);
  }
  return out;
}
