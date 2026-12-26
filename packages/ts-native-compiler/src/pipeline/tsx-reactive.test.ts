import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { componentCallOf, sourceFileHasComponents, sourceFileNeedsJsxReactive } from "./tsx.ts";

test("only declared component children are reactive, including named aliases", () => {
  const root = mkdtempSync(join(tmpdir(), "tsx-children-"));
  try {
    const pkg = join(root, "node_modules", "@sample", "elements");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({
      nativeCompiler: { jsxReactiveChildren: { "./base": ["Container"] } },
    }));
    function needsReactive(body: string): boolean {
      const source = 'import { Container as Box, Button } from "@sample/elements/base";\n' + body;
      return sourceFileNeedsJsxReactive(ts.createSourceFile(join(root, "app.tsx"), source, ts.ScriptTarget.Latest, true));
    }
    expect(needsReactive("<Box>{state.get()}</Box>")).toBe(true);
    expect(needsReactive("<Button>{state.get()}</Button>")).toBe(false);
    expect(needsReactive("<Box value={state.get()}>static</Box>")).toBe(false);
    expect(needsReactive("<Box>{() => state.get()}</Box>")).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a package that declares it receives the components of the files that use its runtime", () => {
  const root = mkdtempSync(join(tmpdir(), "tsx-components-"));
  try {
    const pkg = join(root, "node_modules", "@sample", "elements");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ nativeCompiler: { jsxComponentCall: { "./jsx-runtime": "component" } } }));
    const file = (source: string): ts.SourceFile => ts.createSourceFile(join(root, "app.tsx"), source, ts.ScriptTarget.Latest, true);
    expect(componentCallOf(file('import { jsx } from "@sample/elements/jsx-runtime";\n<Box />'))).toBe("component");
    expect(componentCallOf(file('import { jsx } from "@sample/elements/other";\n<Box />'))).toBeUndefined();
    expect(sourceFileHasComponents(file("<Box />"))).toBe(true);
    expect(sourceFileHasComponents(file("<div />"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
