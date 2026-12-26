import { expect, test } from "bun:test";
import { runFramePostPass } from "./index";

const load = ["sub x16, x29, #264", "ldr x9, [x16]"];
const start = ["stp x29, x30, [sp, #-16]!", "mov x29, sp"];
const end = ["mov sp, x29", "ldp x29, x30, [sp], #16", "ret"];

function frame(...body: string[]): string[] {
  return [...start, "sub sp, sp, #512", ...body, ...end];
}

function optimize(lines: string[], arch = "arm64"): string[] {
  const output = lines.slice();
  runFramePostPass(arch, output, 0);
  expect(output.length).toBe(lines.length);
  return output.filter(line => line !== "").map(line => line.trim());
}

test("frame slots use final SP after save elimination", () => {
  const saved = ["str x10, [sp, #-16]!", ...load, "ldr x10, [sp], #16"];
  expect(optimize(frame(...saved))).toEqual(frame("ldr x9, [sp, #248]"));
  expect(optimize(frame(...saved, "mov x0, x10"))).toContain("ldr x9, [sp, #264]");
  expect(optimize(frame("sub sp, sp, #32", ...load, "add sp, sp, #32"))).toContain("ldr x9, [sp, #280]");
});

test("large frames and large offsets preserve the effective address", () => {
  const prologue = [...start, "movz x16, #8192, lsl #0", "sub sp, sp, x16"];
  const store = ["movz x16, #4104, lsl #0", "sub x16, x29, x16", "str x21, [x16]"];
  const read = ["mov x17, #8192", "sub x16, x29, x17", "ldr x5, [x16]"];
  expect(optimize([...prologue, ...store, ...read, ...end])).toEqual([
    ...prologue, "str x21, [sp, #4088]", "ldr x5, [sp, #0]", ...end,
  ]);
});

test("ambiguous depth, aliases, live scratch and unsupported addresses stay intact", () => {
  for (const lines of [
    frame(...load, "cbz x1, .Ldone", "mov x0, x16", ".Ldone:"),
    frame("sub x16, x29, #264", "str x16, [x16]"),
    frame("mov x17, #264", "sub x16, x29, x17", "str x17, [x16]"),
    frame("mov x17, #264", "sub x16, x29, x17", "str x9, [x16]", "mov x0, x17"),
    frame("sub x16, x29, #268", "ldr x9, [x16]"),
    frame("sub x16, x29, #520", "ldr x9, [x16]"),
    frame("sub x16, x29, #264", ".Lmid:", "ldr x9, [x16]"),
    frame("cbz x0, .Lskip", "sub sp, sp, #16", ".Lskip:", ...load),
    frame("mov x29, x0", ...load),
    [...start, "movz x16, #33792, lsl #0", "sub sp, sp, x16", ...load, ...end],
    ["sub sp, sp, #512", ...load, "add sp, sp, #512", "ret"],
  ]) expect(optimize(lines)).toEqual(lines);
  expect(optimize(frame(...load), "x86_64")).toEqual(frame(...load));
});

test("multi-part SP constants and 32-bit SP writes are not guessed", () => {
  for (const adjust of [
    ["movz x16, #512, lsl #0", "movk x16, #256, lsl #0", "sub sp, sp, x16"],
    ["sub wsp, wsp, #512"],
  ]) {
    const lines = [...start, ...adjust, ...load, ...end];
    expect(optimize(lines)).toEqual(lines);
  }
});

test("equal depth at a loop back edge permits addressing through sp", () => {
  const body = [".Lloop:", ...load, "cbnz x9, .Lloop"];
  expect(optimize(frame(...body))).toEqual(frame(".Lloop:", "ldr x9, [sp, #248]", "cbnz x9, .Lloop"));
});

test("the final depth includes live saves above a local on both paths", () => {
  const body = [
    "str x11, [sp, #-16]!", "cbz x2, .Ljoin", "sub sp, sp, #48",
    ...load, "add sp, sp, #48", ".Ljoin:", ...load, "ldr x11, [sp], #16", "mov x0, x11",
  ];
  const out = optimize(frame(...body));
  expect(out).toContain("ldr x9, [sp, #312]");
  expect(out).toContain("ldr x9, [sp, #264]");
});

test("a nonzero region start preserves previous functions and blank line positions", () => {
  const lines = [...load, ...frame(...load)];
  const before = lines.length;
  runFramePostPass("arm64", lines, load.length);
  expect(lines.slice(0, load.length)).toEqual(load);
  expect(lines.length).toBe(before);
  expect(lines.slice(load.length + 3, load.length + 5)).toEqual(["", "ldr x9, [sp, #248]"]);
});
