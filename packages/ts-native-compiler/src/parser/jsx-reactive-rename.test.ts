import { expect, test } from "bun:test";
import ts from "typescript";
import { createLoweringContext } from "../pipeline/lowering.ts";
import { lowerExpression } from "./lower.ts";

// Two modules with a top-level `chosen`: each one takes a new name, and what a JSX child reads from a signal has to take it too.
test("a JSX expression that reads a signal reads the renamed top-level binding", () => {
  const text = 'const view = <div>{"now " + chosen.get()}</div>;';
  const source = ts.createSourceFile("view.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const context = createLoweringContext(source);
  context.topLevelRenames = new Map([[`view.tsx:${text.indexOf("chosen")}`, "chosen__view"]]);
  const statement = source.statements[0] as ts.VariableStatement;
  lowerExpression(statement.declarationList.declarations[0]!.initializer!, context);
  const lowered = JSON.stringify(context.hoistedFunctions);
  expect(lowered).toContain('"name":"chosen__view"');
  expect(lowered).not.toContain('"name":"chosen"');
});
