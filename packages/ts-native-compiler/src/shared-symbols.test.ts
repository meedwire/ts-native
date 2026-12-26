import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

// Num dylib Mach-O so os simbolos EXPORTADOS ficam na tabela: rotulos de bloco, funcoes internas e
// `.private_extern` promovido entre partes saem no link (`-Wl,-x`). `--keep-symbols` preserva os nomes
// para `sample`/`atos`/profilers.
const root = resolve(import.meta.dir, "../../..");
const fixture = "fixtures/checks/targets/ios_shared_abi.ts";

function build(dir: string, name: string, extra: string[]): string {
  const output = join(dir, name);
  const compiled = spawnSync("bun", ["run", "cli.ts", "compile", fixture, "--arch=arm64", "--platform=darwin", "--artifact=shared", "-o", output, ...extra], { cwd: root, encoding: "utf8" });
  expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
  return output;
}

function symbolTable(path: string): string[] {
  const listed = spawnSync("nm", [path], { encoding: "utf8" });
  expect(listed.status, listed.stderr).toBe(0);
  return listed.stdout.split("\n").filter((line) => line.length > 0);
}

test("dylib Mach-O sai sem simbolos locais; --keep-symbols os preserva; exportados ficam nos dois", () => {
  if (process.platform !== "darwin") return;
  const dir = mkdtempSync(join(tmpdir(), "ntsc-shared-symbols-"));
  try {
    const stripped = symbolTable(build(dir, "stripped.dylib", []));
    const kept = symbolTable(build(dir, "kept.dylib", ["--keep-symbols"]));
    const isLocal = (line: string): boolean => / [a-z] /.test(line);
    expect(stripped.filter(isLocal)).toEqual([]);
    expect(kept.filter(isLocal).length).toBeGreaterThan(100);
    for (const table of [stripped, kept]) {
      expect(table.some((line) => /T _ntsc_ios_probe$/.test(line))).toBe(true);
      expect(table.some((line) => /T _ntsc_gc_collect$/.test(line))).toBe(true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 240000);

// Biblioteca: funcao interna que nenhuma raiz alcanca sai do binario; a alcancada por chamada ou so por valor-funcao em dado fica;
// o exportado continua chamavel por dlopen/dlsym. `--keep-dead` devolve o build sem remocao.
test("dylib Mach-O remove funcao interna morta e mantem a alcancavel, o exportado funciona", () => {
  if (process.platform !== "darwin") return;
  const dir = mkdtempSync(join(tmpdir(), "ntsc-shared-dead-"));
  try {
    const fixtureDead = "fixtures/checks/targets/shared_dead_code.ts";
    const buildDead = (name: string, extra: string[]): string => {
      const output = join(dir, name);
      const compiled = spawnSync("bun", ["run", "cli.ts", "compile", fixtureDead, "--arch=arm64", "--platform=darwin", "--artifact=shared", "--keep-symbols", "-o", output, ...extra], { cwd: root, encoding: "utf8" });
      expect(compiled.status, compiled.stdout + compiled.stderr).toBe(0);
      return output;
    };
    const stripped = buildDead("dead.dylib", []);
    const kept = buildDead("kept.dylib", ["--keep-dead"]);
    const names = (path: string): string => symbolTable(path).join("\n");
    expect(names(kept)).toContain("neverCalledMarker");
    expect(names(stripped)).not.toContain("neverCalledMarker");
    expect(names(stripped)).toContain("__ntsc_fn_reachableHelper");
    expect(names(stripped)).toContain("__ntsc_fn_viaFunctionValue");
    const probe = spawnSync("bun", ["-e", `import { dlopen, FFIType } from "bun:ffi"; const lib = dlopen(${JSON.stringify(stripped)}, { main: { args: [], returns: FFIType.void }, ntsc_dead_probe: { args: [FFIType.i32], returns: FFIType.i32 } }); lib.symbols.main(); console.log(lib.symbols.ntsc_dead_probe(10));`], { encoding: "utf8" });
    expect(probe.stdout.trim(), probe.stderr).toBe("39");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 240000);
