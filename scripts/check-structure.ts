#!/usr/bin/env bun
// The place of each thing in the repository: `documentation/governance/STANDARDS.md`. `check:ai` runs it.
import { existsSync, readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { commandOf, repositoryFiles, testFiles } from "./lib/test-files.ts";

const ROOT = resolve(import.meta.dir, "..");
const FOLDERS = new Set(["benchmarks", "documentation", "examples", "fixtures", "packages", "scripts", "tests", ".claude", ".codex", ".cursor", ".github", ".vscode"]);
const FILES = new Set([".gitignore", "AGENTS.md", "CHANGELOG.md", "LICENSE", "README.md", "bun.lock", "bunfig.toml", "cli.ts", "feature-matrix.json", "package.json", "tsconfig.json"]);
const DOCUMENTATION = new Set(["README.md", "agents", "governance", "guide", "history", "reference", "skills"]);
const FIXTURES = new Set(["checks", "labs", "screens", "assets", "helpers"]);
/** What a tool makes and nobody writes. */
const MADE = /(^|\/)(__pycache__|\.gradle|\.kotlin|node_modules|build|dist)\/|\.DS_Store$|\.(pyc|keystore|apk|dylib|so|exe|o)$/;
/** The system is called from TypeScript. Other languages are only in what proves that a project may still bring its own file, and in the apps that ours is compared to. */
const OTHER_LANGUAGE = /\.(swift|kt|java|m|mm)$/;
const OTHER_LANGUAGE_PLACES = [/^fixtures\/checks\/(apple\/swift|android\/kotlin|exports)\//, /^fixtures\/labs\/native-jvm-interop\//, /^benchmarks\//];
/** What is still to be written in TypeScript. The list only gets shorter. */
const OTHER_LANGUAGE_DEBT = new Set([
  "packages/ts-native-ui-macos/host/main.swift",
  "packages/ts-native-ui-android/host/app/src/main/java/dev/nativets/ui/MainActivity.kt",
  "packages/ts-native-ui-android/host/app/src/main/java/dev/nativets/ui/App.kt",
  "packages/ts-native-compiler/src/features/android/runtime/Listener.kt",
]);
/** An example teaches; each new one is maintained forever. More than this is a decision, not an accident. */
const MOST_EXAMPLES = 8;

const read = (file: string): string => readFileSync(resolve(ROOT, file), "utf8");
const files = repositoryFiles(), wrong: string[] = [];
const second = (folder: string): string[] => [...new Set(files.filter((file) => file.startsWith(`${folder}/`)).map((file) => file.split("/")[1] ?? ""))];

for (const file of files) {
  const [top = ""] = file.split("/"), alone = top === file;
  if (alone ? !FILES.has(top) : !FOLDERS.has(top)) wrong.push(`${file}: the root has no place for it`);
  if (OTHER_LANGUAGE.test(file) && !OTHER_LANGUAGE_DEBT.has(file) && !OTHER_LANGUAGE_PLACES.some((place) => place.test(file))) wrong.push(`${file}: the system is called from TypeScript (documentation/guide/native.md)`);
  if (MADE.test(file)) wrong.push(`${file}: a tool makes it, so it is not of git`);
}
for (const file of OTHER_LANGUAGE_DEBT) if (!files.includes(file)) wrong.push(`${file}: is gone; take it out of OTHER_LANGUAGE_DEBT`);
for (const name of second("documentation")) if (!DOCUMENTATION.has(name)) wrong.push(`documentation/${name}: a document goes in one of ${[...DOCUMENTATION].join(", ")}`);
for (const name of second("fixtures")) if (!FIXTURES.has(name)) wrong.push(`fixtures/${name}: a fixture goes in one of ${[...FIXTURES].join(", ")}`);

// Examples: few, each in the table of the folder.
const table = read("examples/README.md"), examples = second("examples").filter((name) => name !== "README.md");
if (examples.length > MOST_EXAMPLES) wrong.push(`examples/: ${examples.length}, the most is ${MOST_EXAMPLES}`);
for (const name of examples) if (!table.includes(`| \`${name}\` |`)) wrong.push(`examples/${name}: is not in the table of examples/README.md`);
for (const [, name = ""] of table.matchAll(/^\| `([^`]+)` \|/gm)) if (!examples.includes(name)) wrong.push(`examples/README.md: ${name} is not a folder`);

// Packages: the folder has the name of the package, and the map of the packages has all of them.
const map = read("packages/README.md");
for (const name of second("packages").filter((one) => one !== "README.md")) {
  const manifest = `packages/${name}/package.json`;
  if (!existsSync(resolve(ROOT, manifest))) { wrong.push(`packages/${name}: has no package.json`); continue; }
  const about = JSON.parse(read(manifest)) as { name?: string; description?: string; files?: string[] };
  if (about.name !== `@meedwire/${name}`) wrong.push(`${manifest}: the folder is ${name}, the package is ${about.name}`);
  if (about.description === undefined || about.files === undefined) wrong.push(`${manifest}: needs "description" and "files"`);
  const family = name.match(/^ts-native-ui(-.+)$/)?.[1];
  if (!map.includes(`\`${name}\``) && !(family !== undefined && map.includes(`\`${family}\``))) wrong.push(`packages/README.md: does not say what ${name} is`);
}

// Tests: one name, and a command that runs each.
for (const file of files) if (!file.startsWith("tests/node/") && (/\.spec\.[tj]sx?$/.test(file) || file.includes("/__tests__/"))) wrong.push(`${file}: a test is <name>.test.ts beside what it tests`);
for (const file of testFiles(files)) if (commandOf(file) === undefined) wrong.push(`${file}: no command runs a test in this place (scripts/lib/test-files.ts)`);

// A fixture of `checks` that nothing names is a test that nobody runs.
const isFixture = /^fixtures\/checks\/.*(?<!\.d)\.tsx?$/, matrix = read("feature-matrix.json");
const unnamed = files.filter((file) => isFixture.test(file) && !matrix.includes(file));
const who = files.filter((file) => /^(fixtures\/checks|packages|scripts|tests\/compiler|examples)/.test(file) && /\.(tsx?|json|kt|swift|md)$/.test(file)).map((file) => ({ file, text: read(file) }));
for (const file of unnamed) {
  const name = basename(file).replace(/\.tsx?$/, "");
  if (!who.some((one) => one.file !== file && one.text.includes(name))) wrong.push(`${file}: is not in feature-matrix.json and nothing names it; a program run by hand goes in fixtures/labs`);
}

if (wrong.length > 0) {
  console.error(`[check-structure] ${wrong.length} fora do padrão (documentation/governance/STANDARDS.md):\n${wrong.map((one) => `- ${one}`).join("\n")}`);
  process.exit(1);
}
console.log(`[check-structure] OK: ${files.length} arquivos, ${examples.length} exemplos, ${testFiles(files).length} arquivos de teste com comando`);
