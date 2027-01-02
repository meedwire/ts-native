import { expect, test } from "bun:test";
import { BUILTINS, ITERATOR_MAKERS } from "./builtins.ts";
import type { IRNode } from "../../ir/nodes.ts";

const value: IRNode = { kind: "Identifier", name: "value" };
const args = (count: number): IRNode[] => Array.from({ length: count }, () => ({ kind: "UndefinedLiteral" }));

test("every method of a built-in has a call, with one list of arguments too where it takes one", () => {
  for (const builtin of BUILTINS) {
    for (const method of builtin.methods) {
      const needs = builtin.needs !== undefined && Object.hasOwn(builtin.needs, method) ? builtin.needs[method] ?? 0 : 0;
      const counts = builtin.id === "number" && method === "toString" ? [1] : [needs];
      for (const count of counts) expect(builtin.call(method, value, args(count)), `${builtin.id}.${method}`).not.toBeNull();
    }
  }
});

test("every method is a member, or a type that asks for it would not take the value", () => {
  for (const builtin of BUILTINS) for (const method of builtin.methods) expect(builtin.members.has(method), `${builtin.id}.${method}`).toBe(true);
});

test("what gives an iterator of a Map or of a Set can be listed", () => {
  for (const id of ["map", "set"] as const) {
    const builtin = BUILTINS.find((one) => one.id === id);
    for (const method of ITERATOR_MAKERS) expect(builtin?.methods.has(method), `${id}.${method}`).toBe(true);
    expect(builtin?.listed?.(value).kind).toBe("Call");
  }
});
