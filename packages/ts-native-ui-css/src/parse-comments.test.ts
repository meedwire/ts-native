import { expect, test } from "bun:test";
import { parse, parseDeclarationBlock, parseDeclarationSet } from "./index.ts";

const names = (css: string): string[] => { const { declarations, authoredCount } = parseDeclarationSet(parse(css).rules[0]!.body); return declarations.slice(0, authoredCount).map((d) => `${d.property}: ${d.rawValue}`); };

test("a comment gives nothing, wherever it is", () => {
  expect(names("a /* , b { */ { /* 1; 2: 3 */ height: 1px; /* was: 4px;\n */ width: /* x */ 2px /* } */; }")).toEqual(["height: 1px", "width: 2px"]);
  expect(parse("/* a { } */ b { color: red } /* open").rules).toHaveLength(1);
  expect(parseDeclarationBlock("/* no: 1; */ height: 1px").map((d) => d.property)).toEqual(["height"]);
});
test("what is in a string is not a comment, and does not end a declaration", () => {
  expect(names(`a { background-image: url("data:image/png;base64,AA/*B=="); width: 2px }`)).toEqual([`background-image: url("data:image/png;base64,AA/*B==")`, "width: 2px"]);
});
