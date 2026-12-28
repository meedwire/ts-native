import { expect, test } from "bun:test";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import { distinctLocalsPass } from "./distinct-locals-pass.ts";

const name = (text: string): IRNode => ({ kind: "Identifier", name: text });
const alias = (text: string, of: string): TopLevelStmt => ({ kind: "decl", name: text, initializer: name(of) });

test("the same alias of two modules is declared once", () => {
  expect(distinctLocalsPass([alias("ok", "assert"), alias("ok", "assert")], [])).toEqual([alias("ok", "assert")]);
});
test("the same namespace import of two modules is declared once", () => {
  const space = (join: string): TopLevelStmt => ({ kind: "decl", name: "path", initializer: { kind: "ObjectLiteral", properties: [{ key: "join", value: name(join) }] } });
  expect(distinctLocalsPass([space("pathJoin"), space("pathJoin")], [])).toEqual([space("pathJoin")]);
  expect(() => distinctLocalsPass([space("pathJoin"), space("other")], [])).toThrow("mesmo nome: path");
});
test("two declarations of the top level with one name are an error", () => {
  expect(() => distinctLocalsPass([alias("ok", "assert"), alias("ok", "other")], [])).toThrow("mesmo nome: ok");
});

test("a call of the JSX runtime is a call of its function, also where a local has that name", () => {
  const call = (name: string): TopLevelStmt => ({ kind: "expr", ir: { kind: "Call", callee: { kind: "Identifier", name }, args: [] } });
  const made = (name: string, params: string[], body: TopLevelStmt[]): TopLevelStmt => ({ kind: "function", name, params, body });
  expect(distinctLocalsPass([made("jsx", [], []), alias("__ntsc_jsx_runtime_jsx", "jsx"), made("App", ["jsx"], [call("__ntsc_jsx_runtime_jsx"), call("jsx")])], []))
    .toEqual([made("jsx", [], []), made("App", ["jsx__local"], [call("jsx"), call("jsx__local")])]);
});
