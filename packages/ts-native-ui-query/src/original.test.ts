// The script of `fixtures/checks/ts-native-ui/query_hooks/order.tsx` here and with @tanstack/react-query 5.103.1 and React 19.3.0 over react-dom. What each
// component shows comes in the same order in both; React may run one again with the same, or draw between two changes that come here in one frame, so what
// is compared is each component by itself. The original is not in the repository: `REACT=<a node_modules with @tanstack/react-query, react, react-dom and
// jsdom> bun run test ts-native-ui-query` runs it; what it printed is in `original/printed.txt`.
import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../.."), FOLDER = resolve(ROOT, "fixtures/checks/ts-native-ui/query_hooks");
const original = process.env.REACT, scratch = mkdtempSync(join(tmpdir(), "ts-native-ui-query-")), kept = resolve(import.meta.dir, "../original/printed.txt");
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function printed(command: string[], cwd: string): Promise<string> {
  const child = Bun.spawn(["bun", ...command], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(errors);
  return out;
}
interface Step { name: string; shown: string; said: Map<string, string[]>; runs: Map<string, number> }
function stepsOf(out: string): Step[] {
  return out.trimEnd().split("\n").map((line) => {
    const [, name = "", words = "", shown = ""] = /^([^:]*): ?([^|]*)(.*)$/.exec(line) ?? ["", line];
    const said = new Map<string, string[]>(), runs = new Map<string, number>();
    for (const word of words.trim().split("; ")) {
      const who = word.split("(")[0] ?? "", all = said.get(who) ?? [];
      if (all.at(-1) !== word) all.push(word);
      said.set(who, all);
      runs.set(who, (runs.get(who) ?? 0) + 1);
    }
    return { name, shown: shown.trimEnd(), said, runs };
  });
}

test("each component shows what it does with the original, and never runs more", async () => {
  const ours = stepsOf(await printed(["--preload", "./scripts/dev/bun-engine-preload.ts", join(FOLDER, "order.tsx")], ROOT)), theirs = stepsOf(readFileSync(kept, "utf8"));
  expect(ours.map(({ name, shown, said }) => ({ name, shown, said: [...said].sort() }))).toEqual(theirs.map(({ name, shown, said }) => ({ name, shown, said: [...said].sort() })));
  const more = ours.flatMap(({ name, runs }, index) => [...runs].filter(([who, count]) => count > (theirs[index]?.runs.get(who) ?? 0)).map(([who]) => `${name}: ${who}`));
  expect(more).toEqual([]);
}, 30000);
test.skipIf(original === undefined)("what was kept of the original is what it prints", async () => {
  // The engine-only imports have no meaning there.
  writeFileSync(join(scratch, "order.tsx"), readFileSync(join(FOLDER, "order.tsx"), "utf8").replace(/^import .*"native:.*\n/gm, ""));
  copyFileSync(resolve(import.meta.dir, "../original/page.ts"), join(scratch, "page.tsx"));
  writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "react-jsx", jsxImportSource: "react" } }));
  symlinkSync(original ?? "", join(scratch, "node_modules"));
  expect(await printed(["order.tsx"], scratch)).toBe(readFileSync(kept, "utf8"));
}, 30000);
