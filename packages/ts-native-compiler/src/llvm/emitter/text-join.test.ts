// See `./README.md` for maintenance contracts and parity rules.
import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { scratchFolder } from "../../pipeline/cache-root.ts";

setDefaultTimeout(180_000);

function assembly(body: string, arch: "arm64" | "x86_64"): string {
  const folder = scratchFolder("text-join"), entry = join(folder, "entry.ts");
  try {
    writeFileSync(entry, `import "native:string";\nimport { console } from "native:console";\nfunction two(a: string, b: string, n: number): string { ${body} }\nconsole.log(two("a", "b", 3));\n`);
    const built = compileToAssembly({ entry, arch, optLevel: "O1" });
    const lines = (typeof built === "string" ? built : built.assembly).split("\n");
    // Only the function written here: the runtime woven into the program has sums of its own.
    const start = lines.findIndex((line) => /^\S*two\S*:$/.test(line.trim()));
    const end = lines.findIndex((line, index) => index > start && /^\s*(\.globl|\.type)\b/.test(line));
    expect(start).toBeGreaterThan(-1);
    return lines.slice(start, end).join("\n");
  } finally { rmSync(folder, { recursive: true, force: true }); }
}
const calls = (text: string, symbol: string): number => text.split("\n").filter((line) => new RegExp(`\\b(bl|call|callq)\\s+_?${symbol}(@PLT)?$`).test(line.trim())).length;

test("a sum of five texts makes one text, and a sum of two stays the plain one", () => {
  for (const arch of ["arm64", "x86_64"] as const) {
    expect(calls(assembly(`return a + "/" + b + "?" + a;`, arch), "ntsc_text_join")).toBe(1);
    expect(assembly("return a + b;", arch)).not.toContain("ntsc_text_join");
  }
});

test("a template of one value and one literal is one sum, without the empty piece before it", () => {
  const text = assembly("return `${a}px`;", "arm64");
  expect(text).not.toContain("ntsc_text_join");
  expect(calls(text, "ntsc_strcat")).toBe(1);
});
