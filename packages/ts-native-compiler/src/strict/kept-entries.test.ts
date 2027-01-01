import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "kept-entries-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// A type of any program: the compiler knows none by name.
const BOX = `
/** @entries use \`get(chave)\` */
interface Box { get length(): number; get(key: string): string }
class Kept implements Box { private one = "1"; get length(): number { return 1; } get(key: string): string { return this.one + key; } }
const box: Box = new Kept();
class Plain { a = 1; }
const plain = new Plain();
`;
function said(body: string): string {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\nimport "native:string";\n${BOX}\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message).join("\n");
}

const refused = [
  "box.theme = 'x';", "box['theme'] = 'x';", "console.log(box.theme);", "console.log(box['theme']);", "const k: string = 'a'; console.log(box[k]);", "delete box.theme;",
  "for (const k in box) console.log(k);", "console.log(Object.keys(box).length);", "console.log('theme' in box);", "const copy = { ...box }; console.log(typeof copy);",
];
for (const body of refused) test(`refused: ${body}`, () => {
  const all = said(body);
  expect(all).toContain("guarda não são campos dele; use `get(chave)`");
  // What is said of a field that is not declared sends the program to another way out.
  expect(all).not.toContain("Map");
});
test("its own members, and a class without the tag", () => {
  expect(said("console.log(box['length'], box.get('a'), 'a' in plain, Object.keys(plain).length); for (const k in plain) console.log(k);")).toBe("");
});
