// The programs of `fixtures/checks/native-store` print the same with this package and with zustand 5.0.15. What they print is in the matrix, where the
// compiled program is compared to it too. The original is not in the repository: `ZUSTAND=<its folder> bun run test native-store` runs it again.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../.."), original = process.env.ZUSTAND, scratch = mkdtempSync(join(tmpdir(), "native-store-"));
interface Feature { id: string; fixture: string; assertions: { stdoutOrdered?: string[] } }
const { features } = JSON.parse(readFileSync(resolve(ROOT, "feature-matrix.json"), "utf8")) as { features: Feature[] };
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function printed(file: string): Promise<string[]> {
  const child = Bun.spawn(["bun", "--preload", "./scripts/dev/bun-engine-preload.ts", file], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(errors);
  return out.trimEnd().split("\n");
}

for (const name of ["store_core", "store_persist"]) {
  const fixture = `fixtures/checks/native-store/${name}.ts`;
  const expected = features.find((feature) => feature.id === `native_${name}`)?.assertions.stdoutOrdered ?? [];
  test(`${name}: this package`, async () => { expect(await printed(fixture)).toEqual(expected); });
  test.skipIf(original === undefined)(`${name}: zustand, of the folder in ZUSTAND`, async () => {
    const file = join(scratch, `${name}.ts`), from = (path: string): string => JSON.stringify(join(original ?? "", "esm", path));
    writeFileSync(file, readFileSync(resolve(ROOT, fixture), "utf8").replaceAll('"@meedwire/native-store/middleware"', from("middleware.mjs"))
      .replaceAll('"@meedwire/native-store/shallow"', from("shallow.mjs")).replaceAll('"@meedwire/native-store"', from("vanilla.mjs")));
    expect(await printed(file)).toEqual(expected);
  });
}
