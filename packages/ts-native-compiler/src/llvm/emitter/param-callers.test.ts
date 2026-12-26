// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import type { IRCall, IRFunctionDeclaration, IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { collectParamCallers, keepsParamShape } from "./param-callers.ts";

const call = (name: string, arg: IRNode): IRCall => ({ kind: "Call", callee: { kind: "Identifier", name }, args: [arg] });
const statement = (ir: IRNode): TopLevelStmt => ({ kind: "expr", ir });
const fn = (name: string, body: TopLevelStmt[] = []): IRFunctionDeclaration => ({ kind: "function", name, params: ["p"], body });
const shape: IRNode = { kind: "ObjectLiteral", properties: [] };

test("a parameter keeps a shape only after every call of the function showed it", () => {
  const first = call("read", shape), second = call("read", shape);
  const callers = collectParamCallers([statement(first)], [fn("read"), fn("later", [statement(second)])]);
  callers.waiting.get("read")?.delete(first);
  expect(keepsParamShape(callers, "read", 0)).toBe(false);
  callers.waiting.get("read")?.delete(second);
  expect(keepsParamShape(callers, "read", 0)).toBe(true);
  callers.unshaped.set("read", new Set([0]));
  expect(keepsParamShape(callers, "read", 0)).toBe(false);
});

test("a function taken as a value keeps none", () => {
  const callers = collectParamCallers([statement(call("run", { kind: "Identifier", name: "read" }))], [fn("read"), fn("run")]);
  expect(keepsParamShape(callers, "read", 0)).toBe(false);
});
