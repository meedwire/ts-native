import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const PACKAGES = resolve(import.meta.dir, "../.."), ROOT = resolve(PACKAGES, "..");
const MAP = readFileSync(resolve(ROOT, "documentation/reference/TS_NATIVE_UI_MODULE_MAP.md"), "utf8");
/** Folders of `packages/`: a package may be published under a scope. */
const NAMES = ["", "-css", "-engine", "-gpu", "-app", "-react", "-react-native"].map((part) => `ts-native-ui${part}`);
// Reached by name and not by an import: package.json, the compiler, the system, the program that `ts-native-ui-app` writes.
const DOORS = /(^|\/)(index|jsx-runtime|memory-fault\.windows|live\/client)\.tsx?$|^generated\//;

const sourcesOf = (name: string): string[] =>
  [...new Bun.Glob("**/*.{ts,tsx,css}").scanSync(resolve(PACKAGES, name, "src"))].filter((file) => !/\.test\.tsx?$/.test(file) && !/generated\/font-atlas-/.test(file)).sort();
const sectionOf = (name: string): string => MAP.split(/^## /m).find((part) => part.startsWith("`" + name + "`")) ?? "";
const namesIn = (text: string): string[] => [...text.matchAll(/`([\w./-]+\.(?:tsx?|css|kt|swift|S))`/g)].map((found) => found[1] ?? "");

for (const name of NAMES) {
  test(`${name}: the map has every file, and only files that exist`, () => {
    const listed = new Set(namesIn(sectionOf(name).split("\n").filter((line) => line.startsWith("|")).map((line) => line.split("|")[1] ?? "").join("\n")));
    expect([...listed].sort()).toEqual(sourcesOf(name));
  });
}

test("every path of the map exists", () => {
  expect(namesIn(MAP).filter((path) => /^(packages|scripts)\//.test(path) && !existsSync(resolve(ROOT, path)))).toEqual([]);
});

test("somebody imports every file", () => {
  const used = new Set<string>();
  const files = ["packages/ts-native-ui*/{src,tools}/**/*.{ts,tsx}", "scripts/**/*.ts"].flatMap((glob) => [...new Bun.Glob(glob).scanSync(ROOT)]);
  for (const file of files) {
    if (file.includes("node_modules")) continue;
    const from = dirname(resolve(ROOT, file)), text = readFileSync(resolve(ROOT, file), "utf8");
    for (const found of text.matchAll(/(?:from|import|import\()\s*["']([^"']+)["']/g)) {
      const path = (found[1] ?? "").replace(/^@[^/]+\//, ""), [owner = "", ...rest] = path.split("/");
      if (path.startsWith(".") || NAMES.includes(owner)) used.add((path.startsWith(".") ? resolve(from, path) : resolve(PACKAGES, owner, "src", ...rest)).replace(/\.(tsx?|js)$/, ""));
    }
  }
  const alone: string[] = [];
  for (const name of NAMES) for (const file of sourcesOf(name)) {
    if (DOORS.test(file) || file.endsWith(".css")) continue;
    const path = resolve(PACKAGES, name, "src", file).replace(/\.tsx?$/, "");
    if (!used.has(path) && !used.has(path.replace(/\.(macos|ios|android|windows)$/, ""))) alone.push(`${name}/${file}`);
  }
  expect(alone).toEqual([]);
});
