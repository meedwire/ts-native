// The scene of `fixtures/checks/ts-native-ui/store_hooks` runs the same components the same number of times with this package and with zustand 5.0.15 over
// the same hooks (those of ts-native-ui-react). The original is not in the repository: `ZUSTAND=<its folder> bun run test ts-native-ui-store` runs it again.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../.."), original = process.env.ZUSTAND, scene = "fixtures/checks/ts-native-ui/store_hooks";
// Next to the scene, so that its tsconfig.json (the JSX of React) holds for the copy too.
const scratch = original === undefined ? undefined : mkdtempSync(join(ROOT, scene, "original-"));
afterAll(() => { if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true }); });

async function run(file: string): Promise<string> {
  const child = Bun.spawn(["bun", "--preload", "./scripts/dev/bun-engine-preload.ts", file], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [out, errors] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return out + errors;
}

test("this package", async () => { expect(await run(`${scene}/index.tsx`)).toBe("STORE_HOOKS_DONE\n"); });

test.skipIf(original === undefined)("zustand, of the folder in ZUSTAND", async () => {
  if (original === undefined || scratch === undefined) return;
  const ours = JSON.stringify(resolve(ROOT, "packages/ts-native-ui-react/src/index.ts")), react = join(scratch, "react.ts");
  // What it calls for the developer tools of React, and which gives nothing to a component.
  writeFileSync(react, `import React from ${ours};\nexport * from ${ours};\nexport const useDebugValue = () => {};\nexport default { ...React, useDebugValue };\n`);
  const built = await Bun.build({
    entrypoints: ["index", "middleware", "shallow", "traditional"].map((name) => join(original, "esm", `${name}.mjs`)), outdir: join(scratch, "zustand"),
    splitting: true, target: "bun", plugins: [{ name: "react", setup: (build) => { build.onResolve({ filter: /^react$/ }, () => ({ path: react, external: true })); } }],
  });
  expect(built.success).toBe(true);
  const file = join(scratch, "index.tsx");
  writeFileSync(file, readFileSync(resolve(ROOT, scene, "index.tsx"), "utf8").replaceAll('"ts-native-ui-store/', '"./zustand/').replaceAll('"@meedwire/ts-native-ui-store"', '"./zustand/index.js"')
    .replaceAll(/"\.\/zustand\/(middleware|shallow|traditional)"/g, '"./zustand/$1.js"'));
  expect(await run(file)).toBe("STORE_HOOKS_DONE\n");
});
