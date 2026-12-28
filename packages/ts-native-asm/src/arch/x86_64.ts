import type { ApplyCallLayout, ArchBackend, AsmTarget } from "./types.ts";
import { emitX86StringJoin, emitX86StringOrderTail, emitX86StringUnits } from "./string-units.ts";
import { WIDE_POINTER_MESSAGE, WIDE_POINTER_MESSAGE_BYTES } from "../runtime-messages.ts";
import { emitX86CryptoHelpers } from "./x86_64-crypto.ts";

const ARG_REGS = ["%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9"];
const FLOAT_ARG_REGS = ["%xmm0", "%xmm1", "%xmm2", "%xmm3", "%xmm4", "%xmm5", "%xmm6", "%xmm7"];
const TEMP_REGS = ["%rax", "%rbx", "%r10", "%r11", "%r12", "%r13", "%r14", "%r15"];
const ALLOCABLE_REGS = ["%r12", "%r13", "%r14", "%r15", "%r10", "%r11"];
const CALLER_SAVED_REGS = ["%rax", "%r10", "%r11", "%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9"];
const CALLEE_SAVED_REGS = ["%rbx", "%r12", "%r13", "%r14", "%r15", "%rbp"];
const CMP_MAP: Record<string, string> = {
  eq: "e", strictEq: "e", ne: "ne", strictNe: "ne",
  lt: "l", le: "le", gt: "g", ge: "ge",
  // Comparacoes SEM SINAL (lane raw: enderecos acima de 2^31 nao sao negativos).
  ult: "b", ule: "be", ugt: "a", uge: "ae",
};

function to32(reg: string): string {
  if (reg.startsWith("%v")) return `${reg}d`;
  const map: Record<string, string> = {
    "%rax": "%eax",
    "%rbx": "%ebx",
    "%rcx": "%ecx",
    "%rdx": "%edx",
    "%rsi": "%esi",
    "%rdi": "%edi",
    "%rbp": "%ebp",
    "%rsp": "%esp",
    "%r8": "%r8d",
    "%r9": "%r9d",
    "%r10": "%r10d",
    "%r11": "%r11d",
    "%r12": "%r12d",
    "%r13": "%r13d",
    "%r14": "%r14d",
    "%r15": "%r15d",
  };
  return map[reg] ?? reg;
}

function to16(reg: string): string {
  if (reg.startsWith("%v")) return `${reg}w`;
  const map: Record<string, string> = {
    "%rax": "%ax", "%rbx": "%bx", "%rcx": "%cx", "%rdx": "%dx",
    "%rsi": "%si", "%rdi": "%di", "%rbp": "%bp", "%rsp": "%sp",
    "%r8": "%r8w", "%r9": "%r9w", "%r10": "%r10w", "%r11": "%r11w",
    "%r12": "%r12w", "%r13": "%r13w", "%r14": "%r14w", "%r15": "%r15w",
  };
  return map[reg] ?? reg;
}

function to8(reg: string): string {
  if (reg.startsWith("%v")) return `${reg}b`;
  const map: Record<string, string> = {
    "%rax": "%al", "%rbx": "%bl", "%rcx": "%cl", "%rdx": "%dl",
    "%rsi": "%sil", "%rdi": "%dil", "%rbp": "%bpl", "%rsp": "%spl",
    "%r8": "%r8b", "%r9": "%r9b", "%r10": "%r10b", "%r11": "%r11b",
    "%r12": "%r12b", "%r13": "%r13b", "%r14": "%r14b", "%r15": "%r15b",
  };
  return map[reg] ?? reg;
}

/** Baseline x86 variable shifts use CL; preserve every non-destination register. */
function emitVariableShift(lines: string[], dst: string, value: string, count: string, instruction: string): void {
  const work = dst === "%rcx" ? "%rax" : dst;
  lines.push("pushq %rcx");
  if (dst === "%rcx") lines.push("pushq %rax");
  lines.push(`pushq ${count}`);
  lines.push(`movq ${value}, ${work}`);
  lines.push("movq (%rsp), %rcx", "addq $8, %rsp");
  lines.push(`${instruction} %cl, ${work}`);
  if (work !== dst) lines.push(`movq ${work}, ${dst}`);
  if (dst === "%rcx") lines.push("popq %rax", "addq $8, %rsp");
  else lines.push("popq %rcx");
}

/** IDIV has implicit RAX/RDX outputs; keep unrelated live compiler values intact. */
function emitDivision(lines: string[], dst: string, dividend: string, divisor: string, remainder: boolean): void {
  lines.push("pushq %rax", "pushq %rdx", `pushq ${divisor}`);
  lines.push(`movq ${dividend}, %rax`, "cqto", "idivq (%rsp)");
  const result = remainder ? "%rdx" : "%rax";
  if (dst !== result) lines.push(`movq ${result}, ${dst}`);
  lines.push("addq $8, %rsp");
  lines.push(dst === "%rdx" ? "addq $8, %rsp" : "popq %rdx");
  lines.push(dst === "%rax" ? "addq $8, %rsp" : "popq %rax");
}

/** Three-address builder operations must also work when dst aliases rhs. */
function emitBinary(lines: string[], dst: string, lhs: string, rhs: string, instruction: string, commutative = true): void {
  if (dst === rhs && commutative) {
    lines.push(`${instruction} ${lhs}, ${dst}`);
  } else if (dst === rhs && dst !== lhs) {
    lines.push(`pushq ${rhs}`, `movq ${lhs}, ${dst}`, `${instruction} (%rsp), ${dst}`, "addq $8, %rsp");
  } else {
    if (dst !== lhs) lines.push(`movq ${lhs}, ${dst}`);
    lines.push(`${instruction} ${rhs}, ${dst}`);
  }
}

function alignedOutgoingStackBytes(slotCount: number): number {
  if (slotCount <= 0) return 0;
  const bytes = slotCount * 8;
  const remainder = bytes % 16;
  return remainder === 0 ? bytes : bytes + (16 - remainder);
}

export function createX86_64Backend(target: AsmTarget): ArchBackend {
  if (target.platform === "windows" && (target.format !== "coff" || target.artifactMode !== "shared")) {
    throw new Error("[asm:windows] x86_64 Windows requires shared COFF output");
  }
  const isElf = target.format === "elf";
  const emitClockNanoseconds = (lines: string[]): void => {
    if (!isElf) {
      lines.push("call _clock_gettime_nsec_np");
      return;
    }
    // Darwin's monotonic clock id is 4; Linux/Android CLOCK_MONOTONIC is 1.
    lines.push("movq $1, %rsi", "cmpq $4, %rdi", "cmoveq %rsi, %rdi",
      "subq $32, %rsp", "movq %rsp, %rsi", "call _clock_gettime",
      "movq (%rsp), %rax", "imulq $1000000000, %rax", "addq 8(%rsp), %rax", "addq $32, %rsp");
  };
  return {
  varRegSpill: false,
  // PENDENTE, com reprodutor. `ntsc_number_from_f64` ja normaliza integral ->
  // inteiro taggeado, e TODA saida de add/sub/mul/div/mod passa por ele ou e
  // imediato (NaN/+-Inf) — a segunda chamada a
  // ntsc_number_normalize_int_runtime e provadamente IDENTIDADE aqui, e
  // custava 353 mil chamadas por quadro do pos-poc, cada uma com spill
  // completo dos temps caller-saved no chamador.
  //
  // Ligar para `true` mesmo assim QUEBRA `native_json_unicode_roundtrip`:
  // JSON.stringify de texto nao-ASCII sai truncado (`{"name":"A\\u00E` em vez
  // de `\\u00E9`). Nao ha dependencia semantica de normalize — o que muda e a
  // ATRIBUICAO DE REGISTRADORES adiante, e o runtime de JSON ja roda com o
  // pool de temps saturado (9/9 held, visivel com NTSC_ASM_TEMP_DEBUG=warn).
  // E use-after-release latente sendo acordado, nao regressao desta lane.
  // Consertar o pool primeiro; depois ligar isto e reconferir a matriz.
  f64Lane: {
    push(lines) {
      lines.push("subq $16, %rsp", "movsd %xmm0, (%rsp)");
    },
    pop(lines, reg) {
      lines.push(`movsd (%rsp), %xmm${reg}`, "addq $16, %rsp");
    },
    move01(lines) {
      lines.push("movapd %xmm0, %xmm1");
    },
    fromGpr(lines, gpr) {
      lines.push("pxor %xmm0, %xmm0", `cvtsi2sdq ${gpr}, %xmm0`);
    },
    toInt64(lines, gpr) {
      lines.push(`cvttsd2si %xmm0, ${gpr}`);
    },
    load(lines, base, offset) {
      lines.push(`movsd ${offset}(${base}), %xmm0`);
    },
    loadStatic(lines, label, offset, reg) {
      lines.push(`movsd ${label}+${offset}(%rip), %xmm${reg}`);
    },
    arith(lines, op) {
      if (op !== "add" && op !== "sub" && op !== "mul" && op !== "div") throw new Error(`[x86_64] f64 arith '${op}'`);
      lines.push(`${op}sd %xmm1, %xmm0`);
    },
    unary(lines, op) {
      switch (op) {
        case "neg":
          lines.push("subq $16, %rsp", "movsd %xmm0, (%rsp)", "btcq $63, (%rsp)", "movsd (%rsp), %xmm0", "addq $16, %rsp");
          return;
        case "abs":
          lines.push("subq $16, %rsp", "movsd %xmm0, (%rsp)", "btrq $63, (%rsp)", "movsd (%rsp), %xmm0", "addq $16, %rsp");
          return;
        case "sqrt": lines.push("sqrtsd %xmm0, %xmm0"); return;
        case "floor": lines.push("roundsd $1, %xmm0, %xmm0"); return;
        case "ceil": lines.push("roundsd $2, %xmm0, %xmm0"); return;
        case "trunc": lines.push("roundsd $3, %xmm0, %xmm0"); return;
        case "round": {
          // Ver a versao arm64: floor(x) + 1 quando a diferenca >= 0.5; zero toma o sinal de x (x * 0).
          lines.push(
            "movapd %xmm0, %xmm2",
            "roundsd $1, %xmm0, %xmm1",
            "movapd %xmm0, %xmm3",
            "subsd %xmm1, %xmm3",
            "movabsq $0x3fe0000000000000, %rdx",
            "movq %rdx, %xmm4",
            "ucomisd %xmm4, %xmm3",
            "jb 1f",
            "movabsq $0x3ff0000000000000, %rdx",
            "movq %rdx, %xmm4",
            "addsd %xmm4, %xmm1",
            "1:",
            "xorpd %xmm3, %xmm3",
            "ucomisd %xmm3, %xmm1",
            "jne 2f",
            "jp 2f",
            "mulsd %xmm3, %xmm0",
            "jmp 3f",
            "2:",
            "movapd %xmm1, %xmm0",
            "3:",
          );
          return;
        }
        default: throw new Error(`[x86_64] f64 unary '${op}'`);
      }
    },
    minMax(lines, op) {
      if (op !== "min" && op !== "max") throw new Error(`[x86_64] f64 minMax '${op}'`);
      // MAXSD/MINSD devolvem o segundo operando para NaN e para iguais: NaN e iguais (incluindo
      // +-0) sao decididos antes. Iguais se fundem em bits: AND mantem +0 no max, OR mantem -0 no min.
      lines.push(
        "ucomisd %xmm0, %xmm0",
        "jp 9f",
        "ucomisd %xmm1, %xmm1",
        "jnp 1f",
        "movapd %xmm1, %xmm0",
        "jmp 9f",
        "1:",
        "ucomisd %xmm1, %xmm0",
        "jne 2f",
        `${op === "max" ? "andpd" : "orpd"} %xmm1, %xmm0`,
        "jmp 9f",
        "2:",
        `${op}sd %xmm1, %xmm0`,
        "9:",
      );
    },
    compare(lines, dst, op) {
      const d8 = to8(dst);
      // ucomisd a, b compara b com a: ZF/PF/CF = 1 em desordenado. `seta`/`setae` ja dao falso
      // para NaN, entao lt/le trocam os operandos em vez de usar `setb`.
      switch (op) {
        case "lt": lines.push("ucomisd %xmm0, %xmm1", `seta ${d8}`); break;
        case "le": lines.push("ucomisd %xmm0, %xmm1", `setae ${d8}`); break;
        case "gt": lines.push("ucomisd %xmm1, %xmm0", `seta ${d8}`); break;
        case "ge": lines.push("ucomisd %xmm1, %xmm0", `setae ${d8}`); break;
        case "eq":
          lines.push(`movl $0, ${to32(dst)}`);
          lines.push("ucomisd %xmm1, %xmm0", "jp 1f", `sete ${d8}`, `movzbq ${d8}, ${dst}`, "1:");
          return;
        case "ne":
          lines.push(`movl $1, ${to32(dst)}`);
          lines.push("ucomisd %xmm1, %xmm0", "jp 1f", `setne ${d8}`, `movzbq ${d8}, ${dst}`, "1:");
          return;
        default: throw new Error(`[x86_64] f64 compare '${op}'`);
      }
      lines.push(`movzbq ${d8}, ${dst}`);
    },
  },
  numberHelpersNormalizeInPlace: false,
  wordSize: 8,
  slotSize: 8,
  argRegs: ARG_REGS,
  floatArgRegs: FLOAT_ARG_REGS,
  tempRegs: TEMP_REGS,
  allocableRegs: ALLOCABLE_REGS,
  callerSavedRegs: CALLER_SAVED_REGS,
  calleeSavedRegs: CALLEE_SAVED_REGS,
  returnReg: "%rax",
  floatReturnReg: "%xmm0",
  frameReg: "%rbp",
  stackReg: "%rsp",

  argFallback(index: number) {
    return `%r${index + 10}`;
  },

  entryWrapper() {
    if (target.platform === "windows") return ".text\n.globl _main\n_main:";
    if (isElf && target.artifactMode === "shared") {
      return `.section .init_array,"aw"
.p2align 3
.quad __ntsc_shared_ctor
.text
__ntsc_shared_ctor:
  pushq %rbp
  movq %rsp, %rbp
  call _main
  popq %rbp
  ret
.globl _main
.hidden _main
_main:`;
    }
    // The libc's startup code has `_start`: it sets up the libc, calls `main` and ends every thread with the code that `main` returns.
    if (isElf) return ".text\n.globl _main\n_main:";
    // macOS: exit = 0x2000001 (Unix class + SYS_exit)
    return `.section __TEXT,__text
.globl _start
_start:
  andq $-16, %rsp
  call _main
  mov %rax, %rdi
  mov $33554433, %rax
  syscall

.globl _main
_main:`;
  },
  enterFrame(lines, localBytes) {
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    if (localBytes > 0) {
      // SysV: rsp stays 16-byte aligned at calls (the pushes below add 48).
      lines.push(`subq $${(localBytes + 15) & ~15}, %rsp`);
    }
    // The temporary pool contains SysV nonvolatile registers. Keep their saved
    // values below the locals so rbp-relative slots and incoming args stay fixed.
    lines.push("pushq %rbx", "pushq %r12", "pushq %r13", "pushq %r14", "pushq %r15", "subq $8, %rsp");
  },
  leaveFrame(lines) {
    lines.push("addq $8, %rsp", "popq %r15", "popq %r14", "popq %r13", "popq %r12", "popq %rbx");
    lines.push("movq %rbp, %rsp");
    lines.push("popq %rbp");
  },
  emitGlobalFunction(lines, symbol) {
    const sym = symbol.startsWith("_") || symbol.startsWith(".") ? symbol : `_${symbol}`;
    lines.push(`.globl ${sym}`);
    lines.push(`${sym}:`);
  },
  emitRuntimeArrayIndexHelper(lines) {
    const L = (name: string): string => `.L_ntsc_array_index_${name}`;
    lines.push(".text");
    lines.push(".p2align 4");
    lines.push(".globl _ntsc_value_to_array_index");
    lines.push("_ntsc_value_to_array_index:");
    lines.push("movq %rdi, %rax");
    lines.push("andq $7, %rax");
    lines.push("cmpq $1, %rax");
    lines.push(`jne ${L("number")}`);
    lines.push("movq %rdi, %rax");
    lines.push("sarq $3, %rax");
    lines.push("testq %rax, %rax");
    lines.push(`js ${L("none")}`);
    lines.push("ret");
    lines.push(`${L("number")}:`);
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("call _ntsc_value_to_double");
    lines.push("cvttsd2si %xmm0, %rax");
    lines.push("testq %rax, %rax");
    lines.push(`js ${L("none_frame")}`);
    lines.push("cvtsi2sd %rax, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push(`jne ${L("none_frame")}`);
    lines.push(`jp ${L("none_frame")}`);
    lines.push("leave");
    lines.push("ret");
    lines.push(`${L("none_frame")}:`);
    lines.push("leave");
    lines.push(`${L("none")}:`);
    lines.push("movq $-1, %rax");
    lines.push("ret");
  },
  emitRuntimeApplyCall(lines, layout: ApplyCallLayout) {
    // rdi code, rsi env, rdx this, rcx array. rbx/r12/r13/r14 keep
    // code/env/array/count across the call; r11 keeps the outgoing byte size.
    const regLimit = ARG_REGS.length - 1;
    const L = (name: string): string => `.L_ntsc_apply_${name}`;
    lines.push(".text");
    lines.push(".p2align 4");
    lines.push(".globl _ntsc_apply_call");
    lines.push("_ntsc_apply_call:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("pushq %rbx", "pushq %r12", "pushq %r13", "pushq %r14");
    lines.push("movq %rdi, %rbx");
    lines.push("movq %rsi, %r12");
    lines.push("movq %rcx, %r13");
    lines.push(`movq ${layout.sizeOffset}(%rcx), %r14`);
    lines.push("subq $16, %rsp");
    lines.push("movq %rdx, (%rsp)");
    lines.push(`leaq ${layout.intTag}(,%r14,8), %rax`);
    lines.push("movq %rax, 8(%rsp)");
    lines.push(`movq $${layout.minArgCount}, %rax`);
    lines.push("cmpq %rax, %r14");
    lines.push("cmovgq %r14, %rax");
    lines.push(`subq $${regLimit}, %rax`);
    lines.push("movq $0, %rdx");
    lines.push("cmovlq %rdx, %rax");
    lines.push("leaq 15(,%rax,8), %r11");
    lines.push("andq $-16, %r11");
    lines.push("subq %r11, %rsp");
    lines.push(`movq ${layout.dataPtrOffset}(%r13), %r10`);
    lines.push("movq $0, %rcx");
    lines.push(`${L("stack")}:`);
    lines.push("cmpq %rax, %rcx");
    lines.push(`jge ${L("regs")}`);
    lines.push(`leaq ${regLimit}(%rcx), %rdx`);
    lines.push(`movq $${layout.undefinedValue}, %rsi`);
    lines.push("cmpq %r14, %rdx");
    lines.push(`jge ${L("stack_store")}`);
    lines.push("movq (%r10,%rdx,8), %rsi");
    lines.push(`${L("stack_store")}:`);
    lines.push("movq %rsi, (%rsp,%rcx,8)");
    lines.push("incq %rcx");
    lines.push(`jmp ${L("stack")}`);
    lines.push(`${L("regs")}:`);
    for (let index = 0; index < regLimit; index++) {
      const reg = ARG_REGS[index + 1]!;
      lines.push(`movq $${layout.undefinedValue}, ${reg}`);
      lines.push(`cmpq $${index}, %r14`);
      lines.push(`jle ${L(`reg_${index}`)}`);
      lines.push(`movq ${index * 8}(%r10), ${reg}`);
      lines.push(`${L(`reg_${index}`)}:`);
    }
    lines.push("leaq (%rsp,%r11), %r10");
    lines.push("movq %r12, %rdi");
    lines.push("call *%rbx");
    lines.push("leaq -32(%rbp), %rsp");
    lines.push("popq %r14", "popq %r13", "popq %r12", "popq %rbx");
    lines.push("popq %rbp");
    lines.push("ret");
  },
  emitRuntimeStrcat(lines) {
    lines.push(".text");
    lines.push(".globl _ntsc_strcat");
    lines.push("_ntsc_strcat:");
    // Fast path: lado vazio devolve o OUTRO operando (strings imutaveis).
    // Espelho do arm64 — ver arch/arm64.ts, emitRuntimeStrcat.
    lines.push("movq 24(%rdi), %rax");
    lines.push("testq %rax, %rax");
    lines.push("jz L_ntsc_strcat_lhs_empty");
    lines.push("movq 24(%rsi), %rax");
    lines.push("testq %rax, %rax");
    lines.push("jnz L_ntsc_strcat_slow");
    lines.push("movq %rdi, %rax");
    lines.push("ret");
    lines.push("L_ntsc_strcat_lhs_empty:");
    lines.push("movq %rsi, %rax");
    lines.push("ret");
    lines.push("L_ntsc_strcat_slow:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $48, %rsp");
    lines.push("movq %rdi, -8(%rbp)");
    lines.push("movq %rsi, -16(%rbp)");
    lines.push("movq 24(%rdi), %rax");
    lines.push("addq 24(%rsi), %rax");
    lines.push("movq %rax, -32(%rbp)");
    lines.push("incq %rax");
    lines.push("movq %rax, %rdi");
    lines.push("call _ntsc_alloc_raw");
    lines.push("movq %rax, -24(%rbp)");
    lines.push("movq -24(%rbp), %rdi");
    lines.push("movq -8(%rbp), %rcx");
    lines.push("movq 40(%rcx), %rsi");
    lines.push("movq 24(%rcx), %rdx");
    lines.push("call _memcpy");
    lines.push("movq -24(%rbp), %rdi");
    lines.push("movq -8(%rbp), %rcx");
    lines.push("addq 24(%rcx), %rdi");
    lines.push("movq -16(%rbp), %rcx");
    lines.push("movq 40(%rcx), %rsi");
    lines.push("movq 24(%rcx), %rdx");
    lines.push("call _memcpy");
    lines.push("movq -24(%rbp), %rdi");
    lines.push("addq -32(%rbp), %rdi");
    lines.push("movb $0, (%rdi)");
    lines.push("movq $48, %rdi");
    lines.push("call _ntsc_alloc_heap");
    lines.push("movq $5, 0(%rax)");
    lines.push("movq $0, 8(%rax)");
    lines.push("movq $0, 16(%rax)");
    lines.push("movq -32(%rbp), %rcx");
    lines.push("movq %rcx, 24(%rax)");
    lines.push("movq -24(%rbp), %rdx");
    lines.push("movq %rdx, 40(%rax)");
    lines.push("movq -8(%rbp), %rsi");
    lines.push("movq 32(%rsi), %rdx");
    lines.push("movq -16(%rbp), %rsi");
    lines.push("addq 32(%rsi), %rdx");
    lines.push("decq %rdx");
    lines.push("movq %rdx, 32(%rax)");
    // As many units as bytes: both sides are ASCII.
    lines.push("leaq 1(,%rcx,8), %rcx");
    lines.push("cmpq %rcx, %rdx");
    lines.push("jne L_ntsc_strcat_wide");
    lines.push("L_ntsc_strcat_done:");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_strcat_wide:");
    emitX86StringJoin(lines, "L_ntsc_strcat_done");
  },
  emitRuntimeStrslice(lines) {
    // ntsc_strslice(rdi=str, rsi=startRaw, rdx=lenRaw>0) -> String em rax.
    // Espelho do arm64 (arch/arm64.ts, emitRuntimeStrslice).
    lines.push(".text");
    emitX86StringUnits(lines);
    lines.push(".globl _ntsc_strslice");
    lines.push("_ntsc_strslice:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $32, %rsp");
    lines.push("movq %rdi, -8(%rbp)");
    lines.push("movq %rsi, -16(%rbp)");
    lines.push("movq %rdx, -24(%rbp)");
    lines.push("leaq 1(%rdx), %rdi");
    lines.push("call _ntsc_alloc_raw");
    lines.push("movq %rax, -32(%rbp)");
    lines.push("movq %rax, %rdi");
    lines.push("movq -8(%rbp), %rcx");
    lines.push("movq 40(%rcx), %rsi");
    lines.push("addq -16(%rbp), %rsi");
    lines.push("movq -24(%rbp), %rdx");
    lines.push("call _memcpy");
    lines.push("movq -32(%rbp), %rdi");
    lines.push("addq -24(%rbp), %rdi");
    lines.push("movb $0, (%rdi)");
    lines.push("movq $48, %rdi");
    lines.push("call _ntsc_alloc_heap");
    lines.push("movq $5, 0(%rax)");
    lines.push("movq $0, 8(%rax)");
    lines.push("movq $0, 16(%rax)");
    lines.push("movq -32(%rbp), %rdx");
    lines.push("movq %rdx, 40(%rax)");
    lines.push("movq -24(%rbp), %rcx");
    lines.push("movq %rcx, 24(%rax)");
    lines.push("leaq 1(,%rcx,8), %rdx");
    lines.push("movq %rdx, 32(%rax)");
    // A piece of an ASCII text is ASCII; any other piece is counted.
    lines.push("movq -8(%rbp), %rsi");
    lines.push("movq 24(%rsi), %rdx");
    lines.push("leaq 1(,%rdx,8), %rdx");
    lines.push("cmpq %rdx, 32(%rsi)");
    lines.push("jne L_ntsc_strslice_wide");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_strslice_wide:");
    lines.push("movq 8(%rsi), %rdx");
    lines.push("andq $2, %rdx");
    lines.push("movq %rdx, 8(%rax)");
    lines.push("movq %rax, -8(%rbp)");
    lines.push("movq -32(%rbp), %rdi");
    lines.push("movq %rcx, %rsi");
    lines.push("call _ntsc_utf16_units");
    lines.push("leaq 1(,%rax,8), %rdx");
    lines.push("movq -8(%rbp), %rax");
    lines.push("movq %rdx, 32(%rax)");
    lines.push("leave");
    lines.push("ret");
    // ntsc_string_from_bytes(rdi=address, rsi=lenRaw>=0) -> String with a copy of the bytes. Address 0: room that the caller
    // fills, and then seals if it is text (ntsc_string_seal).
    lines.push(".globl _ntsc_string_from_bytes");
    lines.push("_ntsc_string_from_bytes:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $32, %rsp");
    lines.push("movq %rdi, -8(%rbp)");
    lines.push("movq %rsi, -24(%rbp)");
    lines.push("leaq 1(%rsi), %rdi");
    lines.push("call _ntsc_alloc_raw");
    lines.push("movq %rax, -32(%rbp)");
    lines.push("movq %rax, %rdi");
    lines.push("movq -24(%rbp), %rdx");
    lines.push("movq %rdx, -16(%rbp)");
    lines.push("movq -8(%rbp), %rsi");
    lines.push("testq %rsi, %rsi");
    lines.push("je .L_ntsc_string_from_bytes_room");
    lines.push("call _memcpy");
    lines.push("movq -32(%rbp), %rdi");
    lines.push("movq -24(%rbp), %rsi");
    lines.push("call _ntsc_utf16_units");
    lines.push("movq %rax, -16(%rbp)");
    lines.push(".L_ntsc_string_from_bytes_room:");
    lines.push("movq -32(%rbp), %rdi");
    lines.push("addq -24(%rbp), %rdi");
    lines.push("movb $0, (%rdi)");
    lines.push("movq $48, %rdi");
    lines.push("call _ntsc_alloc_heap");
    lines.push("movq $5, 0(%rax)");
    lines.push("movq $0, 8(%rax)");
    lines.push("movq $0, 16(%rax)");
    lines.push("movq -24(%rbp), %rcx");
    lines.push("movq %rcx, 24(%rax)");
    lines.push("movq -16(%rbp), %rdx");
    lines.push("leaq 1(,%rdx,8), %rdx");
    lines.push("movq %rdx, 32(%rax)");
    lines.push("movq -32(%rbp), %rdx");
    lines.push("movq %rdx, 40(%rax)");
    lines.push("leave");
    lines.push("ret");
  },
  emitRuntimeCryptoHelpers(lines) {
    emitX86CryptoHelpers(lines, { constSection: isElf ? ".section .rodata" : ".section __TEXT,__const" });
  },
  emitRuntimeNumberHelpers(lines) {
    lines.push(isElf ? ".section .rodata" : ".section __TEXT,__cstring,cstring_literals");
    lines.push("L_ntsc_number_fmt:");
    lines.push('.asciz "%.15g"');
    lines.push("L_ntsc_number_nan_str:");
    lines.push('.asciz "NaN"');
    lines.push("L_ntsc_number_pos_inf_str:");
    lines.push('.asciz "Infinity"');
    lines.push("L_ntsc_number_neg_inf_str:");
    lines.push('.asciz "-Infinity"');
    lines.push("L_ntsc_wide_pointer_str:");
    lines.push(`.asciz "${WIDE_POINTER_MESSAGE}\\n"`);
    lines.push(isElf ? ".section .rodata" : ".section __TEXT,__literal8,8byte_literals");
    lines.push(".p2align 3");
    lines.push("L_ntsc_number_nan_double:");
    lines.push(".quad 0x7ff8000000000000");
    lines.push("L_ntsc_number_pos_inf_double:");
    lines.push(".quad 0x7ff0000000000000");
    lines.push("L_ntsc_number_neg_inf_double:");
    lines.push(".quad 0xfff0000000000000");
    lines.push("L_ntsc_number_million_double:");
    lines.push(".quad 0x412e848000000000");
    lines.push(".text");
    lines.push("_ntsc_value_to_double:");
    lines.push("movq %rdi, %rax");
    lines.push("andq $7, %rax");
    lines.push("cmpq $1, %rax");
    lines.push("je L_ntsc_value_to_double_int");
    lines.push("cmpq $0, %rax");
    lines.push("je L_ntsc_value_to_double_ref");
    lines.push("movq $34, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("je L_ntsc_value_to_double_nan");
    lines.push("movq $42, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("je L_ntsc_value_to_double_pos_inf");
    lines.push("movq $50, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("je L_ntsc_value_to_double_neg_inf");
    lines.push("L_ntsc_value_to_double_nan:");
    lines.push("movsd L_ntsc_number_nan_double(%rip), %xmm0");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_pos_inf:");
    lines.push("movsd L_ntsc_number_pos_inf_double(%rip), %xmm0");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_neg_inf:");
    lines.push("movsd L_ntsc_number_neg_inf_double(%rip), %xmm0");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_int:");
    lines.push("movq %rdi, %rax");
    lines.push("sarq $3, %rax");
    lines.push("cvtsi2sd %rax, %xmm0");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_ref:");
    lines.push("cmpq $6, 0(%rdi)");
    lines.push("jne L_ntsc_value_to_double_other");
    lines.push("movsd 32(%rdi), %xmm0");
    lines.push("ret");
    // A pointer of C that no number holds (kind 8): a rounded address is a wrong one, and NaN hides it.
    lines.push("L_ntsc_value_to_double_other:");
    lines.push("cmpq $8, 0(%rdi)");
    lines.push("jne L_ntsc_value_to_double_nan");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("movq $2, %rdi");
    lines.push("leaq L_ntsc_wide_pointer_str(%rip), %rsi");
    lines.push(`movq $${WIDE_POINTER_MESSAGE_BYTES}, %rdx`);
    lines.push("call _write");
    lines.push("call _abort");
    lines.push("ud2");
    // Keep number-based LP64 FFI inside the exact JS integer range.
    // Full-width opaque ForeignInt64 arguments retain their separate path.
    lines.push("_ntsc_value_to_safe_integer_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $16, %rsp");
    lines.push("movq %rsi, -8(%rbp)");
    lines.push("call _ntsc_value_to_double");
    lines.push("ucomisd %xmm0, %xmm0");
    lines.push("jp L_ntsc_safe_integer_reject");
    lines.push("movabsq $0x433fffffffffffff, %rax");
    lines.push("movq %rax, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("ja L_ntsc_safe_integer_reject");
    lines.push("movabsq $0xc33fffffffffffff, %rax");
    lines.push("movq %rax, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("jb L_ntsc_safe_integer_reject");
    lines.push("cmpq $0, -8(%rbp)");
    lines.push("je L_ntsc_safe_integer_convert");
    lines.push("pxor %xmm1, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("jb L_ntsc_safe_integer_reject");
    lines.push("L_ntsc_safe_integer_convert:");
    lines.push("cvttsd2si %xmm0, %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push("_ntsc_assert_safe_integer_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("testq %rsi, %rsi");
    lines.push("je L_ntsc_assert_safe_integer_signed");
    lines.push("testq %rdi, %rdi");
    lines.push("js L_ntsc_safe_integer_reject");
    lines.push("L_ntsc_assert_safe_integer_signed:");
    lines.push("movabsq $0x1fffffffffffff, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("jg L_ntsc_safe_integer_reject");
    lines.push("negq %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("jl L_ntsc_safe_integer_reject");
    lines.push("movq %rdi, %rax");
    lines.push("popq %rbp");
    lines.push("ret");
    lines.push("L_ntsc_safe_integer_reject:");
    lines.push("call _abort");
    lines.push("ud2");
    for (const signed of [true, false]) {
      const name = signed ? "i32" : "u32";
      lines.push(`_ntsc_value_to_${name}_runtime:`, "pushq %rbp", "movq %rsp, %rbp", "call _ntsc_value_to_double", ...lowWordOfDouble(`L_ntsc_value_to_${name}`));
      lines.push(signed ? "movslq %eax, %rax" : "movl %eax, %eax", "popq %rbp", "ret");
    }
    lines.push("_ntsc_number_normalize_int_runtime:");
    lines.push("movq %rdi, %rax");
    lines.push("andq $7, %rax");
    lines.push("cmpq $0, %rax");
    lines.push("jne L_ntsc_number_normalize_int_done");
    lines.push("cmpq $0, %rdi");
    lines.push("je L_ntsc_number_normalize_int_done");
    lines.push("cmpq $6, 0(%rdi)");
    lines.push("jne L_ntsc_number_normalize_int_done");
    lines.push("movsd 32(%rdi), %xmm0");
    lines.push("ucomisd %xmm0, %xmm0");
    lines.push("jp L_ntsc_number_normalize_int_done");
    lines.push("movq %xmm0, %rax");
    lines.push("movabsq $0x8000000000000000, %rcx");
    lines.push("cmpq %rcx, %rax");
    lines.push("je L_ntsc_number_normalize_int_done");
    lines.push("cvttsd2si %xmm0, %rax");
    lines.push("cvtsi2sd %rax, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("jp L_ntsc_number_normalize_int_done");
    lines.push("jne L_ntsc_number_normalize_int_done");
    lines.push("movq %rax, %rcx");
    lines.push("shlq $3, %rcx");
    lines.push("movq %rcx, %rdx");
    lines.push("sarq $3, %rdx");
    lines.push("cmpq %rax, %rdx");
    lines.push("jne L_ntsc_number_normalize_int_done");
    lines.push("leaq 1(%rcx), %rax");
    lines.push("ret");
    lines.push("L_ntsc_number_normalize_int_done:");
    lines.push("movq %rdi, %rax");
    lines.push("ret");
    lines.push("_ntsc_number_from_f64:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $16, %rsp");
    lines.push("movsd %xmm0, -8(%rbp)");
    lines.push("ucomisd %xmm0, %xmm0");
    lines.push("jp L_ntsc_number_from_f64_nan");
    lines.push("movsd L_ntsc_number_pos_inf_double(%rip), %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("je L_ntsc_number_from_f64_pos_inf");
    lines.push("movsd L_ntsc_number_neg_inf_double(%rip), %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("je L_ntsc_number_from_f64_neg_inf");
    lines.push("movq %xmm0, %rax");
    lines.push("movabsq $0x8000000000000000, %rcx");
    lines.push("cmpq %rcx, %rax");
    lines.push("je L_ntsc_number_from_f64_alloc");
    // Integral fast-path: when xmm0 is integral and fits the tagged-int range,
    // return the tagged int directly (no heap box), mirroring the check in
    // _ntsc_number_normalize_int_runtime. Skips the box that normalize would
    // otherwise allocate then discard for the common integral case. NaN/+/-Inf
    // are already handled above.
    lines.push("cvttsd2si %xmm0, %rax");
    lines.push("cvtsi2sd %rax, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("jp L_ntsc_number_from_f64_alloc");
    lines.push("jne L_ntsc_number_from_f64_alloc");
    lines.push("movq %rax, %rcx");
    lines.push("shlq $3, %rcx");
    lines.push("movq %rcx, %rdx");
    lines.push("sarq $3, %rdx");
    lines.push("cmpq %rax, %rdx");
    lines.push("jne L_ntsc_number_from_f64_alloc");
    lines.push("leaq 1(%rcx), %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_alloc:");
    lines.push("movq $40, %rdi");
    lines.push("call _ntsc_alloc_heap");
    lines.push("movq $6, 0(%rax)");
    lines.push("movq $0, 8(%rax)");
    lines.push("movq $0, 16(%rax)");
    lines.push("movq $8, 24(%rax)");
    lines.push("movsd -8(%rbp), %xmm0");
    lines.push("movsd %xmm0, 32(%rax)");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_nan:");
    lines.push("movq $34, %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_pos_inf:");
    lines.push("movq $42, %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_neg_inf:");
    lines.push("movq $50, %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push("_ntsc_string_from_cstr:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $32, %rsp");
    lines.push("movq %rdi, -8(%rbp)");
    lines.push("call _strlen");
    lines.push("movq %rax, -16(%rbp)");
    lines.push("incq %rax");
    lines.push("movq %rax, %rdi");
    lines.push("call _ntsc_alloc_raw");
    lines.push("movq %rax, -24(%rbp)");
    lines.push("movq %rax, %rdi");
    lines.push("movq -8(%rbp), %rsi");
    lines.push("call _strcpy");
    lines.push("movq $48, %rdi");
    lines.push("call _ntsc_alloc_heap");
    lines.push("movq $5, 0(%rax)");
    lines.push("movq $0, 8(%rax)");
    lines.push("movq $0, 16(%rax)");
    lines.push("movq -16(%rbp), %rcx");
    lines.push("movq %rcx, 24(%rax)");
    lines.push("movq %rcx, %rdx");
    lines.push("shlq $3, %rdx");
    lines.push("addq $1, %rdx");
    lines.push("movq %rdx, 32(%rax)");
    lines.push("movq -24(%rbp), %rdx");
    lines.push("movq %rdx, 40(%rax)");
    lines.push("leave");
    lines.push("ret");
    // ToNumber preserves existing Number values and allocates no new box.
    lines.push(".globl _ntsc_number_from_value_runtime");
    lines.push("_ntsc_number_from_value_runtime:");
    lines.push("movq %rdi, %rax");
    lines.push("andq $7, %rax");
    lines.push("cmpq $1, %rax");
    lines.push("je L_ntsc_number_from_value_done");
    lines.push("testq %rax, %rax");
    lines.push("je L_ntsc_number_from_value_ref");
    lines.push("cmpq $10, %rdi");
    lines.push("je L_ntsc_number_from_value_zero");
    lines.push("cmpq $18, %rdi");
    lines.push("je L_ntsc_number_from_value_zero");
    lines.push("cmpq $26, %rdi");
    lines.push("je L_ntsc_number_from_value_one");
    lines.push("cmpq $42, %rdi");
    lines.push("je L_ntsc_number_from_value_done");
    lines.push("cmpq $50, %rdi");
    lines.push("je L_ntsc_number_from_value_done");
    lines.push("L_ntsc_number_from_value_nan:");
    lines.push("movq $34, %rax");
    lines.push("ret");
    lines.push("L_ntsc_number_from_value_zero:");
    lines.push("movq $1, %rax");
    lines.push("ret");
    lines.push("L_ntsc_number_from_value_one:");
    lines.push("movq $9, %rax");
    lines.push("ret");
    lines.push("L_ntsc_number_from_value_ref:");
    lines.push("testq %rdi, %rdi");
    lines.push("je L_ntsc_number_from_value_nan");
    lines.push("cmpq $6, 0(%rdi)");
    lines.push("jne L_ntsc_number_from_value_nan");
    lines.push("L_ntsc_number_from_value_done:");
    lines.push("movq %rdi, %rax");
    lines.push("ret");
    lines.push(".globl _ntsc_number_add_runtime");
    lines.push("_ntsc_number_add_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $16, %rsp");
    lines.push("movq %rsi, -8(%rbp)");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd %xmm0, -16(%rbp)");
    lines.push("movq -8(%rbp), %rdi");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd -16(%rbp), %xmm1");
    lines.push("addsd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_number_sub_runtime");
    lines.push("_ntsc_number_sub_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $16, %rsp");
    lines.push("movq %rsi, -8(%rbp)");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd %xmm0, -16(%rbp)");
    lines.push("movq -8(%rbp), %rdi");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd -16(%rbp), %xmm1");
    lines.push("subsd %xmm0, %xmm1");
    lines.push("movapd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_number_mul_runtime");
    lines.push("_ntsc_number_mul_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $16, %rsp");
    lines.push("movq %rsi, -8(%rbp)");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd %xmm0, -16(%rbp)");
    lines.push("movq -8(%rbp), %rdi");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd -16(%rbp), %xmm1");
    lines.push("mulsd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_number_div_runtime");
    lines.push("_ntsc_number_div_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $16, %rsp");
    lines.push("movq %rsi, -8(%rbp)");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd %xmm0, -16(%rbp)");
    lines.push("movq -8(%rbp), %rdi");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd -16(%rbp), %xmm1");
    lines.push("divsd %xmm0, %xmm1");
    lines.push("movapd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_number_mod_runtime");
    lines.push("_ntsc_number_mod_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $32, %rsp");
    lines.push("movq %rsi, -8(%rbp)");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd %xmm0, -16(%rbp)");
    lines.push("movq -8(%rbp), %rdi");
    lines.push("call _ntsc_value_to_double");
    lines.push("movsd %xmm0, -24(%rbp)");
    lines.push("movsd -16(%rbp), %xmm1");
    lines.push("movsd -24(%rbp), %xmm2");
    lines.push("ucomisd %xmm1, %xmm1");
    lines.push("jp L_ntsc_number_mod_nan");
    lines.push("ucomisd %xmm2, %xmm2");
    lines.push("jp L_ntsc_number_mod_nan");
    lines.push("ucomisd L_ntsc_number_pos_inf_double(%rip), %xmm1");
    lines.push("je L_ntsc_number_mod_nan");
    lines.push("ucomisd L_ntsc_number_neg_inf_double(%rip), %xmm1");
    lines.push("je L_ntsc_number_mod_nan");
    lines.push("xorpd %xmm3, %xmm3");
    lines.push("ucomisd %xmm3, %xmm2");
    lines.push("je L_ntsc_number_mod_nan");
    lines.push("ucomisd L_ntsc_number_pos_inf_double(%rip), %xmm2");
    lines.push("je L_ntsc_number_mod_return_left");
    lines.push("ucomisd L_ntsc_number_neg_inf_double(%rip), %xmm2");
    lines.push("je L_ntsc_number_mod_return_left");
    // FPREM truncates the quotient, unlike FPREM1. Repeat partial
    // reductions while C2 is set, then pop both x87 operands before calls.
    lines.push("fldl -24(%rbp)");
    lines.push("fldl -16(%rbp)");
    lines.push("L_ntsc_number_mod_reduce:");
    lines.push("fprem");
    lines.push("fnstsw %ax");
    lines.push("testw $1024, %ax");
    lines.push("jnz L_ntsc_number_mod_reduce");
    lines.push("fstpl -16(%rbp)");
    lines.push("fstp %st(0)");
    lines.push("movsd -16(%rbp), %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_mod_return_left:");
    lines.push("movsd -16(%rbp), %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_mod_nan:");
    lines.push("movq $34, %rax");
    lines.push("leave");
    lines.push("ret");
    // Relational operators of two strings compare their bytes, which gives the
    // order of their UTF-16 units but for a character of four bytes
    // (string-units.ts), and then their lengths; any other pair goes through
    // ToNumber. L_ntsc_value_string_order is a leaf with no libc call (the same
    // body serves the COFF build): %rdi/%rsi in and preserved, %r11 out (0 = not
    // two strings, 1 less, 2 equal, 3 greater), clobbers %rax %rcx %rdx %r8 %r10.
    lines.push("L_ntsc_value_string_order:");
    lines.push("xorl %r11d, %r11d");
    lines.push("testq $7, %rdi");
    lines.push("jne L_ntsc_value_string_order_ret");
    lines.push("testq %rdi, %rdi");
    lines.push("je L_ntsc_value_string_order_ret");
    lines.push("testq $7, %rsi");
    lines.push("jne L_ntsc_value_string_order_ret");
    lines.push("testq %rsi, %rsi");
    lines.push("je L_ntsc_value_string_order_ret");
    lines.push("cmpq $5, 0(%rdi)");
    lines.push("jne L_ntsc_value_string_order_ret");
    lines.push("cmpq $5, 0(%rsi)");
    lines.push("jne L_ntsc_value_string_order_ret");
    lines.push("movq 24(%rdi), %r8");
    lines.push("movq 24(%rsi), %r10");
    lines.push("movq 40(%rdi), %rax");
    lines.push("movq 40(%rsi), %rdx");
    lines.push("movq %r8, %rcx");
    lines.push("cmpq %r10, %rcx");
    lines.push("cmovaq %r10, %rcx");
    lines.push("L_ntsc_value_string_order_loop:");
    lines.push("testq %rcx, %rcx");
    lines.push("je L_ntsc_value_string_order_tail");
    lines.push("movzbl (%rax), %r11d");
    lines.push("cmpb (%rdx), %r11b");
    lines.push("jne L_ntsc_value_string_order_differ");
    lines.push("incq %rax");
    lines.push("incq %rdx");
    lines.push("decq %rcx");
    lines.push("jmp L_ntsc_value_string_order_loop");
    lines.push("L_ntsc_value_string_order_tail:");
    lines.push("cmpq %r10, %r8");
    lines.push("jb L_ntsc_value_string_order_less");
    lines.push("ja L_ntsc_value_string_order_greater");
    lines.push("movl $2, %r11d");
    lines.push("ret");
    emitX86StringOrderTail(lines);
    lines.push("L_ntsc_value_string_order_less:");
    lines.push("movl $1, %r11d");
    lines.push("ret");
    lines.push("L_ntsc_value_string_order_greater:");
    lines.push("movl $3, %r11d");
    lines.push("ret");
    lines.push("L_ntsc_value_string_order_ret:");
    lines.push("ret");
    // [name, double jump, string-order test (cmpq $n, %r11 + jump)]
    const relational: Array<[string, string, number, string]> = [
      ["ge", "jae", 2, "jae"],
      ["le", "jbe", 2, "jbe"],
      ["gt", "ja", 3, "je"],
      ["lt", "jb", 1, "je"],
    ];
    for (const [name, doubleJump, order, orderJump] of relational) {
      lines.push(`.globl _ntsc_number_${name}_runtime`);
      lines.push(`_ntsc_number_${name}_runtime:`);
      lines.push("pushq %rbp");
      lines.push("movq %rsp, %rbp");
      lines.push("subq $16, %rsp");
      lines.push("call L_ntsc_value_string_order");
      lines.push("testq %r11, %r11");
      lines.push(`je L_ntsc_number_${name}_numeric`);
      lines.push(`cmpq $${order}, %r11`);
      lines.push(`${orderJump} L_ntsc_number_${name}_true`);
      lines.push(`jmp L_ntsc_number_${name}_false`);
      lines.push(`L_ntsc_number_${name}_numeric:`);
      lines.push("movq %rsi, -8(%rbp)");
      lines.push("call _ntsc_value_to_double");
      lines.push("movsd %xmm0, -16(%rbp)");
      lines.push("movq -8(%rbp), %rdi");
      lines.push("call _ntsc_value_to_double");
      lines.push("movsd -16(%rbp), %xmm1");
      lines.push("ucomisd %xmm0, %xmm1");
      lines.push(`jp L_ntsc_number_${name}_false`);
      lines.push(`${doubleJump} L_ntsc_number_${name}_true`);
      lines.push(`L_ntsc_number_${name}_false:`);
      lines.push("movq $18, %rax");
      lines.push("leave");
      lines.push("ret");
      lines.push(`L_ntsc_number_${name}_true:`);
      lines.push("movq $26, %rax");
      lines.push("leave");
      lines.push("ret");
    }
    lines.push(".globl _ntsc_number_truthy_flag_runtime");
    lines.push("_ntsc_number_truthy_flag_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("call _ntsc_value_to_double");
    lines.push("ucomisd %xmm0, %xmm0");
    lines.push("jp L_ntsc_number_truthy_false");
    lines.push("xorpd %xmm1, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("je L_ntsc_number_truthy_false");
    lines.push("movq $1, %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_truthy_false:");
    lines.push("movq $0, %rax");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_number_to_string_runtime");
    lines.push("_ntsc_number_to_string_runtime:");
    lines.push("movq $0, %rsi");
    lines.push("jmp L_ntsc_number_to_string_entry");
    lines.push(".globl _ntsc_number_to_console_string_runtime");
    lines.push("_ntsc_number_to_console_string_runtime:");
    lines.push("movq $1, %rsi");
    lines.push("L_ntsc_number_to_string_entry:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("subq $96, %rsp");
    lines.push("movq %rdi, -8(%rbp)");
    lines.push("movq %rsi, -88(%rbp)");
    lines.push("movq $34, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("je L_ntsc_number_to_string_nan");
    lines.push("movq $42, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("je L_ntsc_number_to_string_pos_inf");
    lines.push("movq $50, %rax");
    lines.push("cmpq %rax, %rdi");
    lines.push("je L_ntsc_number_to_string_neg_inf");
    lines.push("movq -8(%rbp), %rdi");
    lines.push("call _ntsc_value_to_double");
    // String(-0) is "0"; console retains its observable negative-zero spelling.
    lines.push("cmpq $0, -88(%rbp)");
    lines.push("jne L_ntsc_number_to_string_format");
    lines.push("xorpd %xmm1, %xmm1");
    lines.push("ucomisd %xmm1, %xmm0");
    lines.push("jp L_ntsc_number_to_string_format");
    lines.push("jne L_ntsc_number_to_string_format");
    lines.push("xorpd %xmm0, %xmm0");
    lines.push("L_ntsc_number_to_string_format:");
    // A whole number up to 2^53 is written here, as in arm64.ts; the multiplication by 0xCCCCCCCCCCCCCCCD divides by ten.
    lines.push(
      "cvttsd2siq %xmm0, %rax", "cvtsi2sdq %rax, %xmm1", "movq %xmm0, %rcx", "movq %xmm1, %rdx", "cmpq %rcx, %rdx", "jne L_ntsc_number_to_string_long",
      "movq %rax, %rcx", "sarq $63, %rcx", "xorq %rcx, %rax", "subq %rcx, %rax",
      "movq %rax, %rdx", "shrq $53, %rdx", "jne L_ntsc_number_to_string_long",
      "leaq -17(%rbp), %rdi", "movb $0, (%rdi)", "movabsq $0xCCCCCCCCCCCCCCCD, %r8",
      "L_ntsc_number_to_string_digit:",
      "movq %rax, %r9", "mulq %r8", "shrq $3, %rdx", "leaq (%rdx,%rdx,4), %r10", "addq %r10, %r10", "subq %r10, %r9", "addb $48, %r9b",
      "decq %rdi", "movb %r9b, (%rdi)", "movq %rdx, %rax", "testq %rax, %rax", "jne L_ntsc_number_to_string_digit",
      "testq %rcx, %rcx", "je L_ntsc_number_to_string_made", "decq %rdi", "movb $45, (%rdi)", "jmp L_ntsc_number_to_string_made",
      "L_ntsc_number_to_string_long:",
    );
    lines.push("movsd %xmm0, -16(%rbp)");
    lines.push("leaq -80(%rbp), %rdi");
    lines.push("movsd -16(%rbp), %xmm0");
    lines.push("movl $64, %esi");
    if (isElf) {
      // musl has no __snprintf_chk.
      lines.push("leaq L_ntsc_number_fmt(%rip), %rdx", "movb $1, %al", "call _snprintf");
    } else {
      lines.push("xorl %edx, %edx", "movq $-1, %rcx", "leaq L_ntsc_number_fmt(%rip), %r8", "movb $1, %al", "call ___snprintf_chk");
    }
    lines.push("leaq -80(%rbp), %rdi");
    lines.push("L_ntsc_number_to_string_made:");
    lines.push("call _ntsc_string_from_cstr");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_to_string_nan:");
    lines.push("leaq L_ntsc_number_nan_str(%rip), %rdi");
    lines.push("call _ntsc_string_from_cstr");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_to_string_pos_inf:");
    lines.push("leaq L_ntsc_number_pos_inf_str(%rip), %rdi");
    lines.push("call _ntsc_string_from_cstr");
    lines.push("leave");
    lines.push("ret");
    lines.push("L_ntsc_number_to_string_neg_inf:");
    lines.push("leaq L_ntsc_number_neg_inf_str(%rip), %rdi");
    lines.push("call _ntsc_string_from_cstr");
    lines.push("leave");
    lines.push("ret");
    for (const [name, mode] of [["ceil", 2], ["floor", 1]] as const) {
      lines.push(`.globl _ntsc_math_${name}_runtime`);
      lines.push(`_ntsc_math_${name}_runtime:`);
      lines.push("pushq %rbp");
      lines.push("movq %rsp, %rbp");
      lines.push("call _ntsc_value_to_double");
      lines.push(`roundsd $${mode}, %xmm0, %xmm0`);
      lines.push("call _ntsc_number_from_f64");
      lines.push("leave");
      lines.push("ret");
    }
    lines.push(".globl _ntsc_number_neg_runtime");
    lines.push("_ntsc_number_neg_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("call _ntsc_value_to_double");
    lines.push("movabsq $0x8000000000000000, %rax");
    lines.push("movq %rax, %xmm1");
    lines.push("xorpd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    // MAXSD/MINSD return the second operand for NaN and for equal inputs, so
    // they only decide ordered, distinct values. NaN propagates through ADDSD;
    // equal inputs merge bitwise, which keeps +0 for max (AND) and -0 for min (OR).
    for (const [name, pick, mergeEqual] of [
      ["max", "maxsd", "andpd"], ["min", "minsd", "orpd"],
    ] as const) {
      lines.push(`.globl _ntsc_math_${name}_runtime`);
      lines.push(`_ntsc_math_${name}_runtime:`);
      lines.push("pushq %rbp");
      lines.push("movq %rsp, %rbp");
      lines.push("subq $16, %rsp");
      lines.push("movq %rsi, -8(%rbp)");
      lines.push("call _ntsc_value_to_double");
      lines.push("movsd %xmm0, -16(%rbp)");
      lines.push("movq -8(%rbp), %rdi");
      lines.push("call _ntsc_value_to_double");
      lines.push("movsd -16(%rbp), %xmm1");
      lines.push("ucomisd %xmm1, %xmm0");
      lines.push(`jp L_ntsc_math_${name}_nan`);
      lines.push(`jne L_ntsc_math_${name}_ordered`);
      lines.push(`${mergeEqual} %xmm1, %xmm0`);
      lines.push(`jmp L_ntsc_math_${name}_done`);
      lines.push(`L_ntsc_math_${name}_nan:`);
      lines.push("addsd %xmm1, %xmm0");
      lines.push(`jmp L_ntsc_math_${name}_done`);
      lines.push(`L_ntsc_math_${name}_ordered:`);
      lines.push(`${pick} %xmm1, %xmm0`);
      lines.push(`L_ntsc_math_${name}_done:`);
      lines.push("call _ntsc_number_from_f64");
      lines.push("leave");
      lines.push("ret");
    }
    // Two different words are equal only as two strings of the same bytes, or as two numbers when at least one is
    // boxed. Everything else is answered here, without a frame. Bytes and length are compared, not up to a NUL
    // (KNOWN_ISSUES §100); constants with the same text share their data.
    lines.push(...`
.globl _ntsc_value_strict_eq_runtime
_ntsc_value_strict_eq_runtime:
cmpq %rsi, %rdi
je L_ntsc_value_strict_eq_same
movq %rdi, %rax
orq %rsi, %rax
testq $7, %rax
jne L_ntsc_value_strict_eq_mixed
testq %rdi, %rdi
je L_ntsc_value_strict_eq_false
testq %rsi, %rsi
je L_ntsc_value_strict_eq_false
movq (%rdi), %rax
cmpq (%rsi), %rax
jne L_ntsc_value_strict_eq_false
cmpq $6, %rax
je L_ntsc_value_strict_eq_numeric
cmpq $8, %rax
je L_ntsc_value_strict_eq_pointer
cmpq $5, %rax
jne L_ntsc_value_strict_eq_false
movq 24(%rdi), %rax
cmpq 24(%rsi), %rax
jne L_ntsc_value_strict_eq_false
movq 40(%rdi), %rcx
movq 40(%rsi), %rdx
cmpq %rcx, %rdx
je L_ntsc_value_strict_eq_true
L_ntsc_value_strict_eq_words:
subq $8, %rax
jl L_ntsc_value_strict_eq_rest
movq (%rcx), %r11
cmpq (%rdx), %r11
jne L_ntsc_value_strict_eq_false
addq $8, %rcx
addq $8, %rdx
jmp L_ntsc_value_strict_eq_words
L_ntsc_value_strict_eq_rest:
addq $8, %rax
je L_ntsc_value_strict_eq_true
L_ntsc_value_strict_eq_bytes:
movzbl (%rcx), %r11d
cmpb (%rdx), %r11b
jne L_ntsc_value_strict_eq_false
incq %rcx
incq %rdx
decq %rax
jne L_ntsc_value_strict_eq_bytes
L_ntsc_value_strict_eq_true:
movq $26, %rax
ret
L_ntsc_value_strict_eq_mixed:
movq %rdi, %rcx
movq %rsi, %rdx
testq $7, %rdi
je L_ntsc_value_strict_eq_boxed
testq $7, %rsi
jne L_ntsc_value_strict_eq_false
movq %rsi, %rcx
movq %rdi, %rdx
L_ntsc_value_strict_eq_boxed:
testq %rcx, %rcx
je L_ntsc_value_strict_eq_false
cmpq $6, (%rcx)
jne L_ntsc_value_strict_eq_false
testq $1, %rdx
jne L_ntsc_value_strict_eq_numeric
cmpq $42, %rdx
jae L_ntsc_value_strict_eq_numeric
L_ntsc_value_strict_eq_false:
movq $18, %rax
ret
L_ntsc_value_strict_eq_pointer:
movq 32(%rdi), %rax
cmpq 32(%rsi), %rax
je L_ntsc_value_strict_eq_true
jmp L_ntsc_value_strict_eq_false
L_ntsc_value_strict_eq_same:
cmpq $34, %rdi
jne L_ntsc_value_strict_eq_true
jmp L_ntsc_value_strict_eq_false
L_ntsc_value_strict_eq_numeric:
pushq %rbp
movq %rsp, %rbp
subq $16, %rsp
movq %rsi, -8(%rbp)
call _ntsc_value_to_double
movsd %xmm0, -16(%rbp)
movq -8(%rbp), %rdi
call _ntsc_value_to_double
movsd -16(%rbp), %xmm1
leave
ucomisd %xmm0, %xmm1
jp L_ntsc_value_strict_eq_false
je L_ntsc_value_strict_eq_true
jmp L_ntsc_value_strict_eq_false
.globl _ntsc_value_strict_ne_runtime
_ntsc_value_strict_ne_runtime:
pushq %rbp
movq %rsp, %rbp
call _ntsc_value_strict_eq_runtime
xorq $8, %rax
leave
ret`.trim().split("\n"));
  },
  emitRuntimePerformanceHelpers(lines) {
    lines.push(isElf ? ".section .bss" : ".section __DATA,__bss");
    lines.push(".p2align 3");
    lines.push("_ntsc_perf_origin_initialized:");
    lines.push(".space 8");
    lines.push("_ntsc_perf_origin_mono_ns:");
    lines.push(".space 8");
    lines.push("_ntsc_perf_origin_real_ns:");
    lines.push(".space 8");
    lines.push(".text");
    lines.push("_ntsc_perf_ensure_origin:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("movq _ntsc_perf_origin_initialized(%rip), %rax");
    lines.push("cmpq $0, %rax");
    lines.push("jne L_ntsc_perf_ensure_origin_done");
    lines.push("movq $4, %rdi");
    emitClockNanoseconds(lines);
    lines.push("movq %rax, _ntsc_perf_origin_mono_ns(%rip)");
    lines.push("movq $0, %rdi");
    emitClockNanoseconds(lines);
    lines.push("movq %rax, _ntsc_perf_origin_real_ns(%rip)");
    lines.push("movq $1, %rax");
    lines.push("movq %rax, _ntsc_perf_origin_initialized(%rip)");
    lines.push("L_ntsc_perf_ensure_origin_done:");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_perf_now_runtime");
    lines.push("_ntsc_perf_now_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("call _ntsc_perf_ensure_origin");
    lines.push("movq $4, %rdi");
    emitClockNanoseconds(lines);
    lines.push("subq _ntsc_perf_origin_mono_ns(%rip), %rax");
    lines.push("cmpq $1, %rax");
    lines.push("jge L_ntsc_perf_now_positive");
    lines.push("movq $1, %rax");
    lines.push("L_ntsc_perf_now_positive:");
    lines.push("cvtsi2sd %rax, %xmm0");
    lines.push("movsd L_ntsc_number_million_double(%rip), %xmm1");
    lines.push("divsd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_perf_time_origin_runtime");
    lines.push("_ntsc_perf_time_origin_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("call _ntsc_perf_ensure_origin");
    lines.push("movq _ntsc_perf_origin_real_ns(%rip), %rax");
    lines.push("cvtsi2sd %rax, %xmm0");
    lines.push("movsd L_ntsc_number_million_double(%rip), %xmm1");
    lines.push("divsd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
  },
  emitRuntimePerformanceNowHelper(lines) {
    lines.push(isElf ? ".section .bss" : ".section __DATA,__bss");
    lines.push(".p2align 3");
    lines.push("_ntsc_perf_origin_initialized:");
    lines.push(".space 8");
    lines.push("_ntsc_perf_origin_mono_ns:");
    lines.push(".space 8");
    lines.push(".text");
    lines.push("_ntsc_perf_ensure_origin:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("movq _ntsc_perf_origin_initialized(%rip), %rax");
    lines.push("cmpq $0, %rax");
    lines.push("jne L_ntsc_perf_ensure_origin_done");
    lines.push("movq $4, %rdi");
    emitClockNanoseconds(lines);
    lines.push("movq %rax, _ntsc_perf_origin_mono_ns(%rip)");
    lines.push("movq $1, %rax");
    lines.push("movq %rax, _ntsc_perf_origin_initialized(%rip)");
    lines.push("L_ntsc_perf_ensure_origin_done:");
    lines.push("leave");
    lines.push("ret");
    lines.push(".globl _ntsc_perf_now_runtime");
    lines.push("_ntsc_perf_now_runtime:");
    lines.push("pushq %rbp");
    lines.push("movq %rsp, %rbp");
    lines.push("call _ntsc_perf_ensure_origin");
    lines.push("movq $4, %rdi");
    emitClockNanoseconds(lines);
    lines.push("subq _ntsc_perf_origin_mono_ns(%rip), %rax");
    lines.push("cmpq $1, %rax");
    lines.push("jge L_ntsc_perf_now_positive");
    lines.push("movq $1, %rax");
    lines.push("L_ntsc_perf_now_positive:");
    lines.push("cvtsi2sd %rax, %xmm0");
    lines.push("movsd L_ntsc_number_million_double(%rip), %xmm1");
    lines.push("divsd %xmm1, %xmm0");
    lines.push("call _ntsc_number_from_f64");
    lines.push("leave");
    lines.push("ret");
  },

  movImm(lines, dst, value) {
    // Acima de 2^53 `${value}` imprime os digitos MAIS CURTOS que voltam ao mesmo double (2^60 vira
    // 1152921504606847000, que e outro inteiro): o imediato tem de sair exato.
    const text = Number.isInteger(value) && !Number.isSafeInteger(value) ? BigInt(value).toString() : `${value}`;
    lines.push(`movq $${text}, ${dst}`);
  },
  mov(lines, dst, src) {
    lines.push(`movq ${src}, ${dst}`);
  },
  add(lines, dst, a, b) {
    emitBinary(lines, dst, a, b, "addq");
  },
  addImm(lines, dst, src, value, _nextTemp) {
    if (dst !== src) lines.push(`movq ${src}, ${dst}`);
    lines.push(`addq $${value}, ${dst}`);
  },
  sub(lines, dst, a, b) {
    emitBinary(lines, dst, a, b, "subq", false);
  },
  mul(lines, dst, a, b) {
    if (dst === b && dst !== a) {
      lines.push(`pushq ${b}`, `movq ${a}, ${dst}`, `imulq (%rsp), ${dst}`, "addq $8, %rsp");
    } else {
      if (dst !== a) lines.push(`movq ${a}, ${dst}`);
      lines.push(`imulq ${b}, ${dst}`);
    }
  },
  div(lines, dst, a, b) {
    emitDivision(lines, dst, a, b, false);
  },
  mod(lines, dst, a, b, _nextTemp) {
    emitDivision(lines, dst, a, b, true);
  },
  toInt32(lines, dst, src) {
    const dst32 = to32(dst);
    const src32 = to32(src);
    if (dst !== src) lines.push(`movl ${src32}, ${dst32}`);
    lines.push(`movslq ${dst32}, ${dst}`);
  },
  toUint32(lines, dst, src) {
    const dst32 = to32(dst);
    const src32 = to32(src);
    if (dst !== src) lines.push(`movl ${src32}, ${dst32}`);
    else lines.push(`movl ${dst32}, ${dst32}`);
  },
  and(lines, dst, a, b) {
    emitBinary(lines, dst, a, b, "andq");
  },
  andImm(lines, dst, src, value, _nextTemp) {
    if (dst !== src) lines.push(`movq ${src}, ${dst}`);
    lines.push(`andq $${Math.trunc(value)}, ${dst}`);
  },
  or(lines, dst, a, b) {
    emitBinary(lines, dst, a, b, "orq");
  },
  xor(lines, dst, a, b) {
    emitBinary(lines, dst, a, b, "xorq");
  },
  not(lines, dst, a) {
    lines.push(`movq ${a}, ${dst}`);
    lines.push(`notq ${dst}`);
  },
  shl(lines, dst, a, b) {
    emitVariableShift(lines, dst, a, b, "shlq");
  },
  shlImm(lines, dst, src, bits) {
    if (dst !== src) lines.push(`movq ${src}, ${dst}`);
    lines.push(`shlq $${bits}, ${dst}`);
  },
  shr(lines, dst, a, b) {
    emitVariableShift(lines, dst, a, b, "sarq");
  },
  shrImm(lines, dst, src, bits) {
    if (dst !== src) lines.push(`movq ${src}, ${dst}`);
    lines.push(`sarq $${bits}, ${dst}`);
  },
  ushr(lines, dst, a, b) {
    emitVariableShift(lines, dst, a, b, "shrq");
  },
  ushrImm(lines, dst, src, bits) {
    if (dst !== src) lines.push(`movq ${src}, ${dst}`);
    lines.push(`shrq $${bits}, ${dst}`);
  },
  xorImm(lines, dst, a, value, _nextTemp) {
    lines.push(`movq ${a}, ${dst}`);
    lines.push(`xorq $${value}, ${dst}`);
  },
  cmp(lines, dst, a, b, op) {
    lines.push(`cmpq ${b}, ${a}`);
    lines.push(`set${CMP_MAP[op] ?? "e"} ${to8(dst)}`);
    lines.push(`movzbq ${to8(dst)}, ${dst}`);
  },
  branchCmp(lines, a, b, op, label) {
    const cc = CMP_MAP[op] ?? "e";
    lines.push(`cmpq ${b}, ${a}`);
    lines.push(`j${cc} ${label}`);
  },
  ret(lines) {
    lines.push("ret");
  },
  retValue(lines, reg) {
    if (reg !== "%rax") lines.push(`movq ${reg}, %rax`);
    lines.push("ret");
  },

  writeStdout(lines, bufLabel, len) {
    // macOS x86_64: write = 0x2000004 (Unix class + SYS_write)
    lines.push(`mov $${isElf ? 1 : 33554436}, %rax`);
    lines.push(`mov $1, %rdi`);
    lines.push(`lea ${bufLabel}(%rip), %rsi`);
    lines.push(`mov $${len}, %rdx`);
    lines.push(target.platform === "windows" ? "call _write" : "syscall");
  },

  writeStdoutNumber(lines, reg, _nextTemp, id, stream) {
    const L = `.L_itoa${id}`;
    // Value in reg -> decimal string in _itoa_buf. Use only rax,rbx,r10,r11 to avoid clobbering var regs (r12-r15).
    lines.push(`movq ${reg}, %r10`);
    lines.push(`movq $10, %rbx`);
    lines.push(`lea _itoa_buf+20(%rip), %r11`);
    lines.push(`xorq %rcx, %rcx`); // rcx: sign flag (0 = non-negative, 1 = negative)
    lines.push(`testq %r10, %r10`);
    lines.push(`jns ${L}_abs`);
    lines.push(`negq %r10`); // print magnitude with unsigned divq, prepend '-' later
    lines.push(`movq $1, %rcx`);
    lines.push(`${L}_abs:`);
    lines.push(`testq %r10, %r10`);
    lines.push(`jnz ${L}_loop`);
    lines.push(`movb $48, (%r11)`);
    lines.push(`mov $${isElf ? 1 : 33554436}, %rax`);
    lines.push(`mov $${stream}, %rdi`);
    lines.push(`mov %r11, %rsi`);
    lines.push(`mov $1, %rdx`);
    lines.push(target.platform === "windows" ? "call _write" : "syscall");
    lines.push(`jmp ${L}_done`);
    lines.push(`${L}_loop:`);
    lines.push(`movq %r10, %rax`);
    lines.push(`xorq %rdx, %rdx`);
    lines.push(`divq %rbx`);
    lines.push(`addq $48, %rdx`);
    lines.push(`movb %dl, (%r11)`);
    lines.push(`decq %r11`);
    lines.push(`movq %rax, %r10`);
    lines.push(`testq %rax, %rax`);
    lines.push(`jnz ${L}_loop`);
    lines.push(`testq %rcx, %rcx`);
    lines.push(`jz ${L}_nosign`);
    lines.push(`movb $45, (%r11)`); // '-' immediately below most-significant digit
    lines.push(`jmp ${L}_haslen`);
    lines.push(`${L}_nosign:`);
    lines.push(`incq %r11`);
    lines.push(`${L}_haslen:`);
    lines.push(`lea _itoa_buf(%rip), %rcx`);
    lines.push(`addq $21, %rcx`);
    lines.push(`subq %r11, %rcx`);
    lines.push(`movq %rcx, %rdx`);
    lines.push(`mov $${isElf ? 1 : 33554436}, %rax`);
    lines.push(`mov $${stream}, %rdi`);
    lines.push(`mov %r11, %rsi`);
    lines.push(target.platform === "windows" ? "call _write" : "syscall");
    lines.push(`${L}_done:`);
  },

  loadMem(lines, dst, label, _nextTemp) {
    lines.push(`movq ${label}(%rip), ${dst}`);
  },
  storeMem(lines, label, src, _nextTemp) {
    lines.push(`movq ${src}, ${label}(%rip)`);
  },
  jumpIfZeroNear(lines, reg, label) {
    lines.push(`testq ${reg}, ${reg}`, `jz ${label}`);
  },
  jumpIfNonZero(lines, reg, label) {
    lines.push(`testq ${reg}, ${reg}`);
    lines.push(`jnz ${label}`);
  },
  jump(lines, label) {
    lines.push(`jmp ${label}`);
  },
  emitLabel(lines, label) {
    lines.push(`${label}:`);
  },
  call(lines, symbol) {
    const sym = symbol.startsWith("_") || symbol.startsWith(".") ? symbol : `_${symbol}`;
    lines.push(`call ${sym}`);
  },
  writeStdoutFromPtr(lines, ptrReg, nextTemp, id, stream) {
    const L = (s: string) => `.L_wsp${id}_${s}`;
    const cnt = nextTemp();
    const tmp = nextTemp();
    lines.push(`movq ${ptrReg}, %rsi`);
    lines.push(`xorq ${cnt}, ${cnt}`); // cnt = 0
    lines.push(`${L("loop")}:`);
    lines.push(`cmpq $1048576, ${cnt}`); // 1MB max to prevent infinite loop
    lines.push(`jae ${L("done")}`);
    lines.push(`movzbq (%rsi, ${cnt}), ${tmp}`);
    lines.push(`testq ${tmp}, ${tmp}`);
    lines.push(`jz ${L("done")}`);
    lines.push(`incq ${cnt}`);
    lines.push(`jmp ${L("loop")}`);
    lines.push(`${L("done")}:`);
    // nextTemp may select rax: consume the counted length before writing
    // the syscall number (or fd) into a register that can alias that temp.
    lines.push(`movq ${cnt}, %rdx`);
    lines.push(`mov $${isElf ? 1 : 33554436}, %rax`);
    lines.push(`mov $${stream}, %rdi`);
    lines.push(target.platform === "windows" ? "call _write" : "syscall");
  },
  loadFromReg(lines, dst, baseReg, offset, _nextTemp) {
    if (offset === 0) lines.push(`movq (${baseReg}), ${dst}`);
    else lines.push(`movq ${offset}(${baseReg}), ${dst}`);
  },
  storeToReg(lines, baseReg, offset, src, _nextTemp) {
    if (offset === 0) lines.push(`movq ${src}, (${baseReg})`);
    else lines.push(`movq ${src}, ${offset}(${baseReg})`);
  },
  loadFromRegSized(lines, dst, baseReg, offset, bytes, signed, _nextTemp) {
    const mem = offset === 0 ? `(${baseReg})` : `${offset}(${baseReg})`;
    const d32 = to32(dst);
    switch (bytes) {
      case 8:
        lines.push(`movq ${mem}, ${dst}`);
        break;
      case 4:
        if (signed) lines.push(`movslq ${mem}, ${dst}`);
        else lines.push(`movl ${mem}, ${d32}`); // zero-extends to 64
        break;
      case 2:
        if (signed) lines.push(`movswq ${mem}, ${dst}`);
        else lines.push(`movzwl ${mem}, ${d32}`);
        break;
      case 1:
        if (signed) lines.push(`movsbq ${mem}, ${dst}`);
        else lines.push(`movzbl ${mem}, ${d32}`);
        break;
    }
  },
  storeToRegSized(lines, baseReg, offset, src, bytes, _nextTemp) {
    const mem = offset === 0 ? `(${baseReg})` : `${offset}(${baseReg})`;
    switch (bytes) {
      case 8:
        lines.push(`movq ${src}, ${mem}`);
        break;
      case 4:
        lines.push(`movl ${to32(src)}, ${mem}`);
        break;
      case 2:
        lines.push(`movw ${to16(src)}, ${mem}`);
        break;
      case 1:
        lines.push(`movb ${to8(src)}, ${mem}`);
        break;
    }
  },
  loadGlobalAddress(lines, dst, label) {
    const sym =
      label.startsWith(".") || label.startsWith("_") ? label : `_${label}`;
    lines.push(`lea ${sym}(%rip), ${dst}`);
  },
  callReg(lines, reg) {
    lines.push(`call *${reg}`);
  },
  reserveOutgoingStackArgs(lines, slotCount, _nextTemp) {
    const bytes = alignedOutgoingStackBytes(slotCount);
    if (bytes > 0) lines.push(`subq $${bytes}, %rsp`);
  },
  releaseOutgoingStackArgs(lines, slotCount, _nextTemp) {
    const bytes = alignedOutgoingStackBytes(slotCount);
    if (bytes > 0) lines.push(`addq $${bytes}, %rsp`);
  },
  storeOutgoingStackArg(lines, index, src, _nextTemp) {
    lines.push(`movq ${src}, ${index * 8}(%rsp)`);
  },
  storeOutgoingFloatStackArg(lines, index, baseReg, offset, bits, _nextTemp) {
    const src = offset === 0 ? `(${baseReg})` : `${offset}(${baseReg})`;
    const dst = `${index * 8}(%rsp)`;
    if (bits === 32) {
      lines.push(`movss ${src}, %xmm15`);
      lines.push(`movss %xmm15, ${dst}`);
      return;
    }
    lines.push(`movsd ${src}, %xmm15`);
    lines.push(`movsd %xmm15, ${dst}`);
  },
  loadIncomingStackArg(lines, dst, index, _nextTemp) {
    lines.push(`movq ${16 + index * 8}(%rbp), ${dst}`);
  },
  loadIncomingStackArgDyn(lines, dst, indexReg, _nextTemp) {
    lines.push(`movq 16(%rbp,${indexReg},8), ${dst}`);
  },
  // Call info: a 16-byte block above the outgoing arguments, its address in
  // r10 (the SysV static-chain register: not an argument, kept by PLT entries).
  // The call target is a callee-saved var register, never r10.
  reserveCallInfo(lines) {
    lines.push("subq $16, %rsp");
  },
  storeCallInfo(lines, slot, src) {
    lines.push(`movq ${src}, ${slot * 8}(%rsp)`);
  },
  bindCallInfo(lines, outgoingSlotCount) {
    lines.push(`leaq ${alignedOutgoingStackBytes(outgoingSlotCount)}(%rsp), %r10`);
  },
  releaseCallInfo(lines) {
    lines.push("addq $16, %rsp");
  },
  stashCallInfo(lines, thisOffset, argcOffset, _nextTemp) {
    lines.push("movq (%r10), %rax");
    lines.push(`movq %rax, ${-thisOffset}(%rbp)`);
    lines.push("movq 8(%r10), %rax");
    lines.push(`movq %rax, ${-argcOffset}(%rbp)`);
  },
  storeFloatReturn(lines, baseReg, offset, bits, _nextTemp) {
    const addr = offset === 0 ? `(${baseReg})` : `${offset}(${baseReg})`;
    if (bits === 32) {
      lines.push("cvtsd2ss %xmm0, %xmm0");
      lines.push(`movss %xmm0, ${addr}`);
      return;
    }
    lines.push(`movsd %xmm0, ${addr}`);
  },
  loadFloatArg(lines, index, baseReg, offset, bits, _nextTemp) {
    const reg = FLOAT_ARG_REGS[index];
    if (!reg) {
      throw new Error(`[asm:x86_64] float arg index out of range: ${index}`);
    }
    const addr = offset === 0 ? `(${baseReg})` : `${offset}(${baseReg})`;
    if (bits === 32) {
      lines.push(`movss ${addr}, ${reg}`);
      return;
    }
    lines.push(`movsd ${addr}, ${reg}`);
  },
  storeFloatArg(lines, index, baseReg, offset, bits, _nextTemp) {
    const reg = FLOAT_ARG_REGS[index];
    if (!reg) {
      throw new Error(`[asm:x86_64] float arg index out of range: ${index}`);
    }
    const addr = offset === 0 ? `(${baseReg})` : `${offset}(${baseReg})`;
    if (bits === 32) {
      lines.push(`movss ${reg}, ${addr}`);
      return;
    }
    lines.push(`movsd ${reg}, ${addr}`);
  },
  promoteFloatReturnF32ToF64(lines) {
    lines.push("cvtss2sd %xmm0, %xmm0");
  },
  };
}

/**
 * The number in xmm0 modulo 2^32, in eax; 0 for NaN and the infinities. The conversion gives the lowest integer for what
 * does not fit in 64 bits: from there on, the low word is that of the mantissa moved left by the exponent.
 */
function lowWordOfDouble(label: string): string[] {
  return [
    "cvttsd2si %xmm0, %rax", "cmpq $1, %rax", `jno ${label}_done`,
    "movq %xmm0, %rax", "movq %rax, %rdx", "movq %rax, %rcx", "shrq $52, %rcx", "andl $2047, %ecx", "subl $1075, %ecx", "cmpl $31, %ecx", `ja ${label}_zero`,
    "shll %cl, %eax", "testq %rdx, %rdx", `jns ${label}_done`, "negl %eax", `jmp ${label}_done`,
    `${label}_zero:`, "xorl %eax, %eax", `${label}_done:`,
  ];
}

export const x86_64: ArchBackend = createX86_64Backend({
  platform: "darwin",
  format: "macho",
  artifactMode: "executable",
});
