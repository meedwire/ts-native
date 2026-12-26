import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { platformModuleSuffixes, createNativeTsCompilerOptions, resolveModuleVariants } from "./compiler-options.ts";
import { resolveCompilerModule } from "./workspace-modules.ts";

test("platform files precede generic fallback with iOS simulator fallback and workspace exports", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-platform-modules-"));
  try {
    for (const suffix of ["", ".macos", ".android", ".ios", ".windows"]) {
      writeFileSync(join(dir, `copy${suffix}.ts`), "export const value = 1;");
    }
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "platform-probe", exports: "./copy.ts" }));
    for (const [platform, suffix] of [["darwin", ".macos"], ["android", ".android"], ["ios", ".ios"], ["ios-simulator", ".ios"], ["windows", ".windows"], ["linux", ""]]) {
      for (const moduleName of ["./copy", "./copy.ts", "platform-probe", "workspace-alias"]) {
        const resolved = resolveCompilerModule({ moduleName, containingFile: join(dir, "entry.ts"), compilerOptions: createNativeTsCompilerOptions({ moduleSuffixes: platformModuleSuffixes(platform) }), resolutionHost: ts.sys, projectRoot: dir, workspaceByName: new Map([["platform-probe", dir], ["workspace-alias", dir]]) });
        expect(resolved?.resolvedFileName).toBe(join(dir, `copy${suffix}.ts`));
      }
    }
    writeFileSync(join(dir, "copy.ios-simulator.ts"), "export const value = 2;");
    const simulatorResolved = resolveCompilerModule({ moduleName: "./copy", containingFile: join(dir, "entry.ts"), compilerOptions: createNativeTsCompilerOptions({ moduleSuffixes: platformModuleSuffixes("ios-simulator") }), resolutionHost: ts.sys, projectRoot: dir });
    expect(simulatorResolved?.resolvedFileName).toBe(join(dir, "copy.ios-simulator.ts"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("variants precede platform files, which precede the generic file", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-variant-modules-"));
  try {
    for (const suffix of ["", ".android", ".alt", ".other"]) writeFileSync(join(dir, `copy${suffix}.ts`), "export const value = 1;");
    const resolve = (platform: string, variants: string[]) =>
      resolveCompilerModule({
        moduleName: "./copy",
        containingFile: join(dir, "entry.ts"),
        compilerOptions: createNativeTsCompilerOptions({ moduleSuffixes: platformModuleSuffixes(platform, variants) }),
        resolutionHost: ts.sys,
        projectRoot: dir,
      })?.resolvedFileName;
    expect(resolve("android", [])).toBe(join(dir, "copy.android.ts"));
    expect(resolve("android", ["alt"])).toBe(join(dir, "copy.alt.ts"));
    expect(resolve("android", ["missing", "other", "alt"])).toBe(join(dir, "copy.other.ts"));
    expect(resolve("linux", ["alt"])).toBe(join(dir, "copy.alt.ts"));
    expect(resolve("linux", [])).toBe(join(dir, "copy.ts"));
    expect(platformModuleSuffixes("darwin", ["a"])).toEqual([".a", ".macos", ""]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("module variants come from the options and NTSC_VARIANTS, validated and without repeats", () => {
  const saved = process.env.NTSC_VARIANTS;
  try {
    process.env.NTSC_VARIANTS = "beta, alpha ,beta";
    expect(resolveModuleVariants(["alpha", "gamma"])).toEqual(["alpha", "gamma", "beta"]);
    process.env.NTSC_VARIANTS = "Bad_Name";
    expect(() => resolveModuleVariants(undefined)).toThrow("variante invalida");
    delete process.env.NTSC_VARIANTS;
    expect(resolveModuleVariants(undefined)).toEqual([]);
  } finally {
    if (saved === undefined) delete process.env.NTSC_VARIANTS;
    else process.env.NTSC_VARIANTS = saved;
  }
});
