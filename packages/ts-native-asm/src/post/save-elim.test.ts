import { describe, expect, test } from "bun:test";
import { parseArm64Line } from "./arm64-parse";
import { applySaveElim, analyzeSaveElim, type SaveElimAnalysis } from "./save-elim";

const PROLOGUE = [
  "stp x29, x30, [sp, #-16]!",
  "stp x19, x20, [sp, #-16]!",
  "mov x29, sp",
  "sub sp, sp, #64",
];
const EPILOGUE = ["mov sp, x29", "ldp x19, x20, [sp], #16", "ldp x29, x30, [sp], #16", "ret"];

const save = (regs: readonly number[]): string[] => regs.map((r) => `str x${r}, [sp, #-16]!`);
const restore = (regs: readonly number[]): string[] => [...regs].reverse().map((r) => `ldr x${r}, [sp], #16`);
const fn = (...body: string[]): string[] => [...PROLOGUE, ...body, ...EPILOGUE];

function analyze(lines: string[]): SaveElimAnalysis {
  const result = analyzeSaveElim(lines);
  if (!result.ok) throw new Error(`rejeitada: ${result.reason}`);
  return result;
}
const removedRegs = (a: SaveElimAnalysis): number[] =>
  a.removable.map((p) => 31 - Math.clz32(p.reg)).sort((x, y) => x - y);
const ALL = [9, 10, 11, 12, 13, 14, 15];

describe("save-elim", () => {
  test("registrador morto depois da chamada: todos os pares saem", () => {
    const lines = fn("movz x9, #1", ...save(ALL), "bl _helper", ...restore(ALL), "mov x0, x1");
    expect(removedRegs(analyze(lines))).toEqual(ALL);
  });

  test("vivo atraves da chamada: o par fica, os outros saem", () => {
    const lines = fn("movz x9, #1", ...save(ALL), "bl _helper", ...restore(ALL), "add x0, x9, #1");
    expect(removedRegs(analyze(lines))).toEqual([10, 11, 12, 13, 14, 15]);
  });

  test("laco com aresta de volta: leitura no proximo giro mantem o par", () => {
    const lines = fn(
      "movz x10, #0",
      ".L_loop:",
      "add x0, x10, #1", // le x10 no inicio do laco
      ...save([10, 11]),
      "bl _helper",
      ...restore([10, 11]),
      "cbnz x0, .L_loop",
    );
    expect(removedRegs(analyze(lines))).toEqual([11]);
  });

  test("laco em que o registrador e escrito antes de qualquer leitura: sai", () => {
    const lines = fn(
      ".L_loop:",
      "movz x10, #7",
      ...save([10]),
      "bl _helper",
      ...restore([10]),
      "cbnz x0, .L_loop",
    );
    expect(removedRegs(analyze(lines))).toEqual([10]);
  });

  test("desvio condicional: leitura em apenas um dos caminhos mantem o par", () => {
    const lines = fn(
      ...save([9, 10]),
      "bl _helper",
      ...restore([9, 10]),
      "cbnz x0, .L_then",
      "movz x9, #0",
      "b .L_end",
      ".L_then:",
      "mov x0, x10",
      ".L_end:",
    );
    // x9 e reescrito no ramo sem leitura e nao e lido no outro; x10 e lido em .L_then
    expect(removedRegs(analyze(lines))).toEqual([9]);
  });

  test("restore em registrador diferente do push nao e salvamento", () => {
    const lines = fn("movz x9, #1", "str x9, [sp, #-16]!", "bl _helper", "ldr x10, [sp], #16", "mov x0, x10");
    expect(analyze(lines).removable).toHaveLength(0);
  });

  test("argumento implicito de helper: a leitura declarada mantem o registrador vivo ate o bl", () => {
    // x12 e lido pelo helper SEGUINTE (argumento implicito); sem o modelo ele pareceria morto depois do restore.
    const body = [...save([12]), "bl _first", ...restore([12]), "bl _second"];
    expect(removedRegs(analyze(fn(...body)))).toEqual([12]);
    const modeled = analyzeSaveElim(fn(...body), { implicitUses: new Map([["_second", 1 << 12]]) });
    if (!modeled.ok) throw new Error(modeled.reason);
    expect(modeled.removable).toHaveLength(0);
  });

  test("acesso [sp,#imm] ao slot do push bloqueia o par; dentro da area alocada depois, nao", () => {
    const touching = fn(...save([9]), "sub sp, sp, #32", "str x0, [sp, #40]", "add sp, sp, #32", ...restore([9]));
    expect(analyze(touching).removable).toHaveLength(0);
    const inside = fn(...save([9]), "sub sp, sp, #32", "str x0, [sp, #24]", "add sp, sp, #32", ...restore([9]));
    expect(removedRegs(analyze(inside))).toEqual([9]);
  });

  test("free de sp que descarta o slot sem pop bloqueia o par", () => {
    const lines = fn(...save([9]), "add sp, sp, #16");
    expect(analyze(lines).removable).toHaveLength(0);
  });

  test("ponteiro derivado vivo atraves da chamada mantem a base (regra do GC)", () => {
    const lines = fn(
      "add x19, x10, #8", // x19 (callee-saved) e interior de x10
      ...save([10]),
      "bl _helper",
      ...restore([10]),
      "ldr x0, [x19]",
    );
    expect(analyze(lines).removable).toHaveLength(0);
  });

  test("setjmp: o par morto sai e o vivo fica", () => {
    const lines = fn(...save([9, 10]), "bl _setjmp", ...restore([9, 10]), "cbnz x0, .L_catch", "mov x0, x10", ".L_catch:");
    expect(removedRegs(analyze(lines))).toEqual([9]);
  });

  test("funcao com forma nao modelada e rejeitada inteira", () => {
    for (const bad of ["str x15, [sp, x13, lsl #3]", "sub sp, sp, x11", ".quad 5", "add x0, sp, x1", "frobnicate x1"]) {
      const result = analyzeSaveElim(fn(...save([9]), bad, ...restore([9])));
      expect(result.ok).toBe(false);
    }
  });

  test("juncao com pilhas diferentes rejeita a funcao", () => {
    const lines = fn("cbnz x0, .L_a", "str x9, [sp, #-16]!", ".L_a:", ...restore([9]));
    expect(analyzeSaveElim(lines).ok).toBe(false);
  });

  test("apply: comprimento estavel, push e pop viram vazio, veneno no lugar do restore", () => {
    const lines = fn(...save([9, 10]), "bl _helper", ...restore([9, 10]), "mov x0, x1");
    const analysis = analyze(lines);
    const plain = applySaveElim(lines, analysis, false);
    expect(plain).toHaveLength(lines.length);
    expect(plain.filter((l) => l === "")).toHaveLength(4);
    const poisoned = applySaveElim(lines, analysis, true);
    expect(poisoned.filter((l) => l.startsWith("movz x") && l.includes("0xdead"))).toHaveLength(2);
    expect(poisoned.filter((l) => l === "")).toHaveLength(2);
  });

  test("o corpo novo e subsequencia do antigo (sem veneno)", () => {
    const lines = fn("movz x9, #1", ...save(ALL), "bl _helper", ...restore(ALL), "add x0, x9, #1");
    const after = applySaveElim(lines, analyze(lines), false).filter((l) => l !== "");
    let at = 0;
    for (const line of lines) if (line === after[at]) at += 1;
    expect(at).toBe(after.length);
  });
});

describe("arm64-parse", () => {
  test("reconhece prologo/epilogo e formas de pilha", () => {
    const kinds = [
      ["stp x29, x30, [sp, #-16]!", "push"],
      ["mov x29, sp", "frame"],
      ["sub sp, sp, #3648", "alloc"],
      ["str x0, [sp, #16]", "access"],
      ["add x8, sp, #208", "address"],
      ["mov sp, x29", "reset"],
      ["ldr x9, [sp], #16", "pop"],
    ] as const;
    for (const [text, kind] of kinds) {
      const parsed = parseArm64Line(text);
      expect(parsed.kind === "insn" ? parsed.insn.stack.kind : parsed.kind).toBe(kind);
    }
  });

  test("bl mata x0-x17 e le x0-x8; ret le x0 e os callee-saved", () => {
    const bl = parseArm64Line("bl _f");
    const ret = parseArm64Line("ret");
    if (bl.kind !== "insn" || ret.kind !== "insn") throw new Error("esperava instrucoes");
    expect(bl.insn.defs & (1 << 9)).not.toBe(0);
    expect(bl.insn.defs & (1 << 19)).toBe(0);
    expect(bl.insn.uses & 1).toBe(1);
    expect(ret.insn.uses & (1 << 9)).toBe(0);
    expect(ret.insn.uses & (1 << 19)).not.toBe(0);
  });
});
