/**
 * Parser de texto asm arm64 para os passes pos-emissao (`post/`).
 *
 * Cada linha vira um `Arm64Insn` com o que o passe precisa: registradores LIDOS e ESCRITOS (mascara sobre
 * x0..x30), o fluxo de controle e o efeito sobre a pilha. O contrato e FECHADO: toda forma que o parser nao
 * modela devolve `reject` com um motivo, e o passe deixa a funcao INTEIRA intacta. Nunca se adivinha o efeito
 * de uma instrucao.
 *
 * Mascara: bit n = xn (n = 0..30). sp, xzr e os registradores de ponto flutuante ficam fora (FP e sempre
 * caller-saved neste ABI e nenhum passe aqui mexe nele).
 */

export const ALL_GP = 0x7fffffff;

export function gpBit(n: number): number {
  return 1 << n;
}

/** x0..x17: o que um `bl` destroi (AAPCS64 caller-saved, mais x16/x17 dos veneers). */
export const CALL_CLOBBER = ((1 << 18) - 1) | (1 << 30);
/** O que `ret` le: x0 (resultado), callee-saved x19..x28, x29 e x30. */
export const RET_USES = 1 | (((1 << 12) - 1) << 19);
/** x0..x8: argumentos e o x8 do bloco de chamada (`bindCallInfo`) / resultado indireto. */
export const CALL_ARG_USES = (1 << 9) - 1;

export type Flow = "next" | "jump" | "branch" | "call" | "return" | "trap";

export type StackEffect =
  | { readonly kind: "none" }
  /** `str|stp R, [sp, #-16]!`: um slot de 16 bytes. `single` e o x9..x15 de 64 bits (candidato a remocao). */
  | { readonly kind: "push"; readonly regs: readonly string[]; readonly single: number | null }
  | { readonly kind: "pop"; readonly regs: readonly string[]; readonly single: number | null }
  | { readonly kind: "alloc"; readonly bytes: number }
  | { readonly kind: "free"; readonly bytes: number }
  /** `[sp, #offset]` sem writeback: leitura/escrita de `size` bytes numa posicao fixa a partir de sp. */
  | { readonly kind: "access"; readonly offset: number; readonly size: number }
  /** Endereco de sp escapa para um registrador (`add x8, sp, #imm`); `null` = limite desconhecido. */
  | { readonly kind: "address"; readonly offset: number | null }
  /** `mov x29, sp`: fixa a base do frame. */
  | { readonly kind: "frame" }
  /** `mov sp, x29`: volta a pilha para a base do frame. */
  | { readonly kind: "reset" };

export interface Arm64Insn {
  readonly text: string;
  readonly op: string;
  readonly uses: number;
  readonly defs: number;
  readonly flow: Flow;
  /** Rotulo alvo de `b`, `b.cond`, `cbz`, `tbz`. */
  readonly target: string | null;
  /** Simbolo de `bl`; `null` em `blr`. */
  readonly callee: string | null;
  readonly stack: StackEffect;
  /** Menor deslocamento visto a partir de x29 (negativo = dentro do frame), ou `null`. */
  readonly frameOffset: number | null;
  /** `add|sub xD, xB, ...` com D != B: D pode ser um ponteiro derivado de B (regra I2 do GC). */
  readonly derive: { readonly dst: number; readonly srcs: number } | null;
  /** `mov xD, xS` registrador-registrador. */
  readonly copy: { readonly dst: number; readonly src: number } | null;
}

export type ParsedLine =
  | { readonly kind: "skip" }
  | { readonly kind: "label"; readonly name: string }
  | { readonly kind: "insn"; readonly insn: Arm64Insn }
  | { readonly kind: "reject"; readonly reason: string };

interface Reg {
  readonly cls: "gp" | "fp" | "sp" | "zr";
  readonly n: number;
  /** 64 bits (x/sp) vs 32 (w). */
  readonly wide: boolean;
}

const GP_TOKEN = /^([xw])(\d{1,2})$/;
const FP_TOKEN = /^[bhsdq]\d{1,2}$/;

function parseReg(token: string): Reg | null {
  const m = GP_TOKEN.exec(token);
  if (m !== null) {
    const n = Number(m[2] ?? "");
    if (n > 30) return null;
    return { cls: "gp", n, wide: m[1] === "x" };
  }
  if (token === "xzr") return { cls: "zr", n: 31, wide: true };
  if (token === "wzr") return { cls: "zr", n: 31, wide: false };
  if (token === "sp") return { cls: "sp", n: 31, wide: true };
  if (token === "wsp") return { cls: "sp", n: 31, wide: false };
  if (FP_TOKEN.test(token)) return { cls: "fp", n: Number(token.slice(1)), wide: token[0] === "d" || token[0] === "q" };
  return null;
}

function parseImm(token: string): number | null {
  if (!token.startsWith("#")) return null;
  const body = token.slice(1);
  if (!/^-?(0x[0-9a-fA-F]+|\d+)$/.test(body)) return null;
  return Number(body);
}

/** Separa por virgulas de topo (fora de `[...]`). */
function splitOperands(rest: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of rest) {
    if (ch === "[") depth += 1;
    if (ch === "]") depth -= 1;
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim().length > 0) out.push(current.trim());
  return out;
}

const ALU_OPS: ReadonlySet<string> = new Set([
  "add", "sub", "and", "orr", "eor", "lsl", "lsr", "asr", "ror", "mul", "sdiv", "udiv", "mvn", "neg", "sxtw", "sxtb",
  "sxth", "uxtw", "uxtb", "uxth", "mov", "movz", "movn", "adrp", "cset", "csetm", "csel", "csinc", "csinv", "csneg",
  "cinc", "cneg", "madd", "msub", "mneg", "smull", "umull", "smulh", "umulh", "clz", "rbit", "rev", "bic", "orn", "eon",
  "ubfx", "sbfx", "ubfiz", "sbfiz", "adds", "subs", "ands", "bics", "negs",
]);
/** dst tambem e LIDO (preserva os outros bits). */
const RMW_OPS: ReadonlySet<string> = new Set(["movk", "bfi", "bfxil", "bfm"]);
const CMP_OPS: ReadonlySet<string> = new Set(["cmp", "cmn", "tst", "ccmp", "ccmn"]);
const LOAD_OPS: ReadonlySet<string> = new Set([
  "ldr", "ldur", "ldrb", "ldrh", "ldrsb", "ldrsh", "ldrsw", "ldurb", "ldurh", "ldursb", "ldursh", "ldursw",
]);
const STORE_OPS: ReadonlySet<string> = new Set(["str", "stur", "strb", "strh", "sturb", "sturh"]);
const COND_BRANCH = /^b\.[a-z]{2}$/;

const FP_OPS: ReadonlySet<string> = new Set([
  "fadd", "fsub", "fmul", "fdiv", "fcmp", "fcmpe", "fmov", "fcvt", "fcvtzs", "fcvtzu", "fcvtms", "fcvtmu", "fcvtps",
  "fcvtpu", "fcvtns", "fcvtnu", "fcvtas", "fcvtau", "fneg", "fabs", "fsqrt", "frintm", "frintp", "frintz", "frintn",
  "frinta", "frintx", "frinti", "fmin", "fmax", "fminnm", "fmaxnm", "fcsel", "fmadd", "fmsub", "fnmadd", "fnmsub",
  "fnmul", "scvtf", "ucvtf",
]);

function isFpOp(op: string): boolean {
  return FP_OPS.has(op);
}

type Operands = readonly string[];

interface Mem {
  readonly base: Reg;
  readonly mode: "offset" | "pre" | "post";
  readonly imm: number | null;
  readonly index: Reg | null;
  readonly symbolic: boolean;
}

function parseMem(operand: string, next: string | undefined): Mem | "bad" {
  const writeback = operand.endsWith("]!");
  const inner = operand.endsWith("]!") ? operand.slice(1, -2) : operand.endsWith("]") ? operand.slice(1, -1) : null;
  if (!operand.startsWith("[") || inner === null) return "bad";
  const parts = splitOperands(inner);
  const base = parseReg(parts[0] ?? "");
  if (base === null || (base.cls !== "gp" && base.cls !== "sp")) return "bad";
  let imm: number | null = null;
  let index: Reg | null = null;
  let symbolic = false;
  if (parts.length >= 2) {
    const second = parts[1] ?? "";
    const parsedImm = parseImm(second);
    if (parsedImm !== null) imm = parsedImm;
    else {
      const reg = parseReg(second);
      if (reg !== null) {
        if (reg.cls !== "gp") return "bad";
        index = reg;
      } else if (/^[:\w.@$]+$/.test(second)) symbolic = true;
      else return "bad";
    }
  }
  if (parts.length > 3) return "bad";
  if (parts.length === 3) {
    const ext = parts[2] ?? "";
    if (!/^(lsl|sxtw|uxtw|sxtx)( #\d+)?$/.test(ext)) return "bad";
  }
  if (writeback) {
    if (imm === null) return "bad";
    return { base, mode: "pre", imm, index, symbolic };
  }
  if (next !== undefined && parseImm(next) !== null && parts.length === 1) {
    return { base, mode: "post", imm: parseImm(next), index: null, symbolic: false };
  }
  return { base, mode: "offset", imm: parts.length === 1 ? 0 : imm, index, symbolic };
}

function gpMask(reg: Reg | null): number {
  return reg !== null && reg.cls === "gp" ? gpBit(reg.n) : 0;
}

/** Mascara dos registradores gp citados como tokens simples (nao dentro de `[...]`). */
function regTokens(operands: Operands, from: number): number {
  let mask = 0;
  for (let i = from; i < operands.length; i += 1) {
    mask |= gpMask(parseReg(operands[i] ?? ""));
  }
  return mask;
}

const NONE: StackEffect = { kind: "none" };

function insn(partial: {
  readonly text: string;
  readonly op: string;
  readonly uses?: number;
  readonly defs?: number;
  readonly flow?: Flow;
  readonly target?: string | null;
  readonly callee?: string | null;
  readonly stack?: StackEffect;
  readonly frameOffset?: number | null;
  readonly derive?: { readonly dst: number; readonly srcs: number } | null;
  readonly copy?: { readonly dst: number; readonly src: number } | null;
}): ParsedLine {
  return {
    kind: "insn",
    insn: {
      text: partial.text,
      op: partial.op,
      uses: partial.uses ?? 0,
      defs: partial.defs ?? 0,
      flow: partial.flow ?? "next",
      target: partial.target ?? null,
      callee: partial.callee ?? null,
      stack: partial.stack ?? NONE,
      frameOffset: partial.frameOffset ?? null,
      derive: partial.derive ?? null,
      copy: partial.copy ?? null,
    },
  };
}

function reject(reason: string): ParsedLine {
  return { kind: "reject", reason };
}

function memAccessSize(op: string, regs: readonly Reg[]): number {
  if (op.endsWith("b")) return 1;
  if (op.endsWith("h")) return 2;
  if (op === "ldp" || op === "stp") return 16;
  const first = regs[0];
  return first !== undefined && first.cls === "fp" ? 16 : 8;
}

function parseMemoryInsn(text: string, op: string, operands: Operands): ParsedLine {
  const isPair = op === "ldp" || op === "stp" || op === "ldpsw";
  const isLoad = LOAD_OPS.has(op) || op === "ldp" || op === "ldpsw";
  const valueCount = isPair ? 2 : 1;
  const regs: Reg[] = [];
  for (let i = 0; i < valueCount; i += 1) {
    const reg = parseReg(operands[i] ?? "");
    if (reg === null) return reject(`operand:${op}`);
    regs.push(reg);
  }
  const mem = parseMem(operands[valueCount] ?? "", operands[valueCount + 1]);
  if (mem === "bad") return reject(`mem-form:${op}`);
  const used = valueCount + 1 + (mem.mode === "post" ? 1 : 0);
  if (operands.length !== used) return reject(`operand-count:${op}`);

  let uses = 0;
  let defs = 0;
  let valueMask = 0;
  for (const reg of regs) valueMask |= gpMask(reg);
  if (isLoad) defs |= valueMask;
  else uses |= valueMask;
  uses |= gpMask(mem.base) | gpMask(mem.index);
  if (mem.mode !== "offset") defs |= gpMask(mem.base);

  let stack: StackEffect = NONE;
  let frameOffset: number | null = null;
  if (mem.base.cls === "sp") {
    const names = regs.map((reg, i) => operands[i] ?? `${reg.cls}`);
    const single = !isPair && regs[0] !== undefined && regs[0].cls === "gp" && regs[0].wide && regs[0].n >= 9 && regs[0].n <= 15
      ? regs[0].n
      : null;
    // `stp x29, x30, [sp, #-96]!` also makes room for the saved registers. It is the last of the frame, so nothing above it counts its bytes.
    const record = isPair && regs[0]?.cls === "gp" && regs[0].n === 29 && mem.imm !== null && mem.imm % 16 === 0;
    if (mem.mode === "pre") {
      if (isLoad || mem.imm !== -16 && !(record && mem.imm !== null && mem.imm < 0) || (op !== "str" && op !== "stp")) return reject(`sp-writeback:${op}`);
      stack = { kind: "push", regs: names, single };
    } else if (mem.mode === "post") {
      if (!isLoad || mem.imm !== 16 && !(record && mem.imm !== null && mem.imm > 0) || (op !== "ldr" && op !== "ldp")) return reject(`sp-writeback:${op}`);
      stack = { kind: "pop", regs: names, single };
    } else {
      if (mem.index !== null || mem.imm === null || mem.symbolic) return reject(`sp-index:${op}`);
      stack = { kind: "access", offset: mem.imm, size: memAccessSize(op, regs) };
    }
  } else if (mem.base.cls === "gp" && mem.base.n === 29) {
    if (mem.index !== null || mem.imm === null || mem.symbolic || mem.mode !== "offset") return reject(`x29-form:${op}`);
    frameOffset = mem.imm;
  }
  for (const reg of regs) {
    if (reg.cls === "sp") return reject(`sp-operand:${op}`);
  }
  return insn({ text, op, uses, defs, stack, frameOffset });
}

/** `add|sub|mov` com sp em algum operando: prologo/epilogo, alocacao, endereco. */
function parseSpArith(text: string, op: string, operands: Operands): ParsedLine {
  const dst = parseReg(operands[0] ?? "");
  if (dst === null) return reject(`operand:${op}`);
  if (op === "mov") {
    const src = parseReg(operands[1] ?? "");
    if (operands.length !== 2 || src === null) return reject("mov-sp");
    if (dst.cls === "sp" && src.cls === "gp" && src.n === 29) return insn({ text, op, uses: gpBit(29), stack: { kind: "reset" } });
    if (dst.cls === "gp" && src.cls === "sp") {
      if (dst.n === 29) return insn({ text, op, defs: gpBit(29), stack: { kind: "frame" } });
      return insn({ text, op, defs: gpBit(dst.n), stack: { kind: "address", offset: null } });
    }
    return reject("mov-sp");
  }
  const src = parseReg(operands[1] ?? "");
  if (src === null) return reject(`operand:${op}`);
  const imm = parseImm(operands[2] ?? "");
  if (dst.cls === "sp") {
    if (src.cls !== "sp" || imm === null || operands.length !== 3 || imm < 0 || imm % 16 !== 0) return reject(`sp-adjust:${op}`);
    return insn({ text, op, stack: op === "sub" ? { kind: "alloc", bytes: imm } : { kind: "free", bytes: imm } });
  }
  if (dst.cls === "gp" && src.cls === "sp") {
    if (dst.n === 29) return reject("x29-from-sp");
    if (op === "add" && imm !== null && operands.length === 3 && imm >= 0) {
      return insn({ text, op, defs: gpBit(dst.n), stack: { kind: "address", offset: imm } });
    }
    return insn({ text, op, defs: gpBit(dst.n), uses: regTokens(operands, 2), stack: { kind: "address", offset: null } });
  }
  return reject(`sp-operand:${op}`);
}

function parseAlu(text: string, op: string, operands: Operands): ParsedLine {
  const dst = parseReg(operands[0] ?? "");
  if (dst === null) return reject(`operand:${op}`);
  if (dst.cls === "fp") return reject(`fp-dst:${op}`);
  if (dst.cls === "sp" || operands.some((operand) => operand === "sp" || operand === "wsp")) {
    if (op !== "add" && op !== "sub" && op !== "mov") return reject(`sp-operand:${op}`);
    return parseSpArith(text, op, operands);
  }
  let frameOffset: number | null = null;
  const x29Operand = operands.some((operand, i) => i > 0 && operand === "x29");
  if (dst.cls === "gp" && dst.n === 29) return reject("x29-write");
  if (x29Operand) {
    const imm = parseImm(operands[2] ?? "");
    if (op === "mov" && operands.length === 2) {
      return reject("x29-copy");
    }
    if ((op === "add" || op === "sub") && operands[1] === "x29") {
      // endereco de local (frame); o frame fica ACIMA de qualquer push, entao nunca aponta para um slot salvo
      const third = parseReg(operands[2] ?? "");
      if (imm !== null && operands.length === 3) frameOffset = op === "sub" ? -imm : imm;
      else if (third !== null && third.cls === "gp" && (operands.length === 3 || (operands.length === 4 && /^lsl #\d+$/.test(operands[3] ?? "")))) frameOffset = null;
      else return reject("x29-arith");
    } else return reject("x29-arith");
  }
  const dstMask = dst.cls === "gp" ? gpBit(dst.n) : 0;
  const srcMask = regTokens(operands, 1) & ~gpBit(29);
  const uses = srcMask | (x29Operand ? gpBit(29) : 0);
  // add/sub xD, xB, ... com D != B: possivel ponteiro derivado de B.
  let derive: { readonly dst: number; readonly srcs: number } | null = null;
  if ((op === "add" || op === "sub" || op === "orr" || op === "eor" || op === "and") && dstMask !== 0 && (srcMask & ~dstMask) !== 0) derive = { dst: dstMask, srcs: srcMask & ~dstMask };
  let copy: { readonly dst: number; readonly src: number } | null = null;
  if (op === "mov" && dstMask !== 0 && operands.length === 2) {
    const src = parseReg(operands[1] ?? "");
    if (src !== null && src.cls === "gp") copy = { dst: dstMask, src: gpBit(src.n) };
  }
  return insn({ text, op, uses, defs: dstMask, frameOffset, derive, copy });
}

function parseFp(text: string, op: string, operands: Operands): ParsedLine {
  const first = parseReg(operands[0] ?? "");
  let defs = 0;
  let from = 0;
  if (first !== null && first.cls === "gp" && op !== "fcmp" && op !== "fcmpe") {
    defs = gpBit(first.n);
    from = 1;
  }
  return insn({ text, op, uses: regTokens(operands, from), defs });
}

function parseBranch(text: string, op: string, operands: Operands): ParsedLine {
  if (op === "b" || COND_BRANCH.test(op)) {
    const target = operands[0];
    if (operands.length !== 1 || target === undefined || !/^[.\w$@]+$/.test(target)) return reject(`branch-form:${op}`);
    return insn({ text, op, flow: op === "b" ? "jump" : "branch", target });
  }
  if (op === "cbz" || op === "cbnz") {
    const reg = parseReg(operands[0] ?? "");
    const target = operands[1];
    if (reg === null || reg.cls !== "gp" || target === undefined || operands.length !== 2) return reject(`branch-form:${op}`);
    return insn({ text, op, uses: gpBit(reg.n), flow: "branch", target });
  }
  if (op === "tbz" || op === "tbnz") {
    const reg = parseReg(operands[0] ?? "");
    const target = operands[2];
    if (reg === null || reg.cls !== "gp" || target === undefined || operands.length !== 3) return reject(`branch-form:${op}`);
    return insn({ text, op, uses: gpBit(reg.n), flow: "branch", target });
  }
  if (op === "bl") {
    const callee = operands[0];
    if (operands.length !== 1 || callee === undefined || !/^[.\w$@]+$/.test(callee)) return reject("bl-form");
    return insn({ text, op, uses: CALL_ARG_USES, defs: CALL_CLOBBER, flow: "call", callee });
  }
  if (op === "blr") {
    const reg = parseReg(operands[0] ?? "");
    if (operands.length !== 1 || reg === null || reg.cls !== "gp") return reject("blr-form");
    return insn({ text, op, uses: CALL_ARG_USES | gpBit(reg.n), defs: CALL_CLOBBER, flow: "call" });
  }
  if (op === "ret") return insn({ text, op, uses: RET_USES, flow: "return" });
  // A system call: number in x16 (Darwin) or x8 (Linux), arguments from x0, result in x0 and, on Darwin, x1.
  if (op === "svc") return insn({ text, op, uses: CALL_ARG_USES | gpBit(16), defs: 3 });
  if (op === "brk") return insn({ text, op, flow: "trap" });
  return reject(`op:${op}`);
}

export function parseArm64Line(raw: string): ParsedLine {
  const text = raw.trim();
  if (text.length === 0) return { kind: "skip" };
  if (text.startsWith("@") || text.startsWith(";") || text.startsWith("//")) return { kind: "skip" };
  if (text.endsWith(":") && !text.includes(" ")) return { kind: "label", name: text.slice(0, -1) };
  if (text.startsWith(".")) return reject(`directive:${text.split(/\s+/)[0] ?? ""}`);
  if (text.includes("\n")) return reject("multiline");
  const space = text.search(/\s/);
  const op = space < 0 ? text : text.slice(0, space);
  const rest = space < 0 ? "" : text.slice(space + 1);
  const operands = splitOperands(rest);

  if (LOAD_OPS.has(op) || STORE_OPS.has(op) || op === "ldp" || op === "stp" || op === "ldpsw") {
    return parseMemoryInsn(text, op, operands);
  }
  if (op === "b" || COND_BRANCH.test(op) || op === "cbz" || op === "cbnz" || op === "tbz" || op === "tbnz" ||
    op === "bl" || op === "blr" || op === "ret" || op === "brk" || op === "svc") {
    return parseBranch(text, op, operands);
  }
  if (isFpOp(op)) return parseFp(text, op, operands);
  if (CMP_OPS.has(op)) {
    if (operands.some((operand) => operand === "sp" || operand === "x29")) return reject(`sp-operand:${op}`);
    return insn({ text, op, uses: regTokens(operands, 0) });
  }
  if (RMW_OPS.has(op)) {
    const dst = parseReg(operands[0] ?? "");
    if (dst === null || dst.cls !== "gp" || dst.n === 29) return reject(`operand:${op}`);
    return insn({ text, op, uses: regTokens(operands, 0), defs: gpBit(dst.n) });
  }
  if (ALU_OPS.has(op)) return parseAlu(text, op, operands);
  return reject(`op:${op}`);
}
