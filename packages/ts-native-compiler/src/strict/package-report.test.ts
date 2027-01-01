import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { compileToAssembly, type CompilerDiagnostic } from "../index.ts";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "package-report-")));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function project(name: string, files: Record<string, string>): (entry: string) => CompilerDiagnostic[] {
  const root = join(dir, name);
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return (entry) => compileToAssembly({ entry: join(root, entry), diagnosticsOnly: true }).diagnostics
    .map((one) => ({ ...one, message: one.message.replaceAll(`${root}/`, ""), file: one.file?.replace(`${root}/`, "") }));
}

const CODES = `// @ts-nocheck
import { createHash } from "node:crypto";
import { twice } from "helper";
/** @type {Object.<string, *>} */
const scope = globalThis;
/** @param {string} text */
export const first = (text) => text[0];
/** @param {string} text */
export const second = (text) => text[1];
/** @param {{ size: number }} box */
export const seal = (box) => Object.defineProperty(box, "size", { get: () => twice(2) });
export const hash = createHash;
export const encoder = scope.TextEncoder;
`;
const INSTALLED = {
  "node_modules/codes/package.json": `{ "name": "codes", "type": "module", "types": "./index.d.ts", "main": "./index.js", "repository": { "type": "git", "url": "git+https://example.com/some/codes.git" } }`,
  "node_modules/codes/index.d.ts": "export declare const first: (text: string) => string;\n",
  "node_modules/codes/index.js": CODES,
  "node_modules/helper/package.json": `{ "name": "helper", "main": "./index.js" }`,
  "node_modules/helper/index.js": "exports.twice = function (value) { return value * 2; };\n",
  "main.ts": `import { first } from "codes";\nexport const a = first("abc");\n`,
};

test("a package in JavaScript says each thing that keeps it out, where it is, and how to fork it", () => {
  const found = project("installed", { "package.json": `{ "name": "app" }`, ...INSTALLED })("main.ts");
  const warnings = found.filter((one) => one.severity === "warning"), errors = found.filter((one) => one.severity === "error");
  const at = (text: string): string | undefined => {
    const one = warnings.find((warning) => warning.message.includes(text));
    return one && `${one.file}:${one.line}:${one.character}`;
  };
  expect(at("@ts-nocheck")).toBe("node_modules/codes/index.js:1:1");
  expect(at(`"node:crypto" é do Node; use native:crypto`)).toBe("node_modules/codes/index.js:2:28");
  expect(at("`any` no JSDoc")).toBe("node_modules/codes/index.js:4:28");
  expect(at("acesso indexado/dinâmico em string é proibido")).toBe("node_modules/codes/index.js:7:32");
  expect(warnings.find((one) => one.message.includes("acesso indexado/dinâmico em string"))?.message).toContain("(2 lugares)");
  expect(at("Object.defineProperty com `get` não é suportado")).toBe("node_modules/codes/index.js:11:30");
  expect(at("CommonJS")).toBe("node_modules/helper/index.js:1:1");
  // The TypeScript checker sees the JavaScript too, once `@ts-nocheck` is out of the way.
  expect(at("implicitly has an 'any' type")).toBe("node_modules/helper/index.js:1:27");

  expect(errors.length).toBe(1);
  const error = errors[0]?.message ?? "";
  expect(error).toStartWith(`[module] o pacote "codes" só tem declarações de tipo para o compilador (node_modules/codes/index.d.ts)`);
  expect(error).toContain("em 2 arquivo(s) (inclui helper)");
  expect(error).toContain(`"workspaces": ["packages/*"]`);
  expect(error).toContain("packages/codes/package.json");
  expect(error).toContain("https://example.com/some/codes");
});

test("every package that does not compile is reported at once", () => {
  const found = project("two", { "package.json": `{ "name": "app", "workspaces": ["libs/*"] }`, ...INSTALLED, "main.ts": `import { first } from "codes";\nimport { twice } from "helper";\nexport const a = first("a"), b = twice(1);\n` })("main.ts");
  const errors = found.filter((one) => one.severity === "error").map((one) => one.message);
  expect(errors.map((one) => /o pacote "(\w+)"/.exec(one)?.[1])).toEqual(["codes", "helper"]);
  // The project already has its folder of packages.
  expect(errors[0]).toContain("libs/codes/package.json");
  expect(errors[0]).not.toContain(`"workspaces":`);
});

test("the fork in the project takes the place of the installed package", () => {
  const found = project("forked", {
    "package.json": `{ "name": "app", "workspaces": ["packages/*"] }`,
    ...INSTALLED,
    "packages/codes/package.json": `{ "name": "codes", "type": "module", "exports": { ".": "./src/index.ts" } }`,
    "packages/codes/src/index.ts": `import "native:string";\nexport const first = (text: string): string => text.charAt(0);\n`,
  })("main.ts");
  expect(found).toEqual([]);
});

test("a package that ships TypeScript the compiler refuses is told to be forked too", () => {
  const found = project("typescript", {
    "package.json": `{ "name": "app" }`,
    "node_modules/written/package.json": `{ "name": "written", "type": "module", "main": "./index.ts" }`,
    "node_modules/written/index.ts": "export const first = (text: string): string => text[0];\n",
    "main.ts": `import { first } from "written";\nexport const a = first("abc");\n`,
  })("main.ts");
  expect(found.some((one) => one.message.includes("acesso indexado/dinâmico em string"))).toBe(true);
  expect(found.at(-1)?.message).toContain("packages/written/package.json");
});

test("a CommonJS package that reads its own `module.exports` gets the same message, and does not stop the compiler", () => {
  const found = project("common", {
    "package.json": `{ "name": "app" }`,
    "node_modules/paths/package.json": `{ "name": "paths", "main": "./index.js", "types": "./index.d.ts" }`,
    "node_modules/paths/index.d.ts": "export declare const split: (text: string) => string[];\n",
    "node_modules/paths/index.js": `module.exports = { split: function (text) { return text.split("."); } };\nmodule.exports.also = module.exports.split;\n`,
    "main.ts": `import { split } from "paths";\nexport const a = split("a.b");\n`,
  })("main.ts").filter((one) => one.severity === "error").map((one) => one.message);
  expect(found.length).toBe(1);
  expect(found[0]).toStartWith(`[module] o pacote "paths" só tem declarações de tipo para o compilador`);
  expect(found[0]).toContain("fork");
});
