// See `./README.md` for maintenance contracts and parity rules.
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { compileToAssembly } from "../../index.ts";

interface BranchCase {
  arch: "arm64" | "armv7" | "x86_64";
  nonzero: RegExp;
  zero: RegExp;
}

const targets: BranchCase[] = [
  { arch: "arm64", nonzero: /cbnz x\d+, \.L_if_else_/, zero: /cbz x\d+, \.L_if_else_/ },
  { arch: "armv7", nonzero: /cmp r\d+, #0\s+bne \.L_if_else_/, zero: /cmp r\d+, #0\s+beq \.L_if_else_/ },
  { arch: "x86_64", nonzero: /testq (%\w+), \1\s+jnz \.L_if_else_/, zero: /testq (%\w+), \1\s+jz \.L_if_else_/ },
];

for (const { arch, nonzero, zero } of targets) {
  test(arch + " branches directly on zero words in the raw GC slot loop", () => {
    const result = compileToAssembly({
      entry: resolve("fixtures/checks/native-gc/gc_alloc_churn.ts"),
      artifactMode: "shared",
      platform: "android",
      format: "elf",
      arch,
    });
    expect(result.success).toBe(true);
    const body = result.assembly.split("ntsc_gc_mark_slots:\n")[1]?.split("ntsc_gc_mark_payload_words:")[0];
    if (!body) throw Error("Missing slot scanner");
    expect(body).toMatch(nonzero);
    expect(body).toMatch(zero);
  });
}
