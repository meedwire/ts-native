import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readEntry, readStylesheets, rootRedirect } from "./entry.ts";
import { fontDeclarations } from "./font-faces.ts";

const folder = mkdtempSync(join(tmpdir(), "entry-"));
function file(name: string, text: string): string { writeFileSync(join(folder, name), text); return join(folder, name); }

test("an entry is a component, pages, or a host of its own", () => {
  expect(readEntry("a.tsx", 'import "./a.css";\nexport default function App() { return <div />; }')).toEqual({ component: true, ownHost: false, cssSpecifiers: ["./a.css"] });
  expect(readEntry("a.tsx", 'import "./a.css";\nimport { x } from "./x";')).toEqual({ component: false, ownHost: false, cssSpecifiers: ["./a.css"] });
  expect(readEntry("a.tsx", "export function ntui_frame(): number { return 1; }").ownHost).toBe(true);
  expect(() => readEntry("a.tsx", 'import css from "./a.css";')).toThrow("with no name");
  expect(() => readEntry("a.tsx", "export const fonts = [];")).toThrow("@font-face");
});

test("fonts of the CSS", () => {
  const css = `/* @font-face { font-family: No; src: url(no.ttf) } */
    @font-face { font-family: "A B"; src: url('asset://f/a.ttf') format("truetype"); font-weight: 500 }
    @font-face { font-family: C; src: local(C), url(https://x.y/c.ttf), url(f/c}.ttf); font-style: italic; font-weight: bold }
    @font-face { font-family: "A B"; src: url("f/later.ttf"); font-weight: 500; }`.replace("c}.ttf", "c.ttf");
  expect(fontDeclarations(css)).toEqual([
    // Chrome takes a letter from the last rule of a face that has it: the two files are one font.
    { family: "A B", assetPath: "f/a.ttf + f/later.ttf", weight: 500, style: "normal", parts: [{ assetPath: "f/a.ttf" }, { assetPath: "f/later.ttf" }] },
    { family: "C", assetPath: "f/c.ttf", weight: 700, style: "italic" },
  ]);
});

test("stylesheets are read in order, and what is wrong in them is said", () => {
  const entry = file("ui.tsx", ""), read = (names: string[]) => readStylesheets(entry, names, {}, folder);
  file("one.css", ".a { color: red }");
  file("two.css", ".b { color: blue }");
  file("far.css", "@font-face { font-family: X; src: url(https://x.y/x.ttf) }");
  expect(read(["./one.css", "./two.css"]).css).toBe(".a { color: red }\n.b { color: blue }");
  expect(() => read(["./none.css"])).toThrow("stylesheet not found");
  expect(() => read(["./far.css"])).toThrow("@font-face needs a file");
});

test("the page of / can send to another one", () => {
  expect(rootRedirect(file("to.tsx", 'export const redirectTo = "/orders";'))).toBe("/orders");
  expect(rootRedirect(file("no.tsx", "export default function A() { return 1; }"))).toBeUndefined();
  expect(() => rootRedirect(file("bad.tsx", 'export let redirectTo = "/orders";'))).toThrow("redirectTo");
});
