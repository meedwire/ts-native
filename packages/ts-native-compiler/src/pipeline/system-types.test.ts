import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SystemModules } from "../features/contracts.ts";
import { systemTypes } from "./system-types.ts";

const place = mkdtempSync(join(tmpdir(), "ts-native-types-test-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));
const system: SystemModules = {
  scheme: "here", platforms: ["darwin"], extension: ".here",
  generate: ({ names, code, words, imported, path }) => ({ files: new Map([...names, ...code].map((name) => [path(name), `export declare const all: "${words === undefined ? [...imported ?? []].join() : "?"}";\n`])) }),
};
const missing: SystemModules = { scheme: "gone", platforms: ["android"], extension: ".gone", generate() { throw new Error("no SDK"); } };

test("the editor gets the modules that the project imports, and the names it asks of them", () => {
  writeFileSync(join(place, "a.ts"), 'import { A, B as C } from "here:one";\nimport { x } from "./b.ts";\nimport { E } from "./c.here";\n');
  expect(systemTypes([place], [system])).toContain('declare module "*/c.here" {');
  expect(systemTypes([place], [system])).toContain('declare module "here:one" {\nexport const all: "A,B,E";\n}\n');
});
test("a system that this machine does not have leaves the others", () => {
  writeFileSync(join(place, "b.ts"), 'import { D } from "gone:two";\nexport const x = 1;\n');
  const types = systemTypes([place], [system, missing]);
  expect(types).toContain('declare module "here:one"');
  expect(types).toContain("// gone: no SDK");
});
test("nothing of the system, nothing written", () => {
  expect(systemTypes([join(place, "b.ts")], [system])).toBeUndefined();
});
