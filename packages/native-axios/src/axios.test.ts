/**
 * The fixtures of this package in Bun, without compiling, against the output kept in `feature-matrix.json` (the one of axios itself in Node).
 * What needs the compiler, the form of a JSON against its `T`, is left to the compiled fixture `axios_own.ts`.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
const entries: { id: string; assertions: { stdoutOrdered: string[] } }[] = JSON.parse(readFileSync(resolve(ROOT, "feature-matrix.json"), "utf8")).features;
// Without the compiler nobody checks a form; a refused connection has in Bun a text of its own, for axios too; and Bun keeps no cookies.
const ofCompiler = /^(wrong|not json|nothing|interceptor wrong|adapter wrong|wrong through a function|problem|network|cookies) /;

for (const [id, name] of [["npm_axios", "axios"], ["npm_axios_own", "axios_own"]] as const) {
  test(name, () => {
    const { stdout, exitCode } = Bun.spawnSync(["bun", "scripts/dev/run-in-node.mjs", `fixtures/checks/npm/${name}.ts`], { cwd: ROOT, stderr: "inherit" });
    const lines = stdout.toString().split("\n").filter((line) => !/^a problem taken/.test(line) && !ofCompiler.test(line) && line !== "");
    expect(lines).toEqual((entries.find((one) => one.id === id)?.assertions.stdoutOrdered ?? []).filter((line) => !ofCompiler.test(line)));
    expect(exitCode).toBe(0);
  });
}
