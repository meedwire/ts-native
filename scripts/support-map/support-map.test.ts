import { expect, test } from "bun:test";
import { join } from "node:path";

test("the page of what is supported says what happens", () => {
  const ran = Bun.spawnSync(["bun", "run", "scripts/support-map.ts", "--check"], { cwd: join(import.meta.dir, "../.."), stdout: "pipe", stderr: "pipe" });
  expect(ran.exitCode === 0 ? "" : ran.stdout.toString() + ran.stderr.toString()).toBe("");
}, 900_000);
