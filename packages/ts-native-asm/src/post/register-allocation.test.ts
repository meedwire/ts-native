import { afterAll, beforeAll, expect, test } from "bun:test";
import { checkAllocation, type PlacedOperation } from "./allocation-check";
import { arm64Allocation, FIRST_VIRTUAL } from "./arm64-allocation";
import { allocateRegisters, type Operation } from "./register-allocation";

// Every allocation of these tests is checked symbolically: a read that does not find its value throws.
const before = process.env.NTSC_ASM_ALLOC_CHECK;
beforeAll(() => { process.env.NTSC_ASM_ALLOC_CHECK = "1"; });
afterAll(() => {
  if (before === undefined) delete process.env.NTSC_ASM_ALLOC_CHECK;
  else process.env.NTSC_ASM_ALLOC_CHECK = before;
});

const allocate = (body: readonly string[], frameBytes = 0): string[] => allocateRegisters(body, frameBytes, arm64Allocation).filter((line) => line !== "");
const v = (index: number): string => `x${String(FIRST_VIRTUAL + index)}`;
const isCalleeSaved = (register: string): boolean => /^x(19|2[0-8])$/.test(register);

test("two lines of the same shape keep their own registers and labels", () => {
  const read = (line: string): Operation => {
    const parsed = arm64Allocation.parse(line);
    if (parsed === null || !("operation" in parsed)) throw new Error(line);
    return parsed.operation;
  };
  const first = read(`cbz ${v(0)}, .L_a_1`), second = read(`cbz ${v(7)}, .L_b_2`);
  expect([first.virtualUses, first.target]).toEqual([[FIRST_VIRTUAL], ".L_a_1"]);
  expect([second.virtualUses, second.target]).toEqual([[FIRST_VIRTUAL + 7], ".L_b_2"]);
  expect(read(`add ${v(3)}, ${v(5)}, ${v(3)}`)).toMatchObject({ virtualUses: [FIRST_VIRTUAL + 3, FIRST_VIRTUAL + 5], virtualDefs: [FIRST_VIRTUAL + 3] });
  expect(read(`mov ${v(4)}, x19`).move).toEqual({ to: { virtual: FIRST_VIRTUAL + 4 }, from: { physical: 19 } });
});

test("a function that keeps nothing across a call saves nothing", () => {
  expect(allocate([`mov ${v(0)}, x0`, `lsl ${v(1)}, ${v(0)}, #1`, `mov x0, ${v(1)}`])).toEqual([
    "stp x29, x30, [sp, #-96]!", "mov x29, sp", "lsl x0, x0, #1", "mov sp, x29", "ldp x29, x30, [sp], #96",
  ]);
});

test("a value read after a call is in a register the call gives back, and the function gives it back too", () => {
  const text = allocate([`mov ${v(0)}, x0`, "bl _other", `add x0, x0, ${v(0)}`]);
  const kept = /mov (x\d+), x0/.exec(text.join("\n"))![1]!;
  expect(isCalleeSaved(kept)).toBe(true);
  expect(text).toContain(`str ${kept}, [x29, #16]`);
  expect(text).toContain(`ldr ${kept}, [x29, #16]`);
});

test("an argument already in place is not taken by a value made after it", () => {
  const text = allocate([`movz ${v(0)}, #7`, "movz x0, #1", "movz x1, #2", `add ${v(1)}, ${v(0)}, #3`, `mov x2, ${v(1)}`, "bl _other"]);
  expect(text.filter((line) => /^(movz|add|mov) x[01],/.test(line))).toEqual(["movz x0, #1", "movz x1, #2"]);
});

test("more values than registers: the rest is in the frame, at any distance", () => {
  for (const frameBytes of [0, 200, 5000, 70_000]) {
    const count = 60, body: string[] = [];
    for (let index = 0; index < count; index += 1) body.push(`movz ${v(index)}, #${String(index)}`);
    body.push("bl _other");
    for (let index = 0; index < count; index += 1) body.push(`add x0, x0, ${v(index)}`);
    const text = allocate(body, frameBytes);
    expect(text.filter((line) => /x\d{3,}/.test(line))).toEqual([]);
  }
});

test("the object of a pointer into it stays while the pointer does", () => {
  // The collector finds an object by its own address: with only `v1` left, nothing would hold it across the call.
  const text = allocate([`mov ${v(0)}, x0`, `add ${v(1)}, ${v(0)}, #40`, "bl _collects", `ldr x0, [${v(1)}]`]);
  const saved = text.filter((line) => line.includes("[x29, #")).join(" ");
  expect(new Set(saved.match(/x(19|2[0-8])\b/g)).size).toBe(2);
});

test("a value of a loop keeps its place while the loop runs", () => {
  allocate([
    `movz ${v(0)}, #0`, `movz ${v(1)}, #9`, "loop:", `movz ${v(2)}, #1`, `add ${v(0)}, ${v(0)}, ${v(2)}`, "bl _other",
    `sub ${v(1)}, ${v(1)}, #1`, `cbnz ${v(1)}, loop`, `mov x0, ${v(0)}`,
  ]);
});

test("random functions: every read finds its value", () => {
  let seed = 1;
  const pick = (below: number): number => { seed = (seed * 48271) % 2147483647; return seed % below; };
  for (let round = 0; round < 400; round += 1) {
    const values = 3 + pick(50), blocks = 1 + pick(8), body: string[] = [];
    for (let index = 0; index < values; index += 1) body.push(`movz ${v(index)}, #${String(index)}`);
    for (let block = 0; block < blocks; block += 1) {
      body.push(`.L${String(block)}:`);
      for (let count = pick(12); count > 0; count -= 1) {
        const a = v(pick(values)), b = v(pick(values)), c = v(pick(values));
        const one = pick(7);
        if (one === 0) body.push(`mov x0, ${a}`, `mov x1, ${b}`, "bl _other", `mov ${c}, x0`);
        else if (one === 1) body.push(`str ${a}, [${b}, #8]`);
        else if (one === 2) body.push(`ldr ${a}, [${b}, ${c}, lsl #3]`);
        else if (one === 3) body.push(`mov ${a}, ${b}`);
        else if (one === 4) body.push(`movk ${a}, #3, lsl #16`);
        else body.push(`add ${a}, ${b}, ${c}`);
      }
      if (pick(2) === 0) body.push(`cbnz ${v(pick(values))}, .L${String(pick(blocks))}`);
    }
    body.push(`mov x0, ${v(pick(values))}`);
    allocate(body, pick(3) * 160);
  }
});

test("the check says no to an allocation that loses a value", () => {
  const operation = (virtualUses: number[], virtualDefs: number[], uses = 0, defs = 0, clobbers = 0): Operation =>
    ({ uses, defs, clobbers, virtualUses, virtualDefs, flow: "next", target: null, move: null, derives: [] });
  const placed = (one: Operation, places: [number, number][]): PlacedOperation => ({ operation: one, line: "line", placeOf: new Map(places), loads: [], stores: [] });
  const whole = (operations: PlacedOperation[]): (() => void) => () => { checkAllocation(operations, [{ start: 0, end: operations.length - 1, next: [] }], 0, 0); };
  // Two values in one register.
  expect(whole([placed(operation([], [100]), [[100, 9]]), placed(operation([], [101]), [[101, 9]]), placed(operation([100], []), [[100, 9]])])).toThrow("x9 has x101, not x100");
  // A value in a register the call destroys.
  expect(whole([placed(operation([], [100]), [[100, 9]]), placed(operation([], [], 0, 1, 0x3ffff), []), placed(operation([100], []), [[100, 9]])])).toThrow("x9 has nothing, not x100");
  // An argument written over.
  expect(whole([placed(operation([], [], 0, 2), []), placed(operation([], [100]), [[100, 1]]), placed(operation([], [], 2), [])])).toThrow("x1 of the emitter was overwritten");
});
