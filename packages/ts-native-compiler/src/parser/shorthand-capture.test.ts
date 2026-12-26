import { expect, test } from "bun:test";
import ts from "typescript";
import { collectCapturedVars, createLoweringContext } from "../pipeline/lowering.ts";
import { lowerExpression, ntscDeclarationKey } from "./lower.ts";

test("shorthand object property captures its lexical value binding", () => {
  const source = ts.createSourceFile(
    "shorthand-capture.ts",
    "function evaluate() { const body = { length: 7 }; return () => ({ body }); }",
    ts.ScriptTarget.Latest,
    true,
  );
  const program = ts.createProgram({
    rootNames: [source.fileName],
    options: { strict: true },
    host: {
      ...ts.createCompilerHost({ strict: true }),
      fileExists: (path) => path === source.fileName || ts.sys.fileExists(path),
      readFile: (path) => path === source.fileName ? source.text : ts.sys.readFile(path),
      getSourceFile: (path, languageVersion) => path === source.fileName
        ? source
        : ts.createCompilerHost({ strict: true }).getSourceFile(path, languageVersion),
    },
  });
  const checker = program.getTypeChecker();
  const context = createLoweringContext(source);
  collectCapturedVars({ ctx: context, orderedSources: [source], checker });

  let binding: ts.Identifier | undefined;
  let shorthand: ts.ShorthandPropertyAssignment | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "body") binding = node.name;
    if (ts.isShorthandPropertyAssignment(node)) shorthand = node;
    ts.forEachChild(node, visit);
  };
  visit(source);
  expect(binding).toBeDefined();
  expect(shorthand).toBeDefined();
  expect(context.state.capturedVars.has(ntscDeclarationKey(binding!))).toBe(true);

  context.lexical = {
    scopes: [{ bindings: new Map<string, string | null>([["body", "0"]]), record: { kind: "Identifier", name: "_env_local_0" }, owner: 1 }],
    functionId: 1,
    closureEnv: null,
  };
  const lowered = lowerExpression(shorthand!.parent as ts.ObjectLiteralExpression, context);
  expect(lowered).toMatchObject({
    kind: "ObjectLiteral",
    properties: [{ key: "body", value: {
      kind: "MemberAccess",
      object: { kind: "Identifier", name: "_env_local_0" },
      property: "0",
    } }],
  });
});
