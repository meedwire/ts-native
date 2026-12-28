import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const dir = mkdtempSync(join(tmpdir(), "regexp-properties-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function compile(body: string, diagnosticsOnly: boolean): { messages: string[]; assembly: string } {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\nimport "native:string";\nconst a: string = "a", b: string = "b";\n${body}\n`);
  const result = compileToAssembly({ entry, diagnosticsOnly });
  return { messages: result.diagnostics.map((one) => one.message), assembly: result.assembly };
}

const refused: [string, string][] = [
  ["console.log(/\\p{Script=Latin}/u.test(a));", "`\\p{Script=Latin}`"],
  ["console.log(/[a-z\\P{Alphabetic}]/u.test(a));", "`\\p{Alphabetic}`"],
  ["console.log(/\\p{Emoji}/iu.test(a));", "`\\p{Emoji}`"],
  ["console.log(new RegExp(\"^\\\\p{Lowercase}\", \"u\").test(a));", "`\\p{Lowercase}`"],
  ["console.log(/\\p{L}/v.test(a));", "com a flag `v`"],
];
for (const [body, message] of refused) test(`refused: ${body}`, () => expect(compile(body, true).messages.join("\n")).toContain(message));

test("accepted: a backslash before the p, and a pattern without the flag", () => {
  expect(compile("console.log(/\\\\p{2}/u.test(a), new RegExp(\"\\\\p{Emoji}\").test(a));", true).messages).toEqual([]);
});

test("the table goes only in a program that can have a property", () => {
  const has = (body: string): boolean => {
    const { messages, assembly } = compile(body, false);
    expect(messages).toEqual([]);
    return assembly.includes("UNICODE_PROPERTIES");
  };
  expect(has("console.log(/[a-z]\\\\p/u.test(a), new RegExp(a).test(b), new RegExp(a, \"gi\").test(b), new RegExp(\"a+\", \"u\").test(b), a.search(b));")).toBe(false);
  expect(has("console.log(/\\P{L}/u.test(a));")).toBe(true);
  expect(has("console.log(new RegExp(a, \"u\").test(b));")).toBe(true);
}, 120_000);
