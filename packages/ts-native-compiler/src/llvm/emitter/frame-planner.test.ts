/**
 * Frame planner: a direct call to a declared function costs one slot per PARAMETER of the callee
 * (the emitter fills omitted ones with undefined), not only one per argument.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { expect, test } from "bun:test";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import { estimateFunctionLocalSlotBudget } from "./frame-planner.ts";

function call(callee: string, argCount: number): IRNode {
  const args: IRNode[] = [];
  for (let index = 0; index < argCount; index++) args.push({ kind: "Literal", value: index });
  return { kind: "Call", callee: { kind: "Identifier", name: callee }, args };
}

function body(calls: number, callee: string, argCount: number): TopLevelStmt[] {
  const statements: TopLevelStmt[] = [];
  for (let index = 0; index < calls; index++) statements.push({ kind: "expr", ir: call(callee, argCount) });
  return statements;
}

test("direct call counts the callee's parameters, not only the arguments", () => {
  const withoutArity = estimateFunctionLocalSlotBudget(body(40, "jsx", 2), null);
  const withArity = estimateFunctionLocalSlotBudget(body(40, "jsx", 2), null, (name) => (name === "jsx" ? 6 : 0));
  // A name that is no declared function holds a value: one more, for the method it may be.
  expect(withoutArity).toBe(40 * 4);
  expect(withArity).toBe(40 * 7);
});

test("more arguments than parameters keep the argument count", () => {
  expect(estimateFunctionLocalSlotBudget(body(3, "f", 5), null, () => 2)).toBe(3 * 6);
});

test("a method call keeps the function, its `this` and its environment", () => {
  const p: IRNode = { kind: "Identifier", name: "p" };
  const see: IRNode = { kind: "Call", callee: { kind: "MemberAccess", object: p, property: "see" }, args: [{ kind: "Literal", value: 1 }], thisArg: p };
  expect(estimateFunctionLocalSlotBudget([{ kind: "expr", ir: see }], null)).toBe(4);
});

test("`p.n++` keeps the receiver, the key, the old value and the result", () => {
  const step: IRNode = { kind: "PostfixIncDec", op: "inc", target: { kind: "MemberAccess", object: { kind: "Identifier", name: "p" }, property: "n" } };
  expect(estimateFunctionLocalSlotBudget([{ kind: "expr", ir: step }], null)).toBe(4);
});
