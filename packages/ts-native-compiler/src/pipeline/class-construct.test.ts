import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

function constructs(text: string): boolean {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-class-construct-")), entry = join(directory, "entry.ts");
  try {
    writeFileSync(entry, text);
    const made = compileToAssembly({ entry });
    expect(made.success, JSON.stringify(made.diagnostics)).toBe(true);
    return made.assembly.includes("__class_construct_");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
const POINT = `import { console } from "native:console";\nclass Point { x: number; constructor(x: number) { this.x = x; } }\n`;

test("a program that builds only what it names keeps no way to build a class from a value", () => {
  expect(constructs(`${POINT}console.log(new Point(1).x, new Uint8Array(2).length, new Float32Array([1])[0]);\n`)).toBe(false);
}, 120_000);
test("a class that comes from a value keeps it", () => {
  expect(constructs(`${POINT}const kinds: { Kind: new (x: number) => Point } = { Kind: Point };\nconsole.log(new kinds.Kind(1).x);\n`)).toBe(true);
}, 120_000);
