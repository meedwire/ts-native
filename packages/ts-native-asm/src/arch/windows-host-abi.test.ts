import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { build as buildAssembly } from "../index.ts";
import { emitWindowsHostCall, emitWindowsHostEntry, type HostAbiScalar } from "./windows.ts";

test.skipIf(process.platform !== "darwin")("Microsoft x64 scalar ABI bridges execute both directions with mixed registers and stack arguments", () => {
  const directory = mkdtempSync(join(tmpdir(), "ntsc-win64-abi-"));
  try {
    const kinds: HostAbiScalar[] = ["integer", "f64", "integer", "f64", "integer", "f64", "integer", "integer", "integer", "integer", "integer"];
    const entry = emitWindowsHostEntry("probe", kinds).filter(line => !line.startsWith(".section .drectve") && !line.startsWith(".ascii"));
    const outgoing = [".text", ".globl _outgoing", "_outgoing:", "jmp .L_outgoing", ...emitWindowsHostCall(".L_outgoing", "host_windows", kinds).slice(2)];
    const indirect = [".text", ".globl _outgoing_indirect", "_outgoing_indirect:", "leaq host_windows(%rip), %r11", "jmp .L_indirect", ...emitWindowsHostCall(".L_indirect", "%r11", kinds, true).slice(3)];
    const addressBuilder = buildAssembly({ arch: "x86_64", platform: "windows", format: "coff", artifactMode: "shared" });
    addressBuilder.ret();
    addressBuilder.emitGlobalFunction("get_callback");
    addressBuilder.loadHostFunctionAddress(addressBuilder.returnReg, "probe");
    addressBuilder.ret();
    const addressSource = addressBuilder.emit();
    const addressGetter = addressSource.slice(addressSource.indexOf(".globl _get_callback"));
    const assembly = join(directory, "probe.s");
    const harness = join(directory, "host.c");
    const executable = join(directory, "host");
    writeFileSync(assembly, [...entry, ...outgoing, ...indirect, addressGetter].join("\n") + "\n");
    writeFileSync(harness, `#include <stdint.h>
#define ARGS long a,double b,long c,double d,long e,double f,long g,long h,long i,long j,long k
#define VALUE (a+2*b+3*c+4*d+5*e+6*f+7*g+8*h+9*i+10*j+11*k)
double internal(ARGS) __asm__("_probe");
double internal(ARGS) { return VALUE; }
__attribute__((ms_abi)) double incoming(ARGS) __asm__("probe");
__attribute__((ms_abi)) double host(ARGS) __asm__("host_windows");
__attribute__((ms_abi)) double host(ARGS) { return VALUE; }
double outgoing(ARGS);
double outgoing_indirect(ARGS);
typedef __attribute__((ms_abi)) double (*callback_fn)(ARGS);
callback_fn get_callback(void);
int main(void) {
  if (incoming(1,2,3,4,5,6,7,8,9,10,11) != 506) return 1;
  if (outgoing(1,2,3,4,5,6,7,8,9,10,11) != 506) return 2;
  if (outgoing_indirect(1,2,3,4,5,6,7,8,9,10,11) != 506) return 3;
  callback_fn callback = get_callback();
  if (callback != incoming || callback(1,2,3,4,5,6,7,8,9,10,11) != 506) return 4;
  return 0;
}`);
    const build = spawnSync("clang", ["-arch", "x86_64", "-O2", "-Werror", harness, assembly, "-o", executable], { encoding: "utf8" });
    expect(build.status, build.stderr).toBe(0);
    const run = spawnSync("arch", ["-x86_64", executable], { encoding: "utf8", timeout: 30000 });
    expect(run.status, run.stderr).toBe(0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
