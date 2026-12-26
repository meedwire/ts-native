import { expect, test } from "bun:test";
import ts from "typescript";
import { collectNativeFfiBindingsFromSources } from "./bindings.ts";

function collect(declaration: string) {
  const source = ts.createSourceFile("indirect.ts", `import { foreign } from "native:ffi";\n${declaration}`, ts.ScriptTarget.Latest, true);
  const checker = ts.createProgram([], {}).getTypeChecker();
  return collectNativeFfiBindingsFromSources([source], checker);
}

test("indirect binding separates the address from the native signature", () => {
  const result = collect("const invoke = foreign.indirect<(value: f64) => i32>();");
  expect(result.errors).toEqual([]);
  const binding = result.functionBindings.get("invoke")!;
  expect(binding.ffi.kind).toBe("indirect");
  expect(binding.ffi.paramTypes.map((type) => type.kind)).toEqual(["pointer", "f64"]);
  expect(binding.ffi.returnType.kind).toBe("integer");
});

test("indirect binding rejects runtime factories and missing signatures", () => {
  for (const declaration of [
    "let invoke = foreign.indirect<() => i32>();",
    "const invoke = foreign.indirect();",
    "const invoke = foreign.indirect<() => i32>(123);",
    "const invoke = foreign.indirect<(value: {}) => i32>();",
  ]) {
    const result = collect(declaration);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.functionBindings.size).toBe(0);
  }
});
