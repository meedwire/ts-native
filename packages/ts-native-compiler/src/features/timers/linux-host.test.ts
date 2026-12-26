import { expect, test } from "bun:test";
import { spawnSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

// Canario Linux-only (pulado fora de Linux): compila e EXECUTA um programa com timer.
// Cobre KNOWN_ISSUES §63 (executavel Linux liga com a CRT/libc) e §234 (o encerramento do kernel de
// timers faz pthread_join com o handle da thread; com o endereco do slot o musl morria com SIGSEGV).
const root = resolve(import.meta.dir, "../../../../..");

test.skipIf(process.platform !== "linux")("Linux: executavel com timer liga, executa e encerra sem sinal", () => {
  const dir = mkdtempSync(join(tmpdir(), "ntsc-linux-host-"));
  try {
    const source = join(dir, "timer.ts");
    writeFileSync(
      source,
      'import { console } from "native:console";\nimport { setTimeout } from "native:timers";\n\nsetTimeout(() => {\n  console.log("LINUX_TIMER_TICK");\n}, 5);\n',
    );
    const binary = join(dir, "timer");
    const build = spawnSync("bun", ["run", "cli.ts", "compile", source, "-o", binary], { cwd: root, encoding: "utf8", timeout: 240_000 });
    expect(build.status).toBe(0);
    const run = spawnSync(binary, [], { encoding: "utf8", timeout: 20_000 });
    expect(run.signal).toBeNull();
    expect(run.status).toBe(0);
    expect(run.stdout).toBe("LINUX_TIMER_TICK\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
