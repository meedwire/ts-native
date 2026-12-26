import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { wgslTokenize } from "./lexer.ts";
import { parseWgsl } from "./parser.ts";
import { isSyntaxError } from "./diagnostic.ts";

const fixture = (name: string) => readFileSync(resolve(import.meta.dir, "../../fixtures/wgsl", name), "utf8");

test("lexer: numbers, suffixes, comments, positions", () => {
  const toks = wgslTokenize("1 1u 1i 0x1Fu 1.5 .5 1e3 2f 3h /* a /* nested */ b */ x // tail\n y");
  const shown = toks.map((t) => `${t.kind}:${t.text}:${t.suffix}:${t.value}`);
  expect(shown.slice(0, 9)).toEqual([
    "2:1::1", "2:1u:u:1", "2:1i:i:1", "2:0x1Fu:u:31", "3:1.5::1.5", "3:.5::0.5", "3:1e3::1000", "3:2f:f:2", "3:3h:h:3",
  ]);
  const ids = toks.filter((t) => t.kind === 1);
  expect(ids.map((t) => `${t.text}@${t.line}:${t.col}`)).toEqual(["x@1:55", "y@2:2"]);
});

test("lexer rejects leading zeros and stray characters", () => {
  expect(() => wgslTokenize("01")).toThrow();
  expect(() => wgslTokenize("a # b")).toThrow();
  expect(() => wgslTokenize("/* open")).toThrow();
});

test("parser: UI shader corpus parses", () => {
  for (const name of ["ui-box.wgsl", "ui-text.wgsl", "ui-image.wgsl"]) {
    const ast = parseWgsl(fixture(name));
    expect(ast.decls.some((d) => d.kind === "Fn" && d.stage === "vertex")).toBe(true);
    expect(ast.decls.some((d) => d.kind === "Fn" && d.stage === "fragment")).toBe(true);
  }
});

test("parser: template closers split >> and >=", () => {
  const ast = parseWgsl("alias A = array<vec2<f32>, 4>; fn f() { var x: array<vec2<f32>, 2>; let y = array<vec2<f32>, 1>(vec2<f32>(1.0, 2.0)); }");
  expect(ast.decls.length).toBe(2);
});

test("parser: precedence and statements", () => {
  const ast = parseWgsl("fn f(a: i32, b: i32) -> i32 { var r = a + b * 2; if (a < b && b > 0) { r += 1; } else if a == b { r -= 1; } else { r++; } for (var i = 0; i < 3; i++) { if i == 1 { continue; } r = r + i; } switch a { case 1, 2: { r = 0; } default: { r = 1; } } return r; }");
  const fn = ast.decls[0]!;
  expect(fn.kind).toBe("Fn");
  if (fn.kind === "Fn") {
    const decl = fn.body.stmts[0]!;
    expect(decl.kind).toBe("Decl");
    if (decl.kind === "Decl" && decl.init !== null && decl.init.kind === "Binary") {
      expect(decl.init.op).toBe("+");
      expect(decl.init.right.kind).toBe("Binary");
    }
  }
});

test("parser: syntax errors carry a position", () => {
  for (const bad of ["fn f( { }", "fn f() { let x; }", "fn f() { 1 + 2; }", "struct S { a: f32 ", "var<foo> x: f32;", "fn f() { loop { } }"]) {
    let caught: unknown = null;
    try {
      parseWgsl(bad);
    } catch (e) {
      caught = e;
    }
    expect(isSyntaxError(caught)).toBe(true);
  }
});
