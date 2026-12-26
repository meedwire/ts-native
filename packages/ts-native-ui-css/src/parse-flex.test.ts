import { expect, test } from "bun:test";

Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const { parseDeclarationBlock, parseValue } = await import("./index.ts");

test("flex expands unitless zeros into grow and shrink factors", () => {
  const declarations = parseDeclarationBlock("flex: 0 0 auto");
  expect(declarations.map(d => [d.property, d.rawValue])).toEqual([
    ["flex", "0 0 auto"],
    ["flex-grow", "0"],
    ["flex-shrink", "0"],
    ["flex-basis", "auto"],
  ]);
});

test("flex distinguishes a second factor from an explicit or third-position basis", () => {
  expect(parseValue("flex", "1 0 0")).toMatchObject({
    kind: "list",
    items: [
      { kind: "number", value: 1 },
      { kind: "number", value: 0 },
      { kind: "length", value: 0, unit: "px" },
    ],
  });
  const pair = parseDeclarationBlock("flex: 0 0");
  expect(pair.find(d => d.property === "flex-basis")?.rawValue).toBe("0%");
  const explicit = parseDeclarationBlock("flex: 1 0px");
  expect(explicit.find(d => d.property === "flex-shrink")?.rawValue).toBe("1");
  expect(explicit.find(d => d.property === "flex-basis")?.rawValue).toBe("0px");
});
