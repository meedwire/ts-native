// calc()/min()/max()/clamp()/round()/abs() (CSS Values 4): compile once at parse, fold when absolute, evaluate at layout.
import { expect, test } from "bun:test";

// The CSS package pulls the `native:string` intrinsic module in; under Bun it is only a marker.
Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const { evaluateMathValue, extendCustomEnv, parse, parseDeclarationBlock, parseValue, resolveVarText } = await import("./index.ts");

function lengthOf(property: string, text: string): { unit: string; value: number } | undefined {
  const parsed = parseValue(property, text);
  if (parsed.kind !== "length") return undefined;
  return { unit: parsed.unit, value: parsed.value };
}

function evaluate(text: string, basis: number): number {
  const parsed = parseValue("width", text);
  if (parsed.kind !== "length" || parsed.unit !== "calc") throw new Error("not deferred: " + text);
  return evaluateMathValue(parsed.value, basis, 20, 16, 400, 300, 10, 24, 11);
}

test("all-absolute math folds to px at parse time", () => {
  expect(lengthOf("width", "calc(10px + 20px * 2)")).toEqual({ unit: "px", value: 50 });
  expect(lengthOf("width", "calc(1in - 6px)")).toEqual({ unit: "px", value: 90 });
  expect(lengthOf("width", "min(10px, 20px)")).toEqual({ unit: "px", value: 10 });
  expect(lengthOf("width", "CALC( 2 * ( 3px + 1px ) )")).toEqual({ unit: "px", value: 8 });
});

test("relative operands are deferred and evaluated against the context", () => {
  expect(evaluate("calc(100% - 40px)", 400)).toBe(360);
  expect(evaluate("calc((100% - 40px) / 2 + 10px)", 400)).toBe(190);
  expect(evaluate("calc(2em + 10px)", 400)).toBe(50);
  expect(evaluate("calc(50vw - 20px)", 400)).toBe(180);
  expect(evaluate("calc(2lh - 1ch)", 400)).toBe(38);
  expect(evaluate("clamp(100px, 10%, 300px)", 400)).toBe(100);
  expect(evaluate("clamp(100px, 90%, 300px)", 400)).toBe(300);
  expect(evaluate("min(50%, 150px)", 400)).toBe(150);
  expect(evaluate("max(10%, 100px)", 400)).toBe(100);
  expect(evaluate("min(10vmin, 10vmax)", 400)).toBe(30);
});

test("round() goes to a multiple of its step, and abs() drops the sign", () => {
  const rounded = ["round(45px, 10px)", "round(-45px, 10px)", "round(up, 41px, 10px)", "round(down, -41px, 10px)", "round(to-zero, -49px, 10px)", "round(40px, -10px)", "round(7px, 0px)", "abs(3px - 10px)"];
  expect(rounded.map((text) => lengthOf("width", text)?.value)).toEqual([50, -40, 50, -50, -40, 40, 0, 7]);
  expect(evaluate("round(up, 33%, 1em)", 400)).toBe(140);
  expect(evaluate("abs(10% - 50px)", 400)).toBe(10);
  expect(parseValue("order", "round(2.5)")).toEqual({ kind: "number", value: 3, numberValue: 3 });
  for (const text of ["round(47px)", "round(47px, 10)", "round(sideways, 47px, 10px)", "round(up 47px, 10px)", "abs(1px, 2px)"]) expect(lengthOf("width", text)).toBeUndefined();
});

test("functions of numbers are worked out when the sheet is read, and ex follows the font", () => {
  expect(["calc(sqrt(16) * 2px)", "calc(pow(2, 5) * 1px)", "calc(sin(90deg) * 10px)", "calc(cos(0) * 10px)", "calc(tan(0.125turn) * 10px)"].map((text) => Math.round(lengthOf("width", text)?.value ?? NaN))).toEqual([8, 32, 10, 10, 10]);
  expect(lengthOf("width", "20ex")).toEqual({ unit: "ex", value: 20 });
  expect(evaluate("calc(10ex + 4px)", 400)).toBe(114);
  for (const text of ["calc(sqrt(4px) * 1px)", "calc(sin(1px) * 1px)", "calc(pow(2) * 1px)", "calc(sqrt(-1) * 1px)"]) expect(lengthOf("width", text)).toBeUndefined();
});

test("number-typed results feed number properties", () => {
  expect(parseValue("opacity", "calc(1 / 4)")).toEqual({ kind: "number", value: 0.25, numberValue: 0.25 });
});

test("invalid math drops the declaration and the previous one stays", () => {
  const sheet = parse("a { width: 100px; width: calc(1px+2px); height: calc(1px * 2px); margin: min(1px 2px) }");
  const seen: string[] = [];
  for (const rule of sheet.rules) for (const declaration of parseDeclarationBlock(rule.body)) seen.push(declaration.property + "=" + declaration.rawValue);
  expect(seen).toEqual(["width=100px"]);
});

test("math inside shorthand lists", () => {
  const sheet = parse("a { margin: calc(1px + 2px) 4px }");
  const declaration = parseDeclarationBlock(sheet.rules[0]?.body ?? "")[0];
  expect(declaration?.value.kind).toBe("list");
});

test("inset expands to top/right/bottom/left and !important is kept per longhand", () => {
  const sheet = parse("a { inset: 1px 2px; left: 9px; } b { inset: 3px !important }");
  const seen: string[] = [];
  for (const rule of sheet.rules) for (const declaration of parseDeclarationBlock(rule.body)) seen.push(declaration.property + "=" + declaration.rawValue + (declaration.important ? "!" : ""));
  expect(seen).toEqual(["top=1px", "right=2px", "bottom=1px", "left=2px", "left=9px", "top=3px!", "right=3px!", "bottom=3px!", "left=3px!"]);
});

test("aspect-ratio parses <ratio> and auto, and drops the invalid", () => {
  expect(parseValue("aspect-ratio", "16 / 9")).toEqual({ kind: "number", value: 16 / 9, numberValue: 16 / 9 });
  expect(parseValue("aspect-ratio", "2")).toEqual({ kind: "number", value: 2, numberValue: 2 });
  expect(parseValue("aspect-ratio", "auto 4/2")).toEqual({ kind: "number", value: 2, numberValue: 2 });
  expect(parseValue("aspect-ratio", "auto")).toEqual({ kind: "keyword", value: "auto" });
  const sheet = parse("a { aspect-ratio: 2; aspect-ratio: banana }");
  expect(parseDeclarationBlock(sheet.rules[0]?.body ?? "").length).toBe(1);
});

test("custom properties stay raw and case-sensitive; var() declarations stay pending", () => {
  const sheet = parse("a { --Gap: 10px; margin: var(--Gap) 4px; width: var(--w, 5px) !important }");
  const seen: string[] = [];
  for (const rule of sheet.rules) for (const declaration of parseDeclarationBlock(rule.body)) seen.push(declaration.property + "=" + declaration.rawValue + (declaration.important ? "!" : ""));
  expect(seen).toEqual(["--Gap=10px", "margin=var(--Gap) 4px", "width=var(--w, 5px)!"]);
});

test("var() substitution, fallback, cycle and inheritance", () => {
  const root = extendCustomEnv(0, ["--a", "--b", "--c", "--d"], ["10px", "var(--a)", "var(--d)", "var(--c)"]);
  expect(resolveVarText("calc(var(--a) + 2px)", root)).toBe("calc(10px + 2px)");
  expect(resolveVarText("var(--b)", root)).toBe("10px");
  expect(resolveVarText("var(--c, 3px)", root)).toBe("3px");
  expect(resolveVarText("var(--c)", root)).toBeUndefined();
  expect(resolveVarText("var(--missing)", root)).toBeUndefined();
  expect(resolveVarText("var(--missing, var(--a))", root)).toBe("10px");
  const child = extendCustomEnv(root, ["--a"], ["99px"]);
  expect(resolveVarText("var(--a) var(--b)", child)).toBe("99px 10px");
  expect(extendCustomEnv(0, ["--a"], ["10px"])).toBe(extendCustomEnv(0, ["--a"], ["10px"]));
});

test("env() is what the system says, or the fallback for what it does not", () => {
  expect(resolveVarText("calc(ENV(safe-area-inset-top, 12px) + 4px)", 0)).toBe("calc(0px + 4px)");
  expect(resolveVarText("env( keyboard-inset-height )", 0)).toBe("0px");
  expect(resolveVarText("env(safe-area-inset-width, 3px) env(titlebar-area-x, env(safe-area-inset-left))", 0)).toBe("3px 0px");
  expect(resolveVarText("env(titlebar-area-x)", 0)).toBeUndefined();
  expect(resolveVarText("my-env(1)", 0)).toBe("my-env(1)");
});

test("declaration blocks parse a substituted declaration (important kept)", () => {
  const declarations = parseDeclarationBlock("margin: 1px 2px !important");
  const seen: string[] = [];
  for (const declaration of declarations) seen.push(declaration.property + "=" + declaration.rawValue + (declaration.important ? "!" : ""));
  expect(seen).toEqual(["margin=1px 2px!"]);
});
