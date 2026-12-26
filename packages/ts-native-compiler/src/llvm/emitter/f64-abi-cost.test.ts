// See `./README.md` for maintenance contracts and parity rules.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Canario de custo da convencao FP interna: sites de box (`bl _ntsc_number_from_f64`) dentro de cada funcao,
// com a convencao ligada x desligada. Conta o que o compilador EMITE por iteracao do laco, sem rodar nada.

const ROOT = resolve(import.meta.dir, "../../../../..");

const SOURCE = `
import { console } from "native:console";
import { mem } from "native:mem";
function viaFloatStore(block: number, offset: number, base: number): void {
  if (block === 0) return;
  const a = mem.readF64(block, offset) + base;
  const b = a + mem.readF64(block, offset + 8);
  mem.writeF32(block, offset + 16, a);
  mem.writeF32(block, offset + 20, b);
  mem.writeF64(block, 24, b);
}
viaFloatStore(0, 0, 0.5);
function show(x: number): string { return "" + x; }
function half(x: number): number { return x * 0.5; }
function viaReturn(n: number): number {
  let total = 0.25;
  for (let i = 0; i < n; i++) total = total + half(i + 0.5) * 3;
  return total;
}
function viaArg(a: number, b: number): number { return half(a * 0.5 + b) + half(b * 0.25); }
function viaLocal(a: number): number {
  const h = a * 0.5;
  const q = h * 0.5;
  return (h + q) * (h + q) - h;
}
function viaSelect(a: number): number { return a > 1 ? a * 0.25 : a * 0.5; }
function adverse(x: number): string { return show(x) + show(x) + show(x); }
console.log(viaReturn(3), viaArg(1, 2), viaLocal(3), viaSelect(2), adverse(0.5));
`;

function boxSites(env: Record<string, string>): Map<string, number> {
  const dir = mkdtempSync(join(tmpdir(), "f64abi-cost-"));
  try {
    const source = join(dir, "case.ts");
    writeFileSync(source, SOURCE);
    const out = join(dir, "case.bin");
    const run = Bun.spawnSync(["bun", "run", "cli.ts", "compile", source, "-o", out], { cwd: ROOT, env: { ...process.env, ...env } });
    expect(run.exitCode).toBe(0);
    const counts = new Map<string, number>();
    let current = "";
    for (const line of readFileSync(`${out}.s`, "utf8").split("\n")) {
      const fn = /^\s*__ntsc_fn_(\w+):/.exec(line);
      if (fn?.[1] !== undefined) current = fn[1];
      if (current !== "" && line.includes("bl _ntsc_number_from_f64")) counts.set(current, (counts.get(current) ?? 0) + 1);
    }
    return counts;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("custo da convencao FP", () => {
  const off = boxSites({ NTSC_F64_ABI: "0", NTSC_F64_LOCALS: "0" });
  const on = boxSites({});

  test("laco com retorno FP: sem box por iteracao na funcao", () => {
    expect(on.get("viaReturn") ?? 0).toBeLessThanOrEqual(off.get("viaReturn") ?? 0);
    expect(on.get("half") ?? 0).toBe(0);
  });
  test("argumento FP para FP: o corpo nao boxa", () => {
    expect(on.get("viaArg") ?? 0).toBeLessThanOrEqual(off.get("viaArg") ?? 0);
  });
  test("locais crus: sem box nos locais", () => {
    expect(on.get("viaLocal") ?? 0).toBe(0);
    expect(off.get("viaLocal") ?? 0).toBeGreaterThan(0);
  });
  test("locais em escritas F32 e F64 dispensam caixas, inclusive com deslocamento dinâmico", () => {
    expect(off.get("viaFloatStore") ?? 0).toBeGreaterThan(0);
    expect(on.get("viaFloatStore") ?? 0).toBe(0);
  });
  test("select na lane: sem box nos ramos", () => {
    expect(on.get("viaSelect") ?? 0).toBeLessThanOrEqual(off.get("viaSelect") ?? 0);
  });
  test("caso adverso: parametro lido tres vezes em Value nao aloca mais que hoje", () => {
    expect(on.get("adverse") ?? 0).toBeLessThanOrEqual(off.get("adverse") ?? 0);
    expect(on.get("main") ?? 0).toBeLessThanOrEqual((off.get("main") ?? 0) + 1);
  });
});
