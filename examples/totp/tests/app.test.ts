import { expect, test } from "bun:test";

test("what a person does in the app", () => {
  const run = Bun.spawnSync(["bun", "--preload", "../../scripts/dev/bun-engine-preload.ts", "tests/app.tsx"], { cwd: import.meta.dir + "/.." });
  expect(run.stderr.toString() + run.stdout.toString()).toContain("AUTHENTICATOR_DONE");
  expect(run.exitCode).toBe(0);
});
