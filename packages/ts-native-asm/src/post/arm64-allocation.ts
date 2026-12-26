/** O que a alocação de registradores precisa saber do arm64. */
import { CALL_CLOBBER, parseArm64Line } from "./arm64-parse";
import type { AllocationTarget, Operation, ParsedLine, Place } from "./register-allocation";

/** Virtuais são `x100` em diante: três dígitos os separam dos físicos, na forma `x` e na `w`. */
export const FIRST_VIRTUAL = 100;
/** Físicos que emprestam o nome a um virtual enquanto o parser de linha lê a instrução. */
const STAND_INS = [9, 10, 11, 12, 13, 14, 15, 19, 20, 21, 22, 23];

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const maskOf = (registers: readonly number[]): number => registers.reduce((mask, register) => mask | (1 << register), 0);
const FRAME = 1 << 29;
const CALLEE_SAVED = range(19, 28);
/** Espaço dos salvos entre o par x29/x30 e os argumentos de pilha: o corpo lê estes em `x29 + 96`. */
const FRAME_RECORD = 96;

const isWord = (code: number): boolean => code >= 48 && code <= 57 || code >= 97 && code <= 122 || code >= 65 && code <= 90 || code === 95;

/** Troca o número de cada virtual da linha (`x100`, `w100`). É a passagem que toda linha do programa faz: um laço, sem expressão regular. */
function renumber(line: string, numberOf: (virtual: number) => string | number): string {
  let out = "", from = 0;
  for (let at = 0; at < line.length - 3; at += 1) {
    const code = line.charCodeAt(at);
    if (code !== 120 && code !== 119 || at > 0 && isWord(line.charCodeAt(at - 1))) continue;
    let end = at + 1, virtual = 0;
    for (; end < line.length; end += 1) {
      const digit = line.charCodeAt(end) - 48;
      if (digit < 0 || digit > 9) break;
      virtual = virtual * 10 + digit;
    }
    if (end - at < 4 || end < line.length && isWord(line.charCodeAt(end))) continue;
    out += line.slice(from, at + 1) + numberOf(virtual);
    from = end;
    at = end - 1;
  }
  return from === 0 ? line : out + line.slice(from);
}

/** O que a instrução faz, com os virtuais contados pela ordem em que ela os cita. */
function operationOf(line: string): Operation | string {
  const virtuals: number[] = [];
  const mentioned = new Set(Array.from(line.matchAll(/\b[xw](\d{1,2})\b/g), (match) => Number(match[1])));
  const free = STAND_INS.filter((register) => !mentioned.has(register));
  const text = renumber(line, (virtual) => {
    let index = virtuals.indexOf(virtual);
    if (index < 0) index = virtuals.push(virtual) - 1;
    return free[index]!;
  });
  const parsed = parseArm64Line(text);
  if (parsed.kind !== "insn") return parsed.kind === "reject" ? parsed.reason : parsed.kind;
  const { insn } = parsed;
  const placeOf = (mask: number): Place => {
    const register = 31 - Math.clz32(mask);
    const index = free.indexOf(register);
    return index >= 0 && index < virtuals.length ? { virtual: virtuals[index]! } : { physical: register };
  };
  const virtualsIn = (mask: number): number[] => virtuals.filter((_, index) => (mask & (1 << free[index]!)) !== 0);
  const standIns = maskOf(free.slice(0, virtuals.length));
  const call = insn.flow === "call";
  const derives: { to: number; from: number }[] = [];
  if (insn.derive !== null) {
    for (const to of virtualsIn(insn.derive.dst)) for (const from of virtualsIn(insn.derive.srcs)) derives.push({ to, from });
  }
  return {
    uses: insn.uses & ~standIns & ~FRAME,
    defs: call ? 1 : insn.defs & ~standIns & ~FRAME,
    clobbers: call ? CALL_CLOBBER : 0,
    virtualUses: virtualsIn(insn.uses),
    virtualDefs: virtualsIn(call ? 0 : insn.defs),
    flow: call ? "next" : insn.flow,
    target: insn.target,
    move: insn.copy === null || insn.op !== "mov" ? null : { to: placeOf(insn.copy.dst), from: placeOf(insn.copy.src) },
    derives,
  };
}

/**
 * A forma de uma linha: o texto com `x100`, `x101`... na ordem em que os virtuais aparecem, e um rótulo só para todos os desvios. As formas
 * são poucos milhares num programa de milhões de linhas, e só elas passam pelo parser.
 */
const shapes = new Map<string, Operation>();
const ANY_LABEL = ".L", LABEL = /^[.\w$@]+$/;

function isBranch(line: string): boolean {
  const first = line.charCodeAt(0);
  // cbz, cbnz, tbz, tbnz, b, b.cond
  return (first === 99 || first === 116) && line.charCodeAt(1) === 98 || first === 98 && (line.charCodeAt(1) === 32 || line.charCodeAt(1) === 46);
}

function parse(raw: string): ParsedLine {
  const line = raw.trim();
  if (line.length === 0 || line.startsWith("//") || line.startsWith(";")) return null;
  if (line.endsWith(":")) return { label: line.slice(0, -1) };
  const virtuals: number[] = [];
  let shape = renumber(line, (virtual) => {
    let index = virtuals.indexOf(virtual);
    if (index < 0) index = virtuals.push(virtual) - 1;
    return FIRST_VIRTUAL + index;
  });
  let target: string | null = null;
  if (isBranch(line)) {
    const at = shape.lastIndexOf(" ") + 1, label = shape.slice(at);
    if (LABEL.test(label)) {
      target = label;
      shape = shape.slice(0, at) + ANY_LABEL;
    }
  }
  let known = shapes.get(shape);
  if (known === undefined) {
    const operation = operationOf(shape);
    if (typeof operation === "string") throw new Error(`[ts-native-asm] register allocation cannot read "${line}" (${operation})`);
    if (shapes.size > 100_000) shapes.clear();
    shapes.set(shape, operation);
    known = operation;
  }
  if (virtuals.length === 0 && target === null) return { operation: known };
  const number = (index: number): number => virtuals[index - FIRST_VIRTUAL]!;
  const place = (one: Place): Place => "virtual" in one ? { virtual: number(one.virtual) } : one;
  const { move } = known;
  return { operation: {
    uses: known.uses, defs: known.defs, clobbers: known.clobbers,
    virtualUses: known.virtualUses.map(number), virtualDefs: known.virtualDefs.map(number),
    flow: known.flow, target: target ?? known.target,
    move: move === null ? null : { to: place(move.to), from: place(move.from) },
    derives: known.derives.length === 0 ? known.derives : known.derives.map(({ to, from }) => ({ to: number(to), from: number(from) })),
  } };
}

function pairs(op: "stp" | "ldp", saved: readonly number[]): string[] {
  const out: string[] = [];
  for (let index = 0; index < saved.length; index += 2) {
    const offset = 16 + index * 8, second = saved[index + 1];
    out.push(second === undefined
      ? `${op === "stp" ? "str" : "ldr"} x${saved[index]}, [x29, #${offset}]`
      : `${op} x${saved[index]}, x${second}, [x29, #${offset}]`);
  }
  return out;
}

const alignedFrame = (bytes: number): number => (bytes + 15) & ~15;

function constant(register: number, value: number): string[] {
  const out = [`movz x${register}, #${value & 0xffff}`];
  if (value > 0xffff) out.push(`movk x${register}, #${value >>> 16}, lsl #16`);
  return out;
}

/** Endereço de uma posição: direto da base, ou montado em `register`. */
function slotAddress(register: number, frameBytes: number, slot: number): { readonly setup: readonly string[]; readonly operand: string } {
  const distance = alignedFrame(frameBytes) + (slot + 1) * 8;
  if (distance <= 256) return { setup: [], operand: `[x29, #-${distance}]` };
  if (distance <= 4095) return { setup: [`sub x${register}, x29, #${distance}`], operand: `[x${register}]` };
  return { setup: [...constant(register, distance), `sub x${register}, x29, x${register}`], operand: `[x${register}]` };
}

export const arm64Allocation: AllocationTarget = {
  allocatable: [...range(9, 15), ...range(0, 7), ...CALLEE_SAVED],
  calleeSaved: maskOf(CALLEE_SAVED),
  scratch: [16, 17],
  liveIn: maskOf(range(0, 8)),
  liveOut: 1,
  parse,
  rewrite: renumber,
  isSelfMove(line) {
    if (!line.includes("mov ")) return false;
    const match = /^\s*mov (x\d+), (x\d+)\s*$/.exec(line);
    return match !== null && match[1] === match[2];
  },
  loadSlot(register, frameBytes, slot) {
    const { setup, operand } = slotAddress(register, frameBytes, slot);
    return [...setup, `${operand.startsWith("[x29") ? "ldur" : "ldr"} x${register}, ${operand}`];
  },
  storeSlot(register, address, frameBytes, slot) {
    const near = slotAddress(0, frameBytes, slot);
    if (near.setup.length === 0) return [`stur x${register}, ${near.operand}`];
    if (address === null) return null;
    const { setup, operand } = slotAddress(address, frameBytes, slot);
    return [...setup, `str x${register}, ${operand}`];
  },
  prologue(frameBytes, slots, saved) {
    const bytes = alignedFrame(alignedFrame(frameBytes) + slots * 8);
    return [
      `stp x29, x30, [sp, #-${FRAME_RECORD}]!`, "mov x29, sp", ...pairs("stp", saved),
      ...(bytes === 0 ? [] : bytes <= 4095 ? [`sub sp, sp, #${bytes}`] : [...constant(16, bytes), "sub sp, sp, x16"]),
    ];
  },
  epilogue: (saved) => ["mov sp, x29", ...pairs("ldp", saved), `ldp x29, x30, [sp], #${FRAME_RECORD}`],
};
