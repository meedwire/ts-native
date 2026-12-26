/**
 * Custo por operação de Map/Set contra o tamanho (macOS arm64): compila `map-cost-bench.ts` e
 * mede as instruções retiradas (`/usr/bin/time -l`) de 20 000 `get`/`has` sobre N entradas, para
 * chave inteira, fração, string e objeto. Exige custo(16000) <= 2 x custo(250); com busca linear
 * a razão era ~64. Uso: bun run scripts/dev/map-cost-check.ts
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const OUT = join(ROOT, "out/dev/map-cost");
const BIN = join(OUT, "map-cost-bench");
const REPS = 20000;
mkdirSync(OUT, { recursive: true });

const compile = spawnSync("bun", ["run", "cli.ts", "compile", "scripts/dev/map-cost-bench.ts", "-o", BIN], { cwd: ROOT, encoding: "utf8" });
if (compile.status !== 0) {
  console.log(`MAP_COST compile falhou: ${(compile.stdout + compile.stderr).slice(-300)}`);
  process.exit(1);
}

function instructions(kind: string, size: number, mode: number, reps: number): number {
  const run = spawnSync("perl", ["-e", "alarm 120; exec @ARGV", "/usr/bin/time", "-l", BIN, kind, String(size), String(mode), String(reps)], { encoding: "utf8" });
  const match = /(\d+)\s+instructions retired/.exec(run.stderr);
  if (match === null) throw new Error(`sem contador de instruções: ${run.stderr.slice(-200)}`);
  return Number(match[1]);
}

let failed = false;
for (const kind of ["int", "frac", "str", "obj"]) {
  const perOp = (size: number): number => (instructions(kind, size, 2, REPS) - instructions(kind, size, 1, 0)) / REPS;
  const small = perOp(250);
  const large = perOp(16000);
  const ratio = large / small;
  const ok = ratio <= 2;
  failed = failed || !ok;
  console.log(`MAP_COST ${ok ? "ok  " : "FAIL"} ${kind} get/op 250=${Math.round(small)} 16000=${Math.round(large)} razao=${ratio.toFixed(2)}`);
}
process.exit(failed ? 1 : 0);
