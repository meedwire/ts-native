// Which sources weave the number-to-string conversion of doubles (32 KB): `sourceMayProduceDoubles`.
import { expect, test } from "bun:test";
import ts from "typescript";
import { sourceMayProduceDoubles } from "./index.ts";

const doubles = (text: string): boolean => sourceMayProduceDoubles(ts.createSourceFile("a.ts", text, ts.ScriptTarget.ESNext, true));

test("a division whose value may be written weaves it", () => {
  for (const text of ["show(a / b)", "x = (a / b)", "a /= 2", "const c = a / b === 1 ? a / b : 0", "f(a / b) === 1", "(c = a / b) === 1", "(a / b + 1) > 2", "a + b / 2 < c"]) {
    expect([text, doubles(text)]).toEqual([text, true]);
  }
});

test("a division that is only compared does not", () => {
  for (const text of ["1 / a === 1 / b", "(1 / a) < 0", "a !== 0 || 1 / a === 1 / b", "0 >= ((a / b))"]) expect([text, doubles(text)]).toEqual([text, false]);
});

test("what is inside a compared division counts", () => {
  for (const text of ["1.5 / a === b", "f(a / b) / c === 1", "a / Math.sqrt(b) > 1", "a / b === 0.5"]) expect([text, doubles(text)]).toEqual([text, true]);
});
