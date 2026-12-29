// `fixtures/checks/ts-native-ui/react_hooks/order.tsx` prints the same here and with React 19.3.0 and its react-dom. What it prints is in the matrix,
// where the compiled program is compared to it too. The original is not in the repository: `REACT=<a node_modules with react, react-dom and jsdom>
// bun run test ts-native-ui-react` runs it again.
import { afterAll, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../.."), FOLDER = resolve(ROOT, "fixtures/checks/ts-native-ui/react_hooks");
const original = process.env.REACT, scratch = mkdtempSync(join(tmpdir(), "ts-native-ui-react-"));
interface Feature { id: string; assertions: { stdoutOrdered?: string[] } }
const { features } = JSON.parse(readFileSync(resolve(ROOT, "feature-matrix.json"), "utf8")) as { features: Feature[] };
const expected = features.find((feature) => feature.id === "ts_native_ui_compiled_like_bun_react")?.assertions.stdoutOrdered;
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function printed(command: string[], cwd: string): Promise<string[]> {
  const child = Bun.spawn(["bun", ...command], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(errors);
  return out.trimEnd().split("\n").map((line) => line.trimEnd());
}

test("this package", async () => {
  expect(await printed(["--preload", "./scripts/dev/bun-engine-preload.ts", join(FOLDER, "order.tsx")], ROOT)).toEqual(expected ?? []);
}, 30000);
test.skipIf(original === undefined)("React, of the folder in REACT", async () => {
  copyFileSync(join(FOLDER, "order.tsx"), join(scratch, "order.tsx"));
  copyFileSync(resolve(import.meta.dir, "../original/page.ts"), join(scratch, "page.tsx"));
  writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "react-jsx", jsxImportSource: "react" } }));
  symlinkSync(original ?? "", join(scratch, "node_modules"));
  expect(await printed(["order.tsx"], scratch)).toEqual(expected ?? []);
}, 30000);
