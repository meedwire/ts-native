// The sheet the compiler writes is the one the parser gives, for every page of the conformance suite and every example.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "@meedwire/ts-native-ui-css";
import { declarationEntries } from "@meedwire/ts-native-ui-engine/box-tree/cascade";
import { readEntries, readSheet } from "@meedwire/ts-native-ui-engine/box-tree/ready-sheet";
import { writeSheet } from "./write-sheet";

const root = resolve(import.meta.dir, "../../..");
function sheets(): string[] {
  const out: string[] = [];
  for (const dir of ["examples", "fixtures/screens", "fixtures/checks/ts-native-ui"]) for (const name of readdirSync(resolve(root, dir), { recursive: true })) {
    const path = String(name);
    if (path.includes("node_modules") || path.includes("dist/")) continue;
    if (path.endsWith(".css")) out.push(readFileSync(resolve(root, dir, path), "utf8"));
    else if (/\.tsx?$/.test(path)) for (const found of readFileSync(resolve(root, dir, path), "utf8").matchAll(/(?:css|style\w*|sheet\w*)\s*[:=(]\s*`([^`$]*)`/gi)) out.push(found[1]!);
  }
  return out;
}
test("a written sheet reads as the parsed one", () => {
  const all = sheets();
  let rules = 0;
  for (const css of [...all, "@media not print and (min-width: 3.5px) { @media (orientation: landscape) or (hover) { .a:not(.b, :hover > c):nth-child(-2n + 1)[Data-x^='Q' i]::before, * + #i ~ p { --Own: { a }; margin: -1.5px auto !important; color: var(--Own, #fff8); inset: 0 } } }", "@layer a, b; @layer b { x { y: z; top: 1px } } @layer a { x { top: 2e-7px } } @keyframes k { from { opacity: 0; animation-timing-function: ease } 50.5% { translate: 1px } }"]) {
    const { sheet, rules: text, words, numbers } = writeSheet(css), read = readSheet(sheet, text, words, numbers), parsed = parse(css);
    expect({ ...read, rules: read.rules.map((r) => ({ ...r, body: "", ready: undefined, at: 0 })) }).toEqual({ ...parsed, rules: parsed.rules.map((r) => ({ ...r, body: "" })) });
    for (let i = 0; i < parsed.rules.length; i++) expect(readEntries(read.rules[i]!.ready!, read.rules[i]!.at)).toEqual(declarationEntries(parsed.rules[i]!.body));
    rules += parsed.rules.length;
  }
  console.log(`${all.length} sheets, ${rules} rules`);
  expect(rules).toBeGreaterThan(1000);
});

// The parser keeps the operations of a `calc()` in a table and gives its place. An app has not parsed anything: its table is empty.
test("a written calc() is worth the same where nothing was parsed", () => {
  const { sheet, rules, words, numbers } = writeSheet("a { width: 7px; text-align-last: right; } b { width: calc((100% - 16px) / 3); height: calc(1em * 2); min-width: calc(2ex + 1px); }");
  const run = Bun.spawnSync([process.execPath, "--preload", resolve(root, "scripts/dev/bun-engine-preload.ts"), "-e", `
    import { readEntries, readSheet } from "@meedwire/ts-native-ui-engine/box-tree/ready-sheet";
    import { evaluateMathValue } from "@meedwire/ts-native-ui-css";
    const { rules } = readSheet(...${JSON.stringify([sheet, rules, words, numbers])});
    console.log(JSON.stringify(readEntries(rules[1].ready, rules[1].at).map(({ value }) => evaluateMathValue(value.value, 316, 10, 16, 360, 640, 5, 12, 5))));
  `], { cwd: import.meta.dir });
  expect(run.stderr.toString()).toBe("");
  expect(JSON.parse(run.stdout.toString())).toEqual([100, 20, 11]);
});
