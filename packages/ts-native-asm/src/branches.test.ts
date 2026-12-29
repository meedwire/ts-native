import { expect, test } from "bun:test";
import { foldFarBranches, type BranchArch } from "./branches";

function fold(arch: BranchArch, ...lines: string[]): string[] {
  foldFarBranches(lines, 0, arch);
  return lines;
}

test("a far conditional jump becomes its opposite, and the count of lines stays", () => {
  expect(fold("arm64", "b.eq .S", "b .L", ".S:")).toEqual(["b.ne .L", "", ".S:"]);
  expect(fold("arm64", "cbz x1, .S", "b .L", ".S:")).toEqual(["cbnz x1, .L", "", ".S:"]);
  expect(fold("arm64", "cbnz w1, .S", "b .L", ".S:")).toEqual(["cbz w1, .L", "", ".S:"]);
  expect(fold("x86_64", "jb .S", "jmp .L", ".S:")).toEqual(["jae .L", "", ".S:"]);
});

test("a pair left by another pair folds too, and the label only the first one used goes away", () => {
  expect(fold("arm64", "b.eq .L_near_7", "b .X", ".L_near_7:", "b .Y", ".X:")).toEqual(["b.eq .Y", "", "", "", ".X:"]);
  expect(fold("arm64", "cbnz x9, .L_jump_zero_skip_7", "b .X", ".L_jump_zero_skip_7:", "b .Y", ".X:")).toEqual(["cbnz x9, .Y", "", "", "", ".X:"]);
  // Any other label may be reached from elsewhere.
  expect(fold("arm64", "b.eq .S", "b .X", ".S:", "b .Y", ".X:")).toEqual(["b.ne .X", "", ".S:", "b .Y", ".X:"]);
});

test("the opposite of a comparison of doubles holds for NaN too", () => {
  // After `fcmp` with a NaN, C and V are on: `ls` fails and `hi` holds, `mi` fails and `pl` holds.
  expect(fold("arm64", "b.ls .S", "b .L", ".S:")[0]).toBe("b.hi .L");
  expect(fold("arm64", "b.mi .S", "b .L", ".S:")[0]).toBe("b.pl .L");
  expect(fold("x86_64", "jp .S", "jmp .L", ".S:")[0]).toBe("jnp .L");
});

test("a jump to the next line goes away", () => {
  expect(fold("arm64", "b .L", ".L:")).toEqual(["", ".L:"]);
  expect(fold("x86_64", "jmp .L", ".L:")).toEqual(["", ".L:"]);
});

test("what is not such a pair stays", () => {
  for (const lines of [["b.eq .S", "b .L", ".T:"], ["b.eq .S", "bl _f", ".S:"], ["tbz x1, #3, .S", "b .L", ".S:"]]) expect(fold("arm64", ...lines)).toEqual(lines);
  for (const lines of [["je .S", "jmp *%rax", ".S:"], ["je .S", "call _f", ".S:"]]) expect(fold("x86_64", ...lines)).toEqual(lines);
});

test("a function that may be longer than the reach of a conditional jump keeps the far form, and only lines from `from` on are read", () => {
  const long = ["b.eq .S", "b .L", ".S:", ...Array.from({ length: 200_001 }, () => "nop")];
  expect(fold("arm64", ...long)[0]).toBe("b.eq .S");
  const two = ["b.eq .S", "b .L", ".S:", "b.eq .T", "b .L", ".T:"];
  foldFarBranches(two, 3, "arm64");
  expect(two).toEqual(["b.eq .S", "b .L", ".S:", "b.ne .L", "", ".T:"]);
});
