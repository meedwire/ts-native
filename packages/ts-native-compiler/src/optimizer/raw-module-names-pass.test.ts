import { expect, test } from "bun:test";
import type { IRNode, TopLevelStmt } from "../ir/nodes.ts";
import { rawModuleNamesPass } from "./raw-module-names-pass.ts";

const name = (text: string): IRNode => ({ kind: "Identifier", name: text });
const number = (value: number): IRNode => ({ kind: "Literal", value });
const raw = (text: string, initializer: IRNode): TopLevelStmt => ({ kind: "decl", name: text, initializer, rawLane: true });
const read = (text: string): TopLevelStmt => ({ kind: "expr", ir: name(text) });

test("outside, a constant of a raw module is its number", () => {
  const size = raw("SIZE", number(24)), next = raw("NEXT", { kind: "Binary", op: "add", left: name("SIZE"), right: number(8) });
  expect(rawModuleNamesPass([size, next, read("NEXT")])).toEqual([size, next, { kind: "expr", ir: number(32) }]);
});
test("outside, a variable of a raw module does not compile", () => {
  const count = raw("count", number(0));
  const more: TopLevelStmt = { kind: "expr", ir: { kind: "PostfixIncDec", op: "inc", target: name("count") }, rawLane: true };
  expect(() => rawModuleNamesPass([count, more, read("count")])).toThrow("'count' é uma variável de um módulo \"use raw\"");
});
test("what a call gives is left for the pass that knows it", () => {
  const lib = raw("lib", { kind: "Call", callee: name("open"), args: [] });
  expect(rawModuleNamesPass([lib, read("lib")])).toEqual([lib, read("lib")]);
});

const plain = (text: string, initializer: IRNode): TopLevelStmt => ({ kind: "decl", name: text, initializer });
const readRaw = (ir: IRNode): TopLevelStmt => ({ kind: "expr", ir, rawLane: true });
test("in a raw module, a constant of another one is its number", () => {
  const size = plain("SIZE", number(24)), less: TopLevelStmt = plain("LESS", { kind: "Unary", op: "neg", operand: name("SIZE") });
  expect(rawModuleNamesPass([size, less, readRaw(name("LESS")), read("SIZE")])).toEqual([size, less, readRaw(number(-24)), read("SIZE")]);
});
test("in a raw module, a variable of another one does not compile", () => {
  const more: TopLevelStmt = { kind: "expr", ir: { kind: "PostfixIncDec", op: "inc", target: name("count") } };
  expect(() => rawModuleNamesPass([plain("count", number(0)), more, readRaw(name("count"))])).toThrow("dentro de um módulo \"use raw\" só se lê");
  expect(() => rawModuleNamesPass([plain("half", number(0.5)), readRaw(name("half"))])).toThrow("'half'");
});
test("in a raw module, what a call gives is left for the pass that knows it", () => {
  const lib = plain("lib", { kind: "Call", callee: name("open"), args: [] });
  expect(rawModuleNamesPass([lib, readRaw(name("lib"))])).toEqual([lib, readRaw(name("lib"))]);
});

const makes = (text: string, rawLane?: true, rawAbi?: "c" | "value"): TopLevelStmt => ({ kind: "function", name: text, params: [], body: [], rawLane, rawAbi });
const calls = (text: string, rawLane?: true): TopLevelStmt => ({ kind: "expr", ir: { kind: "Call", callee: name(text), args: [] }, rawLane });
test("a function is not called from the other side", () => {
  expect(() => rawModuleNamesPass([makes("sum"), calls("sum", true)])).toThrow("'sum' é uma função de um módulo comum");
  expect(() => rawModuleNamesPass([makes("sum", true), calls("sum")])).toThrow("'sum' é uma função de um módulo \"use raw\"");
  expect(() => rawModuleNamesPass([makes("sum", true, "value"), calls("sum")])).toThrow("'sum' é uma função de um módulo \"use raw\"");
  const same = [makes("sum", true), calls("sum", true), makes("other"), calls("other"), makes("entry", true, "c"), calls("entry")];
  expect(rawModuleNamesPass(same)).toEqual(same);
});
