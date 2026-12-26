import { afterAll, beforeAll, expect, test } from "bun:test";
import { allocateRegisters } from "./register-allocation";
import { FIRST_VIRTUAL, x86_64Allocation } from "./x86_64-allocation";

// Every allocation of these tests is checked symbolically: a read that does not find its value throws.
const before = process.env.NTSC_ASM_ALLOC_CHECK;
beforeAll(() => { process.env.NTSC_ASM_ALLOC_CHECK = "1"; });
afterAll(() => {
  if (before === undefined) delete process.env.NTSC_ASM_ALLOC_CHECK;
  else process.env.NTSC_ASM_ALLOC_CHECK = before;
});

const target = x86_64Allocation(false);
const allocate = (body: readonly string[], frameBytes = 0): string[] => allocateRegisters(body, frameBytes, target).filter((line) => line !== "");
const v = (index: number, part = ""): string => `%v${String(FIRST_VIRTUAL + index)}${part}`;

test("a function that keeps nothing across a call saves nothing", () => {
  const text = allocate([`movq %rdi, ${v(0)}`, `shlq $1, ${v(0)}`, `movq ${v(0)}, %rax`]);
  expect(text.slice(0, 2)).toEqual(["pushq %rbp", "movq %rsp, %rbp"]);
  expect(text.slice(-2)).toEqual(["movq %rbp, %rsp", "popq %rbp"]);
  expect(text.filter((line) => line.includes("(%rbp)") || line.includes("subq"))).toEqual([]);
});

test("a value read after a call is in a register the call gives back, and the function gives it back too", () => {
  const text = allocate([`movq %rdi, ${v(0)}`, "call _other", `addq ${v(0)}, %rax`], 8);
  const kept = /movq %rdi, (%r\w+)/.exec(text.join("\n"))![1]!;
  expect(kept).toMatch(/^%(rbx|r1[2-5])$/);
  expect(text).toContain(`movq ${kept}, -24(%rbp)`);
  expect(text).toContain(`movq -24(%rbp), ${kept}`);
  // The stack is 16-byte aligned at the call: the return address and rbp are 16 already.
  expect(text).toContain("subq $32, %rsp");
});

test("the part of a register a line names is the part of the register it got", () => {
  const text = allocate(["cmpq $3, %rdi", `setb ${v(0, "b")}`, `movzbq ${v(0, "b")}, ${v(0)}`, `movl $1, ${v(1, "d")}`, `addq ${v(1)}, ${v(0)}`, `movq ${v(0)}, %rax`]);
  expect(text.join("\n")).not.toContain("%v");
  expect(text.join("\n")).toMatch(/setb %\w+\nmovzbq %\w+, %\w+/);
});

test("a division keeps rax and rdx to itself", () => {
  const text = allocate([
    `movq %rdi, ${v(0)}`, `movq %rsi, ${v(1)}`, `movq $5, ${v(2)}`, `movq ${v(0)}, %rax`, "cqto", `idivq ${v(1)}`, `addq ${v(2)}, %rax`,
  ]);
  expect(/movq \$5, (%\w+)/.exec(text.join("\n"))![1]).not.toMatch(/%r[ad]x/);
});

test("numeric labels are told apart by where they are", () => {
  allocate([
    `movq $1, ${v(0)}`, "testq %rdi, %rdi", "jz 1f", `addq $1, ${v(0)}`, "1:", "testq %rsi, %rsi", "jz 1f", `addq $2, ${v(0)}`, "1:",
    "subq $1, %rsi", "jnz 1b", `movq ${v(0)}, %rax`,
  ]);
});

test("a call does not hold what the function received and nobody reads by name", () => {
  // Six arguments and the call-info register came in; nine values made before the first call still fit in registers.
  const body: string[] = [];
  for (let index = 0; index < 9; index += 1) body.push(`movq $${String(index)}, ${v(index)}`);
  for (let index = 1; index < 9; index += 1) body.push(`addq ${v(index)}, ${v(0)}`);
  const text = allocate([...body, `movq ${v(0)}, %rdi`, "call _other"]);
  expect(text.filter((line) => /^movq (\$\d+|%\w+), -\d+\(%rbp\)$/.test(line) && !/rbx|r1[2-5]/.test(line))).toEqual([]);
});

test("an instruction the table does not know stops the compilation", () => {
  expect(() => allocate([`frobq ${v(0)}, %rax`])).toThrow(/cannot read "frobq/);
  expect(() => allocate(["jmp *%rax"])).toThrow(/computed jump/);
  expect(() => allocate([`movb $1, ${v(0, "b")}`])).toThrow(/part of a register/);
});

test("on Windows a large frame touches each page on the way down", () => {
  const text = allocateRegisters(["call _other"], 10_000, x86_64Allocation(true));
  expect(text.filter((line) => line.startsWith("testq %rax,"))).toEqual(["testq %rax, -4096(%rsp)", "testq %rax, -8192(%rsp)"]);
});

test("random functions: every read finds its value", () => {
  let seed = 7;
  const pick = (below: number): number => { seed = (seed * 48271) % 2147483647; return seed % below; };
  for (let round = 0; round < 400; round += 1) {
    const values = 3 + pick(50), blocks = 1 + pick(8), body: string[] = [];
    for (let index = 0; index < values; index += 1) body.push(`movq $${String(index)}, ${v(index)}`);
    for (let block = 0; block < blocks; block += 1) {
      body.push(`.L${String(block)}:`);
      for (let count = pick(12); count > 0; count -= 1) {
        const a = v(pick(values)), b = v(pick(values)), c = v(pick(values));
        const one = pick(8);
        if (one === 0) body.push(`movq ${a}, %rdi`, `movq ${b}, %rsi`, "call _other", `movq %rax, ${c}`);
        else if (one === 1) body.push(`movq ${a}, 8(${b})`);
        else if (one === 2) body.push(`movq (${b}, ${c}, 8), ${a}`);
        else if (one === 3) body.push(`movq ${a}, ${b}`);
        else if (one === 4) body.push(`movq ${a}, %rax`, "cqto", `idivq ${b}`, `movq %rdx, ${c}`);
        else if (one === 5) body.push(`movq ${a}, %rcx`, `shlq %cl, ${b}`);
        else if (one === 6) body.push(`cmpq ${a}, ${b}`, `setl ${c}b`, `movzbq ${c}b, ${c}`);
        else body.push(`addq ${a}, ${b}`);
      }
      if (pick(2) === 0) body.push(`testq ${v(pick(values))}, ${v(pick(values))}`, `jnz .L${String(pick(blocks))}`);
    }
    body.push(`movq ${v(pick(values))}, %rax`);
    expect(allocate(body, pick(3) * 160).join("\n")).not.toContain("%v");
  }
});
