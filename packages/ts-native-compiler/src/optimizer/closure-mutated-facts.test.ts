import { expect, test } from "bun:test";
import { resolve } from "node:path";
import ts from "typescript";
import { lowerStatement } from "../parser/lower.ts";
import { createNativeTsCompilerOptions } from "../pipeline/compiler-options.ts";
import { collectCapturedVars, createLoweringContext, lowerProgramSourceStatements } from "../pipeline/lowering.ts";
import { createWorkspaceAwareCompilerHost } from "../pipeline/workspace-modules.ts";
import { exactLiterals } from "./facts.ts";
import { optimizeProgram } from "./index.ts";

function prepare(entry: string, text?: string) {
  const compilerOptions = createNativeTsCompilerOptions();
  const host = createWorkspaceAwareCompilerHost({ compilerOptions, projectRoot: process.cwd() });
  if (text !== undefined) {
    const read = host.readFile;
    host.readFile = file => file === entry ? text : read(file);
  }
  const program = ts.createProgram([entry, resolve("packages/ts-native-types/index.d.ts")], compilerOptions, host);
  const source = program.getSourceFile(entry);
  if (!source) throw new Error("Missing fixture");
  const ctx = createLoweringContext(source);
  const checker = program.getTypeChecker();
  ctx.checkerByFile = new Map([[entry, checker]]);
  const orderedSources = [source];
  collectCapturedVars({ ctx, orderedSources, checker });
  const exactLiteralOf = exactLiterals(() => checker);
  const statements = lowerProgramSourceStatements({ ctx, orderedSources, importAliasSourceByFile: new Map(), lowerStatement });
  return { statements, exactLiteralOf, sourceFile: entry };
}

const fixture = prepare(resolve("fixtures/checks/language/optional_closure_call.ts"));
for (const optLevel of ["O0", "O1", "O2"] as const) {
  test(optLevel + " keeps both counter reads after the guarded optional calls", () => {
    const result = optimizeProgram({ ...fixture, optLevel });
    const log = result.statements.filter(s => s.kind === "expr").at(-1);
    expect(log).toMatchObject({ ir: { kind: "Call", args: [
      { kind: "StringLiteral", value: "OPTIONAL_CLOSURE" },
      { kind: "Identifier", name: "visits" },
      { kind: "Identifier", name: "evaluations" },
    ] } });
  });
}

test("guarded boolean can change across a call without disabling a shadowed constant", () => {
  const input = prepare(resolve("guarded-boolean.ts"), `
    let active = false;
    function change() { active = true; }
    function stable() { const active = false; return active; }
    if (active) throw new Error("unexpected");
    change();
    const observed = active;
  `);
  const { statements } = optimizeProgram({ ...input, optLevel: "O2" });
  expect(statements.find(s => s.kind === "function" && s.name === "stable")).toMatchObject({
    body: [{ kind: "decl" }, { kind: "return", value: { kind: "BooleanLiteral", value: false } }],
  });
  expect(statements.find(s => s.kind === "decl" && s.name === "observed")).toMatchObject({
    initializer: { kind: "Identifier", name: "active" },
  });
});

test("a number constant of another module is the number, and what that module changes is still read", () => {
  const input = prepare(resolve("fixtures/checks/language/imported_constants.ts"));
  const { statements } = optimizeProgram({ ...input, optLevel: "O2" });
  const after = JSON.stringify(statements.find(s => s.kind === "function" && s.name === "after"), (key, value) => key === "loc" ? undefined : value);
  expect(after).not.toContain("EIGHT");
  expect(after).not.toContain("LOW");
  expect(statements.find(s => s.kind === "decl" && s.name === "before")).toMatchObject({ initializer: { kind: "Identifier", name: "turns" } });
});
