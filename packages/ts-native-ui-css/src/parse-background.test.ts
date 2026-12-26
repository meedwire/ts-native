// The `background` shorthand: only color and image are drawn, the rest is skipped; order inside a rule is
// the CSS one (a longhand written after the shorthand wins, one written before it loses).
import { expect, test } from "bun:test";

// The CSS package pulls the `native:string` intrinsic module in; under Bun it is only a marker.
Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const { parse, parseDeclarationBlock } = await import("./index.ts");

function declarationsOf(source: string): string[] {
  const out: string[] = [];
  const sheet = parse(source);
  for (const rule of sheet.rules) {
    for (const declaration of parseDeclarationBlock(rule.body)) out.push(declaration.property + "=" + declaration.rawValue + (declaration.important ? "!" : ""));
  }
  return out;
}

test("a gradient plus a color: both longhands, the color under the image", () => {
  const out = declarationsOf(".a { background: linear-gradient(to right, red, blue) #00ff00 }");
  expect(out).toContain("background-color=#00ff00");
  expect(out).toContain("background-image=linear-gradient(to right, red, blue)");
});

test("a lone color resets the image; a lone gradient resets the color to transparent", () => {
  const color = declarationsOf(".a { background: #123456 }");
  expect(color).toContain("background-color=#123456");
  expect(color).toContain("background-image=none");
  const image = declarationsOf(".a { background: radial-gradient(circle, #fff, #000) }");
  expect(image).toContain("background-color=transparent");
  expect(image).toContain("background-image=radial-gradient(circle, #fff, #000)");
});

test("the shorthand gives every longhand, one value per layer", () => {
  const out = declarationsOf(".a { background: url(a.png) no-repeat center / cover, linear-gradient(red, blue) 0 0/10px 20px content-box fixed #abcdef }");
  expect(out).toContain("background-color=#abcdef");
  expect(out).toContain("background-image=url(a.png), linear-gradient(red, blue)");
  expect(out).toContain("background-position=center, 0 0");
  expect(out).toContain("background-size=cover, 10px 20px");
  expect(out).toContain("background-repeat=no-repeat, repeat");
  expect(out).toContain("background-origin=padding-box, content-box");
  expect(out).toContain("background-clip=border-box, content-box");
});

test("the bar between a place and a size, and the bars inside a function", () => {
  const out = declarationsOf(".a { background: url(b/a.png) calc(10px / 2) calc(8px / 2)/calc(9px / 3) auto }");
  expect(out).toContain("background-position=calc(10px / 2) calc(8px / 2)");
  expect(out).toContain("background-size=calc(9px / 3) auto");
});

test("rgba() and functions with spaces stay one token", () => {
  const out = declarationsOf(".a { background: rgba(0, 0, 0, 0.5) }");
  expect(out).toContain("background-color=rgba(0, 0, 0, 0.5)");
});

test("a longhand after the shorthand wins; one before it loses", () => {
  const after = declarationsOf(".a { background: red; background-color: blue }");
  expect(after.filter((d) => d.startsWith("background-color="))).toEqual(["background-color=blue"]);
  const before = declarationsOf(".a { background-color: blue; background: red }");
  expect(before.filter((d) => d.startsWith("background-color="))).toEqual(["background-color=blue", "background-color=red"]);
});

test("important on the shorthand is carried; an unimportant longhand after it does not win", () => {
  const out = declarationsOf(".a { background: red !important; background-color: blue }");
  expect(out).toContain("background-color=red!");
});

test("several layers keep the image list, the color comes from the last layer", () => {
  const out = declarationsOf(".a { background: linear-gradient(red, blue), url(b.png) #111111 }");
  expect(out).toContain("background-color=#111111");
  expect(out).toContain("background-image=linear-gradient(red, blue), url(b.png)");
});

test("a rule with no background shorthand derives nothing", () => {
  const out = declarationsOf(".a { color: red }");
  expect(out.some((d) => d.startsWith("background"))).toBe(false);
});

test("a general word stays the word of the shorthand: no longhand is made up", () => {
  for (const word of ["inherit", "UNSET", "initial", "revert", "revert-layer"]) expect(declarationsOf(`.a { background: ${word} }`)).toEqual(["background=" + word]);
});
