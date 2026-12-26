import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createX86_64Backend } from "./x86_64.ts";

test.skipIf(process.platform !== "darwin")("x86_64 preserves SysV nonvolatile registers and non-destination comparison values", () => {
  const backend = createX86_64Backend({ platform: "darwin", format: "macho", artifactMode: "shared" });
  const lines = [".text"];
  backend.emitGlobalFunction(lines, "probe_nonvolatile");
  backend.enterFrame(lines, 16);
  for (const register of ["%rbx", "%r12", "%r13", "%r14", "%r15"]) backend.movImm(lines, register, 0);
  backend.leaveFrame(lines);
  backend.ret(lines);
  backend.emitGlobalFunction(lines, "probe_comparison");
  backend.enterFrame(lines, 0);
  backend.movImm(lines, "%rax", 81);
  backend.movImm(lines, "%r10", 17);
  backend.movImm(lines, "%r11", 23);
  backend.cmp(lines, "%r10", "%r10", "%r11", "eq");
  backend.leaveFrame(lines);
  backend.ret(lines);
  backend.emitGlobalFunction(lines, "probe_shift");
  backend.enterFrame(lines, 0);
  backend.movImm(lines, "%rcx", 99);
  backend.movImm(lines, "%r10", 3);
  backend.movImm(lines, "%r11", 5);
  backend.shl(lines, "%r10", "%r11", "%r10");
  backend.mov(lines, "%rax", "%r10");
  backend.leaveFrame(lines);
  backend.ret(lines);
  for (const operation of ["add", "sub", "mul", "div", "mod", "and", "or", "xor"] as const) {
    backend.emitGlobalFunction(lines, `probe_${operation}`);
    backend.enterFrame(lines, 0);
    backend.movImm(lines, "%rax", 99);
    backend.movImm(lines, "%r10", 6);
    backend.movImm(lines, "%r11", 42);
    backend[operation](lines, "%r10", "%r11", "%r10", () => "%r9");
    backend.add(lines, "%rax", "%rax", "%r10");
    backend.leaveFrame(lines);
    backend.ret(lines);
  }
  const directory = mkdtempSync(join(tmpdir(), "ntsc-x86-abi-"));
  try {
    const assembly = join(directory, "probe.s");
    const harness = join(directory, "probe.c");
    const executable = join(directory, "probe");
    writeFileSync(assembly, lines.join("\n") + "\n");
    writeFileSync(harness, `
extern void probe_nonvolatile(void);
extern long probe_comparison(void);
extern long probe_shift(void);
extern long probe_add(void), probe_sub(void), probe_mul(void), probe_div(void), probe_mod(void), probe_and(void), probe_or(void), probe_xor(void);
int main(void) {
  register long marker __asm__("r12") = 73;
  __asm__ volatile("" : "+r"(marker));
  probe_nonvolatile();
  __asm__ volatile("" : "+r"(marker));
  if (marker != 73) return 1;
  if (probe_comparison() != 81) return 2;
  if (probe_shift() != 40) return 3;
  if (probe_add() != 147) return 4;
  if (probe_sub() != 135) return 5;
  if (probe_mul() != 351) return 6;
  if (probe_div() != 106) return 7;
  if (probe_mod() != 99) return 8;
  if (probe_and() != 101) return 9;
  if (probe_or() != 145) return 10;
  return probe_xor() == 143 ? 0 : 11;
}
`);
    const compile = Bun.spawnSync(["clang", "-arch", "x86_64", "-O2", assembly, harness, "-o", executable]);
    expect(new TextDecoder().decode(compile.stderr)).toBe("");
    expect(compile.exitCode).toBe(0);
    const run = Bun.spawnSync(["arch", "-x86_64", executable]);
    expect(run.exitCode).toBe(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
