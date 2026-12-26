// KNOWN_ISSUES §255: unit-only (no native program is compiled). Runtime sources of a woven
// feature call a string method on the `any` return of a `native:*` helper; the dispatcher
// must be woven for that, and only for that.
import { expect, test } from "bun:test";
import ts from "typescript";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNativeTsCompilerOptions } from "../../pipeline/compiler-options.ts";
import { usesDynamicStringMethodsInRuntime } from "./resolve-pass.ts";

function usesDynamic(runtimeSource: string, withChecker = true): boolean {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-dyn-string-"));
  try {
    const file = join(directory, "runtime.ts");
    writeFileSync(file, runtimeSource);
    const program = ts.createProgram([file], createNativeTsCompilerOptions());
    const source = program.getSourceFile(file)!;
    const checkerByFile = withChecker ? new Map([[file, program.getTypeChecker()]]) : undefined;
    return usesDynamicStringMethodsInRuntime({ orderedSources: [source], checkerByFile });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("string method on the any return of a native:* helper turns the dispatcher on", () => {
  expect(usesDynamic('import { helper } from "native:errors";\nexport const a = helper(1).replace("type ", "");')).toBe(true);
});

test("typed string receivers and non-string methods do not turn it on", () => {
  expect(usesDynamic('export const a = "type x".replace("type ", "");')).toBe(false);
  expect(usesDynamic('import { helper } from "native:errors";\nexport const a = helper(1).push(2);')).toBe(false);
  expect(usesDynamic('export function f(s: string) { return s.trim(); }')).toBe(false);
});

test("a source without its owning checker is skipped", () => {
  expect(usesDynamic('import { helper } from "native:errors";\nexport const a = helper(1).replace("a", "b");', false)).toBe(false);
});
