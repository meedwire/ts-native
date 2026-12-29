import { expect, test } from "bun:test";
import ts from "typescript";
import type { TopLevelStmt } from "../ir/nodes.ts";
import { distinctLocalsPass } from "../optimizer/distinct-locals-pass.ts";
import { waitingModuleStatements, type MadeBefore, type WaitingModule } from "./module-await.ts";
import { JSX_RUNTIME_JSX_NAME } from "./tsx.ts";

const source = ts.createSourceFile("main.tsx", "", ts.ScriptTarget.ESNext, true);
const jsx: TopLevelStmt = { kind: "function", name: "jsx", params: [], body: [] };
const alias = (): TopLevelStmt => ({ kind: "decl", name: JSX_RUNTIME_JSX_NAME, initializer: { kind: "Identifier", name: "jsx" } });
const page: TopLevelStmt = { kind: "decl", name: "page", initializer: { kind: "Call", callee: { kind: "Identifier", name: JSX_RUNTIME_JSX_NAME }, args: [] } };

// Two files with JSX, each with the same alias of its runtime, and one of them has an `await` outside of every function.
test("a module that waits has the JSX runtime of the other files", () => {
  const module: WaitingModule = { index: 0, awaits: true, after: [], late: new Set() }, before: MadeBefore = { classes: new Set(), functions: [], compiled: new Set() };
  const all = distinctLocalsPass([jsx, alias(), ...waitingModuleStatements(module, [alias(), page], before)], [source]);
  expect([...module.late]).toEqual(["page"]);
  expect(all.some((stmt) => stmt.kind === "decl" && stmt.name === JSX_RUNTIME_JSX_NAME)).toBe(false);
});
