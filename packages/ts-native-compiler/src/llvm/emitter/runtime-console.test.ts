// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

const entry = resolve("fixtures/checks/native-console/console_streams.ts");
const architectures = ["arm64", "x86_64"] as const, levels = ["O0", "O2"] as const;

for (const arch of architectures) {
  for (const optLevel of levels) {
    test.skipIf(process.platform !== "darwin")(`${arch} ${optLevel}: the output and the errors have the bytes Node writes to each`, () => {
      const directory = mkdtempSync(join(tmpdir(), "ntsc-console-streams-"));
      try {
        const nodeEntry = join(directory, "node.ts"), assembly = join(directory, "streams.s"), executable = join(directory, "streams");
        writeFileSync(nodeEntry, readFileSync(entry, "utf8").replace(/^import .*;\n/gm, ""));
        const wanted = spawnSync("node", ["--no-warnings", nodeEntry], { encoding: "utf8", timeout: 20000 });
        expect(wanted.status, wanted.stderr).toBe(0);
        const { success, diagnostics, assembly: made } = compileToAssembly({ entry, arch, platform: "darwin", format: "macho", optLevel });
        expect(success, JSON.stringify(diagnostics)).toBe(true);
        writeFileSync(assembly, made);
        const linked = spawnSync("clang", ["-arch", arch, "-nostdlib", "-lSystem", assembly, "-o", executable], { encoding: "utf8", timeout: 60000 });
        expect(linked.status, linked.stderr).toBe(0);
        const run = spawnSync("arch", [`-${arch}`, executable], { encoding: "utf8", timeout: 20000 });
        expect(run.stdout).toBe(wanted.stdout);
        expect(run.stderr).toBe(wanted.stderr);
        expect(run.status).toBe(0);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }, 120000);
  }
}
