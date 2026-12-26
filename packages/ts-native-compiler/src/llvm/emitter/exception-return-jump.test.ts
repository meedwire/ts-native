/** Abrupt jump in finally overrides a pending return without re-entering finally.
 * See `./README.md` for maintenance contracts and parity rules. */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../../../../..");
const entry = resolve(root, "fixtures/checks/language/try_finally_return_jump.ts");

for (const arch of ["arm64", "x86_64"] as const) {
  test.skipIf(process.platform !== "darwin")(`${arch} break and continue in finally override return once`, () => {
    const directory = mkdtempSync(join(tmpdir(), "ntsc-return-jump-"));
    try {
      const executable = join(directory, "return-jump");
      // Compile in a child because a recursive emitter regression can exhaust
      // its stack; the timeout keeps this diagnostic gate bounded.
      const compile = spawnSync(process.execPath, [resolve(root, "cli.ts"), "compile", entry,
        "-o", executable, `--arch=${arch}`, "--platform=darwin", "--format=macho", "--no-link"], {
        cwd: root, encoding: "utf8", timeout: 20000,
      });
      expect(compile.status, compile.stdout + compile.stderr + String(compile.error)).toBe(0);
      const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", executable + ".s", "-o", executable], {
        encoding: "utf8", timeout: 20000,
      });
      expect(linked.status, linked.stderr).toBe(0);
      const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 30000 });
      expect(run.status, run.stdout + run.stderr).toBe(0);
      expect(run.stdout.trim()).toBe(
        "RETURN_BREAK_VALUE=9\nRETURN_BREAK_CLEANUP=1\nRETURN_CONTINUE_VALUE=9\nRETURN_CONTINUE_CLEANUP=2\nTRY_FINALLY_RETURN_JUMP_PASS",
      );
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }, 120000);
}
