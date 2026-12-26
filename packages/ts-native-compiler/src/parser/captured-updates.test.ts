import { expect, test } from "bun:test";
import ts from "typescript";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { lowerExpression } from "./lower.ts";
import { collectCapturedVars, createLoweringContext } from "../pipeline/lowering.ts";
import { ntscDeclarationKey } from "./lower.ts";
import { compileToAssembly } from "../index.ts";

test("prefix/postfix captured identifier updates use the same binding as reads", () => {
  const source = ts.createSourceFile("capture.ts", "value++; ++value; value--; --value;", ts.ScriptTarget.Latest, true);
  for (const currentEnvName of ["_localEnv", null]) {
    const context = createLoweringContext(source);
    // `value` lives at slot 2 of a record: this function's own (`_localEnv`), or
    // the enclosing function's, reached through this closure's `_env`.
    const scope = { bindings: new Map<string, string | null>([["value", "2"]]), record: { kind: "Identifier" as const, name: "_localEnv" }, owner: 1 };
    context.lexical = currentEnvName === "_localEnv"
      ? { scopes: [scope], functionId: 1, closureEnv: null }
      : { scopes: [scope], functionId: 2, closureEnv: { kind: "Identifier", name: "_env" } };
    for (const statement of source.statements) {
      if (!ts.isExpressionStatement(statement)) throw new Error("invalid update fixture");
      const update = lowerExpression(statement.expression, context);
      if (update.kind !== "PrefixIncDec" && update.kind !== "PostfixIncDec") throw new Error("expected update IR");
      expect(update.target).toMatchObject({ kind: "MemberAccess", property: "2", computed: false,
        object: { kind: "Identifier", name: currentEnvName === "_localEnv" ? "_localEnv" : "_env" } });
    }
  }
  const context = createLoweringContext(source);
  const statement = source.statements[0];
  if (!statement || !ts.isExpressionStatement(statement)) throw new Error("invalid update fixture");
  expect(lowerExpression(statement.expression, context)).toMatchObject({ kind: "PostfixIncDec",
    target: { kind: "Identifier", name: "value" } });
});

const architectures: ("arm64" | "x86_64")[] = ["arm64", "x86_64"];
test("capture prepass uses the checker's lexical binding under a shadowed loop", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-capture-shadow-"));
  try {
    const entry = join(directory, "shadow.ts");
    writeFileSync(entry, `function topLevel() {}
    function run() {
      let count = 0;
      for (let i = 0; i < 3; i++) count++;
      const nested = () => { for (let i = 0; i < 1; i++) {} };
      let captured = 4;
      const update = () => captured++;
      nested(); update(); topLevel();
    }
    run();`);
    const program = ts.createProgram([entry], { target: ts.ScriptTarget.ESNext, strict: true });
    const source = program.getSourceFile(entry);
    if (!source) throw new Error("missing shadow source");
    const context = createLoweringContext(source);
    collectCapturedVars({ ctx: context, orderedSources: [source], checker: program.getTypeChecker() });
    const declarations: ts.Identifier[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declarations.push(node.name);
      ts.forEachChild(node, visit);
    };
    visit(source);
    const loopIndices = declarations.filter((node) => node.text === "i");
    expect(loopIndices).toHaveLength(2);
    for (const index of loopIndices) expect(context.state.capturedVars.has(ntscDeclarationKey(index))).toBe(false);
    const captured = declarations.find((node) => node.text === "captured");
    if (!captured) throw new Error("missing captured binding");
    expect(context.state.capturedVars.has(ntscDeclarationKey(captured))).toBe(true);
    const topLevel = source.statements.find((node): node is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(node) && node.name?.text === "topLevel");
    if (!topLevel?.name) throw new Error("missing top-level function binding");
    expect(context.state.capturedVars.has(ntscDeclarationKey(topLevel.name))).toBe(false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
for (const arch of architectures) {
  test.skipIf(process.platform !== "darwin")(`${arch} captured updates preserve prefix/postfix results and outer state`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-captured-updates-"));
    try {
      const result = compileToAssembly({ entry: resolve("fixtures/checks/native-http/http1_handler_capture.ts"),
        arch, platform: "darwin", format: "macho" });
      expect(result.success, JSON.stringify(result.diagnostics)).toBe(true);
      const closureBodies = [...result.assembly.matchAll(/__anon_arrow_\d+:([\s\S]*?)(?=\.globl |$)/g)];
      expect(closureBodies).toHaveLength(2);
      for (const closure of closureBodies) {
        expect(closure[1]).not.toMatch(/\b(?:bl|call)\s+_ntsc_(?:get_property|set_property|alloc_heap|alloc_raw)\b/);
        expect(closure[1]).toContain(".L_num_add_fast_");
      }
      const assembly = join(directory, "capture.s");
      const executable = join(directory, "capture");
      writeFileSync(assembly, result.assembly);
      const linked = spawnSync("clang", ["-arch", arch, assembly, "-o", executable], { encoding: "utf8", timeout: 30000 });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 10000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe("HTTP_HANDLER_CAPTURE_PASS");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
