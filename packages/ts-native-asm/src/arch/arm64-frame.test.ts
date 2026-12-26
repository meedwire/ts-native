import { expect, test } from "bun:test";
import { runFramePostPass } from "../post/index";
import { createArm64Backend } from "./arm64.ts";

for (const localBytes of [0, 40, 19360]) {
  test(`ARM64 links FP and LR at the frame base with ${localBytes} local bytes`, () => {
    const backend = createArm64Backend({ platform: "android", format: "elf", artifactMode: "shared" });
    const lines: string[] = [];
    backend.enterFrame(lines, localBytes);
    backend.loadIncomingStackArg(lines, "x0", 0, () => "x16");
    backend.loadIncomingStackArgDyn(lines, "x1", "x2", () => "x16");
    backend.leaveFrame(lines);
    lines.push("ret");

    const saved = ["x19, x20", "x21, x22", "x23, x24", "x25, x26", "x27, x28", "x29, x30"];
    const prologue = [...saved.map(pair => `stp ${pair}, [sp, #-16]!`), "mov x29, sp"];
    const epilogue = ["mov sp, x29", ...saved.reverse().map(pair => `ldp ${pair}, [sp], #16`), "ret"];
    const verify = () => {
      expect(lines.slice(0, prologue.length)).toEqual(prologue);
      expect(lines).toContain("ldr x0, [x29, #96]");
      expect(lines).toContain("add x1, x29, x2, lsl #3");
      expect(lines).toContain("ldr x1, [x1, #96]");
      expect(lines.slice(-epilogue.length)).toEqual(epilogue);
    };
    verify();
    runFramePostPass("arm64", lines, 0);
    verify();
  });
}

test("ARM64 post-pass removes scratch saves but keeps the FP chain intact", () => {
  const backend = createArm64Backend({ platform: "android", format: "elf", artifactMode: "shared" });
  const lines: string[] = [];
  backend.enterFrame(lines, 512);
  lines.push("str x10, [sp, #-16]!", "sub x16, x29, #264", "ldr x9, [x16]", "ldr x10, [sp], #16");
  backend.leaveFrame(lines);
  lines.push("ret");

  runFramePostPass("arm64", lines, 0);
  const body = lines.filter(line => line !== "").map(line => line.trim());
  expect(body).toContain("ldr x9, [sp, #248]");
  expect(body[body.indexOf("mov x29, sp") - 1]).toBe("stp x29, x30, [sp, #-16]!");
  expect(body[body.indexOf("mov sp, x29") + 1]).toBe("ldp x29, x30, [sp], #16");
});

test("ARM64 reaches a value farther than 64 KB, that a mov does not take", () => {
  const backend = createArm64Backend({ platform: "darwin", format: "macho", artifactMode: "executable" });
  const lines: string[] = [], temp = (): string => "x16";
  backend.addImm(lines, "x0", "sp", 70000, temp);
  backend.loadFromReg(lines, "x0", "x29", -70000, temp);
  backend.storeOutgoingStackArg(lines, 9000, "x0", temp);
  for (const line of lines) expect(Number(/^mov \w+, #(\d+)/.exec(line)?.[1] ?? 0)).toBeLessThanOrEqual(0xffff);
  expect(lines.filter((line) => /^movk \w+, #1, lsl #16$/.test(line)).length).toBe(3);
});
