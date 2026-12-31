import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const dir = mkdtempSync(join(tmpdir(), "string-unicode-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function compile(body: string, diagnosticsOnly: boolean): { messages: string[]; assembly: string } {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\nimport "native:string";\nconst a: string = "a", b: string = "b";\n${body}\n`);
  const result = compileToAssembly({ entry, diagnosticsOnly });
  return { messages: result.diagnostics.map((one) => one.message), assembly: result.assembly };
}

const refused: [string, string][] = [
  ["console.log(a.localeCompare(b, \"sv\"));", "`localeCompare` só tem a ordem comum do Unicode"],
  ["console.log(a.localeCompare(b, \"de-DE-u-co-phonebk\"));", "ordem comum do Unicode"],
  ["function f(locale: string): number { return a.localeCompare(b, locale); } console.log(f(\"pt-BR\"));", "ordem comum do Unicode"],
  ["console.log(a.localeCompare(b, [\"pt-BR\"]));", "ordem comum do Unicode"],
  ["console.log(a.localeCompare(b, \"pt-BR\", { ignorePunctuation: true }));", "a opção `ignorePunctuation` de `localeCompare` ainda não é suportada"],
  ["console.log(a.localeCompare(b, \"pt-BR\", { caseFirst: \"upper\" }));", "a opção `caseFirst`"],
  ["const options = { numeric: true }; console.log(a.localeCompare(b, \"pt-BR\", options));", "precisam estar escritas na chamada"],
  ["const numeric = a === b; console.log(a.localeCompare(b, \"pt-BR\", { numeric }));", "a opção `numeric`"],
];
refused.push(
  ["console.log(a.toLocaleLowerCase(\"tr\"));", "`toLocaleLowerCase` só tem as letras comuns do Unicode"],
  ["console.log(a.toLocaleUpperCase(\"lt\"));", "`toLocaleUpperCase` só tem as letras comuns do Unicode"],
  ["const language: string = b; console.log(a.toLocaleUpperCase(language));", "só se sabe em execução"],
  ["console.log(a.toLocaleLowerCase([\"az\", \"pt-BR\"]));", "as letras comuns do Unicode"],
);
for (const [body, message] of refused) test(`refused: ${body}`, () => expect(compile(body, true).messages.join("\n")).toContain(message));

const accepted = [
  "const language: \"pt-BR\" | undefined = a === b ? \"pt-BR\" : undefined; console.log(a.toLocaleLowerCase(), a.toLocaleUpperCase(\"en-GB\"), b.toLocaleLowerCase(language));",
  "const language: \"pt-BR\" | \"en-US\" = a === b ? \"pt-BR\" : \"en-US\"; console.log(a.localeCompare(b, language, { sensitivity: \"accent\", numeric: false }));",
  "const maybe: string | undefined = a === b ? undefined : a; console.log(maybe?.localeCompare(b), maybe?.normalize(), a.localeCompare(b, undefined, undefined));",
];
for (const body of accepted) test(`accepted: ${body}`, () => expect(compile(body, true).messages).toEqual([]));

/** Which of the tables a program has in it. */
function tables(body: string): string[] {
  const { messages, assembly } = compile(body, false);
  expect(messages).toEqual([]);
  return ["CASE_UPPER", "CASE_LOWER", "UNICODE_CANONICAL", "UNICODE_COMPAT", "COLLATION_WEIGHTS"].filter((name) => assembly.includes(name));
}
test("a program has only the tables it uses", () => {
  expect(tables("console.log(a.slice(1), a.split(b).length, a.trim());")).toEqual([]);
  expect(tables("console.log(a.toUpperCase());")).toEqual(["CASE_UPPER"]);
  expect(tables("console.log(a.toLocaleLowerCase(\"pt-BR\"));")).toEqual(["CASE_LOWER"]);
  expect(tables("console.log(a.normalize(), a.normalize(\"NFD\"));")).toEqual(["UNICODE_CANONICAL"]);
  expect(tables("console.log(a.normalize(\"NFKD\"));")).toEqual(["UNICODE_CANONICAL", "UNICODE_COMPAT"]);
  expect(tables("console.log(a.localeCompare(b));")).toEqual(["UNICODE_CANONICAL", "COLLATION_WEIGHTS"]);
}, 120_000);

test("a method that is not called leaves nothing in the program", () => {
  const plain = compile("console.log(a.slice(0, 1) + b);", false).assembly;
  for (const name of ["codePointAt", "isWellFormed", "__ntsc_string_concat_list", "__ntsc_array_join"]) expect(plain).not.toContain(name);
  expect(compile("console.log(a.codePointAt(0) ?? 0);", false).assembly).toContain("__ntsc_string_code_point_at_api");
  expect(compile("console.log(a.isWellFormed());", false).assembly).toContain("__ntsc_string_is_well_formed_api");
  const spread = compile("console.log(a.concat(...a.split(b)));", false);
  expect(spread.messages).toEqual([]);
  expect(spread.assembly).toContain("__ntsc_string_concat_list");
}, 120_000);
