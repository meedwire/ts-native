import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../index.ts";

/** The assembly of a program with these files, `entry.ts` first, from a folder of its own beside the fixtures. */
function assemblyOf(files: Record<string, string>): string {
  const folder = mkdtempSync(resolve("fixtures/checks/modules/.members-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), name === "entry.ts" ? `import { console } from "native:console";\n${text}` : text);
    const compiled = compileToAssembly({ entry: join(folder, "entry.ts"), arch: "arm64", platform: "darwin", format: "macho" });
    expect(compiled.success, compiled.diagnostics?.map((one) => one.message).join("\n")).toBe(true);
    return compiled.assembly;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
const functionsOf = (assembly: string): Set<string> => new Set(assembly.match(/^___ntsc_(?:fs|util|crypto|stream)_\w+(?=:)/gm));

test("a module object whose members are all named brings what the import by name does", () => {
  for (const [module, object, named] of [
    ["fs", "console.log(m.readFileSync('a', 'utf8'));", "console.log(readFileSync('a', 'utf8'));"],
    ["util", "console.log(m.promisify !== undefined);", "console.log(promisify !== undefined);"],
    ["crypto", "console.log(m.createHash('md5').update('a').digest('hex'));", "console.log(createHash('md5').update('a').digest('hex'));"],
  ] as const) {
    const member = /m\.(\w+)/.exec(object)?.[1] ?? "", byName = functionsOf(assemblyOf({ "entry.ts": `import { ${member} } from "native:${module}";\n${named}` }));
    expect(functionsOf(assemblyOf({ "entry.ts": `import m from "native:${module}";\n${object}` })), module).toEqual(byName);
    expect(functionsOf(assemblyOf({ "entry.ts": `import * as m from "native:${module}";\n${object}` })), module).toEqual(byName);
  }
}, 180_000);

test("the default object stays whole in every file when one of them hands it over or writes in it", () => {
  const reads = 'import fs from "native:fs";\nexport const text = (): string => fs.readFileSync("a", "utf8");';
  const other = (line: string): string => `import fs from "native:fs";\nimport { text } from "./reads.ts";\n${line}\nconsole.log(text());`;
  expect(assemblyOf({ "entry.ts": other("console.log(fs.existsSync('a'));"), "reads.ts": reads })).not.toContain("__ntsc_fs_createReadStream");
  for (const line of ["const has = (files: typeof fs): boolean => files.existsSync('a');\nconsole.log(has(fs));", "fs.existsSync = () => true;"]) {
    expect(assemblyOf({ "entry.ts": other(line), "reads.ts": reads }), line).toContain("__ntsc_fs_createReadStream");
  }
}, 180_000);

test("a module object that nobody reads is not made", () => {
  expect(assemblyOf({ "entry.ts": 'import util from "native:util";\nconsole.log("ok");' })).not.toContain("__ntsc_util_");
}, 60_000);
