import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readStylesheets } from "./entry.ts";

const folder = mkdtempSync(join(tmpdir(), "css-"));
// What the compiler says of a stylesheet, without the path of the folder of the test; empty when it takes it.
function said(css: string): string {
  writeFileSync(join(folder, "app.css"), css);
  try { readStylesheets(join(folder, "ui.tsx"), ["./app.css"], {}, folder); return ""; }
  catch (error) { return (error as Error).message.replaceAll(`${folder}/`, ""); }
}
const refused = (declaration: string): string => said(`.a { ${declaration} }`);

test("what the engine would take and do nothing with stops the compile, with the line and what to write", () => {
  expect(said(".a { color: red }\n.b {\n  word-spacing: 4px;\n}")).toContain("app.css:3: word-spacing: 4px");
  expect(refused("word-spacing: 4px")).toContain("margin");
  expect(refused("display: contents")).toContain("app.css:1: display: contents");
  expect(refused("display: table")).toBe("");
  expect(refused("background-attachment: fixed")).toContain("position: fixed");
  expect(refused("background: url(a.png) no-repeat fixed")).toContain("position: fixed");
  expect(refused("border-radius: 10px / 20px")).toContain("one radius per corner");
  expect(refused("border-radius: 8px/4px !important")).toContain("one radius per corner");
  expect(refused("border-top-left-radius: 10px 20px")).toContain("one radius per corner");
  expect(refused("animation-play-state: paused")).toContain("animation-play-state: paused");
  expect(refused("animation: fade 1s paused")).toContain("paused");
  expect(refused("animation: fade 1s, grow 2s")).toContain("one animation");
});

test("a property the engine does not read, and a value it does not know", () => {
  for (const name of ["float: left", "cursor: pointer", "direction: rtl", "columns: 2", "text-wrap: balance", "-webkit-mask: url(a.svg)", "writing-mode: vertical-rl"])
    expect(refused(name)).toContain(`app.css:1: ${name}`);
  expect(refused("float: left")).toContain("flex");
  // The limit of lines may be in another rule.
  expect(said(".a { display: -webkit-box; -webkit-box-orient: vertical }\n.b { -webkit-line-clamp: 2 }")).toBe("");
  for (const name of ["display: flexx", "position: middle", "justify-content: safe center", "align-items: last baseline", "text-transform: full-width", "font-variant: small-caps",
    "overflow: overlay", "-webkit-box-orient: vertical", "text-wrap-style: balance", "text-decoration: blink", "resize: both", "word-spacing: var(--space)", "filter: url(a.svg#f)"]) expect(refused(name)).toContain(`app.css:1: ${name.split(":")[0]}`);
});

test("the prefix of Safari and Chrome beside the property it stands for", () => {
  expect(said(".a { -webkit-appearance: none; appearance: none; -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px) }\n.n { appearance: textfield }")).toBe("");
  expect(refused("-webkit-appearance: none")).toContain("write `appearance`");
  // This one the parser reads under both names.
  expect(refused("-webkit-backdrop-filter: blur(4px)")).toBe("");
  // The one without the prefix is still checked.
  expect(refused("-webkit-mask: url(a.svg); mask: url(a.svg)")).toContain("app.css:1: mask: url(a.svg)");
});

test("overscroll-behavior is read, with the three words it has", () => {
  expect(said(".a { overscroll-behavior: contain } .b { overscroll-behavior: auto none } .c { overscroll-behavior-x: contain; overscroll-behavior-y: auto }")).toBe("");
  expect(refused("overscroll-behavior: stop")).toContain("auto, contain, none");
  expect(refused("overscroll-behavior-block: contain")).toContain("the engine does not read `overscroll-behavior-block`");
});

test("what already is what the engine does is taken", () => {
  expect(said(`
    .a { word-spacing: normal; background-attachment: scroll; float: none; resize: none; animation-play-state: running; filter: none; direction: inherit }
    .b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden }
    .c { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; -moz-appearance: none; appearance: none; user-select: none }
    .d { border-radius: 10px 20px / var(--none, 0) }
  `.replace("/ var(--none, 0) ", ""))).toBe("");
  expect(said(`
    :root { --gap: 4px; --url: url(a/b.png) }
    .e { display: grid; place-content: center; margin: var(--gap) auto; background: url(data:image/png;base64,AA==) no-repeat center / cover, linear-gradient(red, blue) }
    .g { aspect-ratio: 16 / 9; aspect-ratio: var(--r); border-style: inset; z-index: 1 }
    .f { justify-content: space-between; align-items: first baseline; overflow: hidden auto; text-decoration: underline dotted red; border-radius: calc(20px / 2) }
  `)).toBe("");
});

test("lines and blocks", () => {
  expect(said("/* two\n lines { float: left } */\n@media (min-width: 10px) {\n  .a {\n    color: red;\n    &:hover { float: left }\n  }\n}")).toContain("app.css:6: float: left");
  expect(said("@keyframes k { from { color: red } to { word-spacing: 2px } }")).toContain("word-spacing");
  expect(said("@supports (banana: 1) { .a { float: left } }\n@font-face { font-family: X; src: url(x.ttf); font-display: swap }")).toBe("");
  expect(said("@supports (display: flex) { .a { float: left } }")).toContain("float");
  expect(said(".a { content: \"} float: left {\" }")).toBe("");
  const two = said(".a { float: left }\n.b { cursor: pointer }");
  expect(two).toContain("app.css:1: float");
  expect(two).toContain("app.css:2: cursor");
});

test("an at-rule that would be left out", () => {
  expect(said("@import url(b.css);")).toContain("app.css:1: @import");
  expect(said("@container (min-width: 10px) { .a { color: red } }")).toContain("@media");
  expect(said("@property --x { syntax: '<length>'; inherits: false; initial-value: 1px }")).toContain("@property");
  expect(said("@charset \"utf-8\";\n@layer base, top;\n@layer base { .a { color: red } }")).toBe("");
});
