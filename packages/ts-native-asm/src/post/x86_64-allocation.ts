/** O que a alocação de registradores precisa saber do x86_64 (texto AT&T, chamada SysV por dentro em todos os sistemas). */
import type { AllocationTarget, Flow, Operation, ParsedLine, Place } from "./register-allocation";

/** Virtuais são `%v100` em diante; `%v100d`, `%v100w` e `%v100b` são os seus 32, 16 e 8 bits de baixo. */
export const FIRST_VIRTUAL = 100;
const VIRTUAL = /%v(\d+)([dwb]?)\b/g;

/** O número é o do processador. rsp e rbp ficam fora de toda máscara: ninguém os recebe. */
const WHOLE = ["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi"] as const;
const PARTS: Readonly<Record<"d" | "w" | "b", readonly string[]>> = {
  d: ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi"],
  w: ["ax", "cx", "dx", "bx", "sp", "bp", "si", "di"],
  b: ["al", "cl", "dl", "bl", "spl", "bpl", "sil", "dil"],
};
function spell(register: number, part: string): string {
  if (register >= 8) return `%r${String(register)}${part}`;
  return `%${part === "d" || part === "w" || part === "b" ? PARTS[part][register]! : WHOLE[register]!}`;
}
const NUMBER_OF = new Map<string, number>();
for (let register = 0; register < 16; register += 1) for (const part of ["", "d", "w", "b"]) NUMBER_OF.set(spell(register, part), register);

const RAX = 0, RCX = 1, RDX = 2, RBX = 3, RSP = 4, RBP = 5, RSI = 6, RDI = 7;
const maskOf = (registers: readonly number[]): number => registers.reduce((mask, register) => mask | (1 << register), 0);
const FRAME = maskOf([RSP, RBP]);
const ARGUMENTS = maskOf([RDI, RSI, RDX, RCX, 8, 9]);
/** O bloco `{this, argc}` da chamada viaja em r10 (`bindCallInfo`). */
const CALL_INFO = 1 << 10;
/** Alvo da chamada indireta à ABI da Microsoft (`emitWindowsHostCall`). */
const HOST_TARGET = 1 << 11;
const VOLATILE = [11, 10, RAX, RCX, RDX, RSI, RDI, 8, 9];
const CALLEE_SAVED = [RBX, 12, 13, 14, 15];
/** O Windows só cresce a pilha uma página por vez, pela página de guarda. */
const PAGE = 4096;

interface Registers {
  mask: number;
  readonly virtuals: number[];
}
const none = (): Registers => ({ mask: 0, virtuals: [] });

function addRegisters(text: string, into: Registers): void {
  for (const [name] of text.matchAll(/%\w+/g)) {
    const virtual = /^%v(\d+)[dwb]?$/.exec(name);
    if (virtual !== null) {
      const number = Number(virtual[1]);
      if (!into.virtuals.includes(number)) into.virtuals.push(number);
      continue;
    }
    const register = NUMBER_OF.get(name);
    if (register !== undefined) into.mask |= (1 << register) & ~FRAME;
    else if (!/^%(xmm\d+|rip|st)$/.test(name)) throw new Error(`register ${name}`);
  }
}

function operandsOf(text: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === "," && depth === 0) {
      out.push(text.slice(from, index).trim());
      from = index + 1;
    }
  }
  const last = text.slice(from).trim();
  if (last.length > 0) out.push(last);
  return out;
}

/** O último operando só é escrito; o que ele tinha não importa. */
const WRITES = /^(mov(q|l|abs|absq|slq|swq|sbq|swl|sbl|zwl|zbl|zwq|zbq|sd|ss|d|apd|aps|dqu|dqa|upd|ups|msk\w+)?|lea[ql]?|set\w+|cvt\w+|round\w+|bs[fr]q|[lt]zcntq|popcntq)$/;
/** Lê e escreve o último operando. */
const CHANGES = /^((add|sub|and|or|xor|adc|sbb|imul|shl|sal|sar|shr|rol|ror|btc|btr|bts)[qlwb]|(inc|dec|neg|not|bswap)[ql]?|cmov\w+)$/;
/** Só leem. */
const READS = /^((cmp|test|bt)[qlwb]|push[q]?|u?comis[sd])$/;
/** Entre registradores xmm, ou da memória para eles. */
const VECTOR = /^((add|sub|mul|div|sqrt|max|min)[sp][sd]|(and|andn|or|xor|unpckl|unpckh|shuf)p[sd]|p[a-z0-9]+|v[a-z0-9]+)$/;
const POINTER = /^((add|sub|and|or|xor)q)$/;

const cache = new Map<string, Operation>();

function operationOf(line: string): Operation {
  const space = line.search(/\s/);
  const op = space < 0 ? line : line.slice(0, space);
  const operands = space < 0 ? [] : operandsOf(line.slice(space));
  const uses = none(), defs = none();
  const last = operands[operands.length - 1] ?? "";
  const lastIsRegister = last.startsWith("%");
  let clobbers = 0, implicit = 0, flow: Flow = "next", target: string | null = null;
  let move: Operation["move"] = null;
  const derives: { to: number; from: number }[] = [];
  const read = (texts: readonly string[]): void => { for (const text of texts) addRegisters(text, uses); };

  if (op === "call" || op === "callq") {
    if (last.startsWith("*")) read([last]);
    // `al` (quantos vetores leva uma chamada variádica) é escrito na linha de cima: nada cabe no meio.
    implicit = (ARGUMENTS | CALL_INFO) & ~uses.mask;
    uses.mask |= ARGUMENTS | CALL_INFO | (last.startsWith(".L_host_call_") ? HOST_TARGET : 0);
    defs.mask = 1 << RAX;
    clobbers = maskOf(VOLATILE);
  } else if (op === "syscall") {
    uses.mask = ARGUMENTS | CALL_INFO | (1 << RAX);
    defs.mask = 1 << RAX;
    clobbers = maskOf([RCX, 11]);
  } else if (op === "ret" || op === "retq") {
    uses.mask = 1 << RAX;
    flow = "return";
  } else if (op === "ud2" || op === "int3" || op === "hlt") flow = "trap";
  else if (/^j\w+$/.test(op)) {
    if (last.startsWith("*")) throw new Error("computed jump");
    flow = op === "jmp" ? "jump" : "branch";
    target = last;
  } else if (op === "cqto" || op === "cqo") {
    uses.mask = 1 << RAX;
    defs.mask = 1 << RDX;
  } else if (/^(i?div|mul)q$/.test(op) || (op === "imulq" && operands.length === 1)) {
    read(operands);
    uses.mask |= op.endsWith("divq") ? (1 << RAX) | (1 << RDX) : 1 << RAX;
    defs.mask = (1 << RAX) | (1 << RDX);
  } else if (op === "pop" || op === "popq") addRegisters(last, lastIsRegister ? defs : uses);
  else if (READS.test(op) || op === "prefetcht0") read(operands);
  else if (op === "movb" || op === "movw") {
    read(operands.slice(0, -1));
    if (/^%v/.test(last)) throw new Error("part of a register");
    addRegisters(last, lastIsRegister ? defs : uses);
  } else if (WRITES.test(op)) {
    read(operands.slice(0, -1));
    addRegisters(last, lastIsRegister ? defs : uses);
  } else if (op === "imulq" && operands.length === 3) {
    read(operands.slice(0, 2));
    addRegisters(last, defs);
  } else if (CHANGES.test(op)) {
    // `xorq %r, %r` faz um zero, sem ler nada.
    const zero = /^xor[ql]$/.test(op) && operands[0] === last;
    if (!zero) read(operands);
    if (lastIsRegister) addRegisters(last, defs);
  } else if (VECTOR.test(op) && (last.startsWith("%xmm") || !lastIsRegister)) read(operands);
  else throw new Error(`instruction ${op}`);

  const whole = /^%v(\d+)$/;
  const placeOf = (text: string): Place | null => {
    const virtual = whole.exec(text);
    if (virtual !== null) return { virtual: Number(virtual[1]) };
    const register = WHOLE.some((name) => `%${name}` === text) || /^%r\d+$/.test(text) ? NUMBER_OF.get(text) : undefined;
    return register === undefined || (FRAME & (1 << register)) !== 0 ? null : { physical: register };
  };
  if ((op === "movq" || op === "mov") && operands.length === 2) {
    const from = placeOf(operands[0]!), to = placeOf(last);
    if (from !== null && to !== null) move = { to, from };
  }
  if (POINTER.test(op) || op === "leaq" || op === "lea") {
    for (const to of defs.virtuals) for (const from of uses.virtuals) derives.push({ to, from });
  }
  return { uses: uses.mask, implicit, defs: defs.mask, clobbers: clobbers & ~defs.mask, virtualUses: uses.virtuals, virtualDefs: defs.virtuals, flow, target, move, derives };
}

function parse(raw: string): ParsedLine {
  const line = raw.trim();
  if (line.length === 0 || line.startsWith("#") || line.startsWith("//")) return null;
  if (line.endsWith(":")) return { label: line.slice(0, -1) };
  let operation = cache.get(line);
  if (operation === undefined) {
    try {
      operation = operationOf(line);
    } catch (error) {
      throw new Error(`[ts-native-asm] register allocation cannot read "${line}" (${error instanceof Error ? error.message : String(error)})`);
    }
    if (cache.size > 100_000) cache.clear();
    cache.set(line, operation);
  }
  return { operation };
}

const aligned = (bytes: number): number => (bytes + 15) & ~15;
const slotAt = (frameBytes: number, slot: number): string => `${String(-(aligned(frameBytes) + (slot + 1) * 8))}(%rbp)`;

/** Os salvos ficam abaixo das posições: o que o corpo lê acima e abaixo de rbp não muda de lugar. */
export function x86_64Allocation(guardPages: boolean): AllocationTarget {
  return {
    allocatable: [...VOLATILE, ...CALLEE_SAVED],
    calleeSaved: maskOf(CALLEE_SAVED),
    scratch: [],
    liveIn: ARGUMENTS | CALL_INFO,
    liveOut: 1 << RAX,
    parse,
    rewrite: (line, physical) => line.replace(VIRTUAL, (_, digits: string, part: string) => spell(physical(Number(digits)), part)),
    isSelfMove(line) {
      const match = /^\s*movq? (%r\w+), (%r\w+)\s*$/.exec(line);
      return match !== null && match[1] === match[2];
    },
    loadSlot: (register, frameBytes, slot) => [`movq ${slotAt(frameBytes, slot)}, ${spell(register, "")}`],
    storeSlot: (register, _address, frameBytes, slot) => [`movq ${spell(register, "")}, ${slotAt(frameBytes, slot)}`],
    prologue(frameBytes, slots, saved) {
      const bytes = aligned(aligned(frameBytes) + (slots + saved.length) * 8);
      const out = ["pushq %rbp", "movq %rsp, %rbp"];
      if (guardPages) for (let page = PAGE; page <= bytes; page += PAGE) out.push(`testq %rax, ${String(-page)}(%rsp)`);
      if (bytes > 0) out.push(`subq $${String(bytes)}, %rsp`);
      return [...out, ...saved.map((register, index) => `movq ${spell(register, "")}, ${slotAt(frameBytes, slots + index)}`)];
    },
    epilogue: (saved, frameBytes, slots) => [
      ...saved.map((register, index) => `movq ${slotAt(frameBytes, slots + index)}, ${spell(register, "")}`), "movq %rbp, %rsp", "popq %rbp",
    ],
  };
}
