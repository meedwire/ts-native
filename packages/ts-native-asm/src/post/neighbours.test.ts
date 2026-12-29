import { expect, test } from "bun:test";
import { joinNeighbours } from "./neighbours";

function join(...lines: string[]): string[] {
  const out = joinNeighbours(lines);
  expect(out.length).toBe(lines.length);
  return out.filter((line) => line !== "");
}

test("two stores side by side become one", () => {
  expect(join("str xzr, [x9]", "str x10, [x9, #8]")).toEqual(["stp xzr, x10, [x9]"]);
  expect(join("str x1, [sp, #24]", "", "str x2, [sp, #16]")).toEqual(["stp x2, x1, [sp, #16]"]);
  expect(join("stur x1, [x29, #-16]", "stur x2, [x29, #-8]")).toEqual(["stp x1, x2, [x29, #-16]"]);
  expect(join("str x1, [x9]", "str x2, [x9, #8]", "str x3, [x9, #16]")).toEqual(["stp x1, x2, [x9]", "str x3, [x9, #16]"]);
});

test("two loads side by side become one when the first does not write what the second reads", () => {
  expect(join("ldr x1, [x9]", "ldr x2, [x9, #8]")).toEqual(["ldp x1, x2, [x9]"]);
  expect(join("ldr x1, [x9]", "ldr x9, [x9, #8]")).toEqual(["ldp x1, x9, [x9]"]);
  for (const lines of [["ldr x9, [x9]", "ldr x2, [x9, #8]"], ["ldr x1, [x9]", "ldr x1, [x9, #8]"]]) expect(join(...lines)).toEqual(lines);
});

test("what was just written is not read back", () => {
  expect(join("stur x9, [x29, #-56]", "ldur x9, [x29, #-56]")).toEqual(["stur x9, [x29, #-56]"]);
  expect(join("str x9, [sp, #56]", "ldr x9, [sp, #56]", "str x9, [sp, #64]")).toEqual(["stp x9, x9, [sp, #56]"]);
  expect(join("str x9, [sp, #56]", "ldr x10, [sp, #56]")).toEqual(["str x9, [sp, #56]", "mov x10, x9"]);
  expect(join("str xzr, [x9, #8]", "ldr x9, [x9, #8]")).toEqual(["str xzr, [x9, #8]", "mov x9, xzr"]);
});

test("what is not such a pair stays", () => {
  for (const lines of [
    ["str x1, [x9]", ".L_here:", "str x2, [x9, #8]"], ["str x1, [x9]", "str x2, [x10, #8]"], ["str x1, [x9]", "str x2, [x9, #16]"],
    ["str x1, [x9]", "ldr x2, [x9, #8]"], ["str w1, [x9]", "str w2, [x9, #4]"], ["str x1, [x9, #4]", "str x2, [x9, #12]"],
    ["str x1, [x9, #512]", "str x2, [x9, #520]"], ["stur x1, [x9, #-248]", "ldr x2, [x9, x3]"], ["str d0, [x9]", "str d1, [x9, #8]"],
    ["str x1, [sp, #-16]!", "str x2, [sp, #8]"], ["ldr x1, [sp], #16", "ldr x2, [sp, #8]"],
  ]) expect(join(...lines)).toEqual(lines);
});
