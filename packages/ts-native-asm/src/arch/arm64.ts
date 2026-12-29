import { emitArm64CryptoHelpers } from "./arm64-crypto.ts";
import { emitArm64StringJoin, emitArm64StringOrderTail, emitArm64StringUnits } from "./string-units.ts";
import { WIDE_POINTER_MESSAGE, WIDE_POINTER_MESSAGE_BYTES } from "../runtime-messages.ts";
import type { ApplyCallLayout, ArchBackend, AsmTarget } from "./types.ts";
import { isExportedSharedSymbol as isExportedSharedSymbolByPolicy } from "../exported-symbols";

const ARG_REGS = ["x0", "x1", "x2", "x3", "x4", "x5", "x6", "x7"];
const FLOAT_ARG_REGS = ["d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"];
const TEMP_REGS = [
  "x9",
  "x10",
  "x11",
  "x12",
  "x13",
  "x14",
  "x15",
  "x19",
  "x20",
  "x21",
  "x22",
  "x23",
  "x24",
  "x25",
  "x26",
  "x27",
  "x28",
];
const ALLOCABLE_REGS = ["x13", "x14", "x15", "x12", "x11"];
const CALLER_SAVED_REGS = [
  "x0",
  "x1",
  "x2",
  "x3",
  "x4",
  "x5",
  "x6",
  "x7",
  "x8",
  "x9",
  "x10",
  "x11",
  "x12",
  "x13",
  "x14",
  "x15",
];
const CALLEE_SAVED_REGS = ["x19", "x20", "x21", "x22", "x23", "x24", "x25", "x26", "x27", "x28", "x29"];
const CMP_MAP: Record<string, string> = {
  eq: "eq", strictEq: "eq", ne: "ne", strictNe: "ne",
  lt: "lt", le: "le", gt: "gt", ge: "ge",
  // Comparacoes SEM SINAL (lane raw: enderecos acima de 2^31 nao sao negativos).
  ult: "lo", ule: "ls", ugt: "hi", uge: "hs",
};

// Trechos contiguos de bits 1 de `value` (positivo, ate 32 bits), cada um como mascara.
function onesRuns(value: number): number[] {
  const runs: number[] = [];
  let rest = value;
  let shift = 0;
  while (rest > 0) {
    if (rest % 2 === 0) {
      rest = Math.floor(rest / 2);
      shift++;
      continue;
    }
    let len = 0;
    while (rest % 2 === 1) {
      rest = Math.floor(rest / 2);
      len++;
    }
    runs.push((2 ** len - 1) * 2 ** shift);
    shift += len;
  }
  return runs;
}

function isLowBitsMask(value: number): boolean {
  if (!Number.isInteger(value) || value <= 0) return false;
  const v = BigInt(value);
  return (v & (v + 1n)) === 0n;
}

function toWReg(reg: string): string {
  return reg.startsWith("x") ? `w${reg.slice(1)}` : reg;
}

/** A distance from `sp` or from the frame, in a register: `mov` takes 16 bits, and a function with very many values has a larger frame. */
function putDistance(lines: string[], register: string, distance: number): void {
  if (distance <= 0xffff) { lines.push(`mov ${register}, #${distance}`); return; }
  lines.push(`movz ${register}, #${distance & 0xffff}`, `movk ${register}, #${distance >>> 16}, lsl #16`);
}

function isUnsignedLdrStrOffsetEncodable(offset: number): boolean {
  return offset >= 0 && offset <= 32760 && offset % 8 === 0;
}

function isSignedUnscaledOffsetEncodable(offset: number): boolean {
  return offset >= -256 && offset <= 255;
}

// AArch64 encodes unsigned offsets in units of the access width, but
// LDUR/STUR encode signed byte offsets. Neither form writes back the base.
function emitSizedAccess(
  lines: string[],
  operation: "ld" | "st",
  reg: string,
  base: string,
  offset: number,
  bytes: 1 | 2 | 4 | 8,
  signed: boolean,
): void {
  const extend = operation === "ld" && signed && bytes < 8;
  const suffix = bytes === 1 ? "b" : bytes === 2 ? "h" : extend ? "w" : "";
  const operand = extend || bytes === 8 ? reg : toWReg(reg);
  const mnemonic = operation + "r" + (extend ? "s" : "") + suffix;
  if (offset === 0) {
    lines.push(`${mnemonic} ${operand}, [${base}]`);
    return;
  }
  // Keep SP-relative address materialization separate: selecting SP as
  // the load/store base would introduce an SP alignment check.
  if (base !== "sp" && offset >= 0 && offset % bytes === 0 && offset / bytes <= 4095) {
    lines.push(`${mnemonic} ${operand}, [${base}, #${offset}]`);
    return;
  }
  if (base !== "sp" && Number.isInteger(offset) && isSignedUnscaledOffsetEncodable(offset)) {
    const unscaled = operation + "ur" + (extend ? "s" : "") + suffix;
    lines.push(`${unscaled} ${operand}, [${base}, #${offset}]`);
    return;
  }
  // IP0/IP1 are reserved for address materialization outside the value pool.
  const abs = Math.abs(offset);
  const op = offset < 0 ? "sub" : "add";
  if (abs <= 4095) {
    lines.push(`${op} x16, ${base}, #${abs}`);
  } else {
    arm64.movImm(lines, "x17", abs);
    lines.push(`${op} x16, ${base}, x17`);
  }
  lines.push(`${mnemonic} ${operand}, [x16]`);
}

function alignedOutgoingStackBytes(slotCount: number): number {
  if (slotCount <= 0) return 0;
  const bytes = slotCount * 8;
  const remainder = bytes % 16;
  return remainder === 0 ? bytes : bytes + (16 - remainder);
}

function emitSpAdjust(
  lines: string[],
  op: "add" | "sub",
  bytes: number,
  nextTemp?: () => string,
): void {
  if (bytes === 0) return;
  if (bytes <= 4095) {
    lines.push(`${op} sp, sp, #${bytes}`);
    return;
  }
  const tmp = nextTemp === undefined ? "x16" : nextTemp();
  arm64.movImm(lines, tmp, bytes);
  lines.push(`${op} sp, sp, ${tmp}`);
}

function isLocalLabel(symbol: string): boolean {
  return symbol.startsWith(".") || symbol.startsWith("L_");
}

export function createArm64Backend(target: AsmTarget): ArchBackend {
  const isMachO = target.format === "macho";
  const usesElfAbi = target.format === "elf";
  const isIos = target.platform === "ios" || target.platform === "ios-simulator";
  const iosVersion = target.iosDeploymentTarget ?? "15.1";
  if (isIos && (!/^\d+\.\d+(?:\.\d+)?$/.test(iosVersion) || target.format !== "macho" || target.artifactMode !== "shared")) {
    throw new Error("iOS requires shared Mach-O and a numeric deployment version (major.minor[.patch])");
  }
  const buildVersion = isIos
    ? `.build_version ${target.platform === "ios" ? "ios" : "iossimulator"}, ${iosVersion.split(".").join(", ")}\n`
    : "";
  const textSection = isMachO ? `${buildVersion}.section __TEXT,__text` : ".text";
  const roDataSection = isMachO ? ".section __TEXT,__cstring,cstring_literals" : ".section .rodata";
  const literalSection = isMachO ? ".section __TEXT,__literal8,8byte_literals" : ".section .rodata";
  const bssSection = isMachO ? ".section __DATA,__bss" : ".section .bss";
  const globalSymbol = (symbol: string): string => {
    if (isLocalLabel(symbol)) return symbol;
    if (isMachO) return symbol.startsWith("_") ? symbol : `_${symbol}`;
    return symbol;
  };
  /**
   * d0 modulo 2^32 to x0, as every JS bit operation reads its operands. The conversion gives 0 for NaN and saturates
   * outside 64 bits; there the fraction of d0 / 2^32 has the answer, and an infinity gives 0. Changes x1, d0, d1.
   */
  const emitDoubleToWord = (lines: string[], label: string): void => {
    lines.push("fcvtzs x0, d0", "cmp x0, #1", "ccmn x0, #1, #1, vc", `b.vc ${label}_done`);
    lines.push(`mov x1, #0x3df0000000000000`, "fmov d1, x1", "fmul d0, d0, d1", "frintm d1, d0", "fsub d0, d0, d1", "fcvtzu x0, d0, #32");
    lines.push(`${label}_done:`);
  };
  const adrpTarget = (symbol: string): string => globalSymbol(symbol);
  const addLo12 = (symbol: string): string => (isMachO ? `${globalSymbol(symbol)}@PAGEOFF` : `:lo12:${globalSymbol(symbol)}`);
  const emitAdrpAdd = (lines: string[], reg: string, symbol: string): void => {
    lines.push(`adrp ${reg}, ${adrpTarget(symbol)}${isMachO ? "@PAGE" : ""}`);
    lines.push(`add ${reg}, ${reg}, ${addLo12(symbol)}`);
  };
  const isExportedSharedSymbol = (symbol: string): boolean =>
    isExportedSharedSymbolByPolicy(symbol, false);
  // Self-hosted GC entry points (ntsc_gc_*): the Android renderer .c — a
  // different .o inside the same .so — calls them by name (ntsc_gc_collect,
  // ntsc_gc_collect_auto_frame), so they need external linkage; they are not
  // part of the JNI surface, so keep them hidden inside the .so.
  const isInternalLinkageSharedSymbol = (symbol: string): boolean =>
    symbol.startsWith("ntsc_gc_");
  const emitSymbolHeader = (lines: string[], symbol: string): void => {
    if (
      target.platform !== "android" ||
      target.artifactMode !== "shared" ||
      isExportedSharedSymbol(symbol)
    ) {
      lines.push(`.globl ${symbol}`);
    } else if (isInternalLinkageSharedSymbol(symbol)) {
      lines.push(`.globl ${symbol}`);
      lines.push(`.hidden ${symbol}`);
    }
    lines.push(`${symbol}:`);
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
        lines.push("str d0, [sp, #-16]!");
      },
      pop(lines, reg) {
        lines.push(`ldr d${reg}, [sp], #16`);
      },
      move01(lines) {
        lines.push("fmov d1, d0");
      },
      fromGpr(lines, gpr) {
        lines.push(`scvtf d0, ${gpr}`);
      },
      toInt64(lines, gpr) {
        lines.push(`fcvtzs ${gpr}, d0`);
      },
      load(lines, base, offset) {
        lines.push(`ldr d0, [${base}, #${offset}]`);
      },
      loadStatic(lines, label, offset, reg) {
        emitAdrpAdd(lines, "x16", label);
        lines.push(`ldr d${reg}, [x16, #${offset}]`);
      },
      arith(lines, op) {
        if (op !== "add" && op !== "sub" && op !== "mul" && op !== "div") throw new Error(`[arm64] f64 arith '${op}'`);
        lines.push(`f${op} d0, d0, d1`);
      },
      unary(lines, op) {
        switch (op) {
          case "neg": lines.push("fneg d0, d0"); return;
          case "abs": lines.push("fabs d0, d0"); return;
          case "sqrt": lines.push("fsqrt d0, d0"); return;
          case "floor": lines.push("frintm d0, d0"); return;
          case "ceil": lines.push("frintp d0, d0"); return;
          case "trunc": lines.push("frintz d0, d0"); return;
          case "round": {
            // floor(x), +1 quando a parte fracionaria >= 0.5; um resultado zero toma o sinal de x
            // (x * 0): -0.5 <= x < 0 e -0 dao -0. NaN/Infinity: a diferenca e NaN, fica o floor.
            lines.push("frintm d2, d0");
            lines.push("fsub d3, d0, d2");
            lines.push("fmov d4, #0.5");
            lines.push("fcmp d3, d4");
            lines.push("fmov d4, #1.0");
            lines.push("fadd d4, d2, d4");
            lines.push("fcsel d2, d4, d2, ge");
            lines.push("fmov d3, xzr");
            lines.push("fcmp d2, d3");
            lines.push("fmul d3, d0, d3");
            lines.push("fcsel d0, d3, d2, eq");
            return;
          }
          default: throw new Error(`[arm64] f64 unary '${op}'`);
        }
      },
      minMax(lines, op) {
        if (op !== "min" && op !== "max") throw new Error(`[arm64] f64 minMax '${op}'`);
        lines.push(`f${op} d0, d0, d1`);
      },
      compare(lines, dst, op) {
        const conds: Record<string, string | undefined> = { lt: "mi", le: "ls", gt: "gt", ge: "ge", eq: "eq", ne: "ne" };
        const cond = conds[op];
        if (cond === undefined) throw new Error(`[arm64] f64 compare '${op}'`);
        lines.push("fcmp d0, d1");
        lines.push(`cset ${dst}, ${cond}`);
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
    returnReg: "x0",
    floatReturnReg: "d0",
    frameReg: "x29",
    stackReg: "sp",
    zeroReg: "xzr",

  argFallback(index: number) {
    return `x${index}`;
  },

  entryWrapper() {
    if (target.artifactMode === "shared") {
      const mainSym = globalSymbol("main");
      if (usesElfAbi) {
        return `.section .init_array,"aw"
.p2align 3
.xword __ntsc_shared_ctor

${textSection}
__ntsc_shared_ctor:
  stp x29, x30, [sp, #-16]!
  mov x29, sp
  bl ${mainSym}
  ldp x29, x30, [sp], #16
  ret

.globl ${mainSym}
.hidden ${mainSym}
${mainSym}:`;
      }
      return `${textSection}
.globl ${mainSym}
${mainSym}:`;
    }
    if (usesElfAbi) {
      // exit_group, with what main returns: the plain exit (93) ends only this thread, and the others would keep the process.
      return `${textSection}
.globl ${globalSymbol("start")}
${globalSymbol("start")}:
  bl ${globalSymbol("main")}
  mov x8, #94
  svc #0

.globl ${globalSymbol("main")}
${globalSymbol("main")}:`;
    }
    return `${textSection}
.globl ${globalSymbol("start")}
${globalSymbol("start")}:
  bl ${globalSymbol("main")}
  movz x16, #1
  movk x16, #0x200, lsl #16
  svc #0

.globl ${globalSymbol("main")}
${globalSymbol("main")}:`;
  },
  enterFrame(lines, localBytes) {
    // Push FP/LR last so x29 points at the caller frame record. Stack arguments stay at x29 + 96.
    lines.push("stp x19, x20, [sp, #-16]!");
    lines.push("stp x21, x22, [sp, #-16]!");
    lines.push("stp x23, x24, [sp, #-16]!");
    lines.push("stp x25, x26, [sp, #-16]!");
    lines.push("stp x27, x28, [sp, #-16]!");
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    if (localBytes > 0) {
      // AAPCS64: sp stays 16-byte aligned; a 40-byte frame left it at 8 mod 16
      // and the first callee that stored through sp faulted (SIGBUS).
      emitSpAdjust(lines, "sub", (localBytes + 15) & ~15);
    }
  },
  leaveFrame(lines) {
    lines.push("mov sp, x29");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ldp x27, x28, [sp], #16");
    lines.push("ldp x25, x26, [sp], #16");
    lines.push("ldp x23, x24, [sp], #16");
    lines.push("ldp x21, x22, [sp], #16");
    lines.push("ldp x19, x20, [sp], #16");
  },
  emitGlobalFunction(lines, symbol) {
    const sym = globalSymbol(symbol);
    emitSymbolHeader(lines, sym);
  },
  emitRuntimeStrcat(lines) {
    lines.push(".text");
    emitSymbolHeader(lines, globalSymbol("ntsc_strcat"));
    // Fast path: lado vazio devolve o OUTRO operando — strings sao imutaveis,
    // identidade e inobservavel. Mata a alocacao de toda coercao `"" + s` e da
    // primeira volta de todo acumulador `out += ch`.
    lines.push(
      "ldr x2, [x0, #24]",
      "cbz x2, .L_ntsc_strcat_lhs_empty",
      "ldr x3, [x1, #24]",
      "cbnz x3, .L_ntsc_strcat_slow",
      "ret",
      ".L_ntsc_strcat_lhs_empty:",
      "mov x0, x1",
      "ret",
      ".L_ntsc_strcat_slow:",
      "stp x29, x30, [sp, #-64]!",
      "mov x29, sp",
      "stp x19, x20, [sp, #16]",
      "stp x21, x22, [sp, #32]",
      "str x23, [sp, #48]",
      "mov x19, x0",
      "mov x20, x1",
      "mov x22, x3",
      "add x21, x2, x3",
      "add x0, x21, #1",
      `bl ${globalSymbol("ntsc_alloc_raw")}`,
      "mov x23, x0",
      "ldr x1, [x19, #40]",
      "ldr x2, [x19, #24]",
      `bl ${globalSymbol("memcpy")}`,
      "strb wzr, [x23, x21]",
      "add x0, x23, x21",
      "sub x0, x0, x22",
      "ldr x1, [x20, #40]",
      "mov x2, x22",
      `bl ${globalSymbol("memcpy")}`,
      "mov x0, #48",
      `bl ${globalSymbol("ntsc_alloc_heap")}`,
      "mov x9, #5",
      "ldr x10, [x19, #32]",
      "ldr x11, [x20, #32]",
      "add x10, x10, x11",
      "sub x10, x10, #1",
      "stp x9, xzr, [x0]",
      "stp xzr, x21, [x0, #16]",
      "stp x10, x23, [x0, #32]",
      // As many units as bytes: both sides are ASCII.
      "eor x9, x10, x21, lsl #3",
      "cmp x9, #1",
      "b.ne .L_ntsc_strcat_wide",
      ".L_ntsc_strcat_done:",
      "ldr x23, [sp, #48]",
      "ldp x21, x22, [sp, #32]",
      "ldp x19, x20, [sp, #16]",
      "ldp x29, x30, [sp], #64",
      "ret",
      ".L_ntsc_strcat_wide:",
    );
    emitArm64StringJoin(lines, globalSymbol, ".L_ntsc_strcat_done");
  },
  emitRuntimeArrayIndexHelper(lines) {
    const L = (name: string): string => `.L_ntsc_array_index_${name}`;
    lines.push(".text");
    lines.push(".p2align 2");
    emitSymbolHeader(lines, globalSymbol("ntsc_value_to_array_index"));
    lines.push("and x9, x0, #7");
    lines.push("cmp x9, #1");
    lines.push(`b.ne ${L("number")}`);
    lines.push("asr x0, x0, #3");
    lines.push(`tbnz x0, #63, ${L("none")}`);
    lines.push("ret");
    lines.push(`${L("number")}:`);
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    lines.push(`bl ${globalSymbol("ntsc_value_to_double")}`);
    lines.push("fcvtzs x0, d0");
    lines.push(`tbnz x0, #63, ${L("none_frame")}`);
    lines.push("scvtf d1, x0");
    lines.push("fcmp d0, d1");
    lines.push(`b.ne ${L("none_frame")}`);
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    lines.push(`${L("none_frame")}:`);
    lines.push("ldp x29, x30, [sp], #16");
    lines.push(`${L("none")}:`);
    lines.push("mov x0, #-1");
    lines.push("ret");
  },
  emitRuntimeApplyCall(lines, layout: ApplyCallLayout) {
    // x0 code, x1 env, x2 this, x3 array. x19-x22 keep code/env/array/count
    // across the call; x11 keeps the outgoing byte size until the call.
    const regLimit = ARG_REGS.length - 1;
    const L = (name: string): string => `.L_ntsc_apply_${name}`;
    lines.push(".text");
    lines.push(".p2align 2");
    emitSymbolHeader(lines, globalSymbol("ntsc_apply_call"));
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    lines.push("stp x19, x20, [sp, #-16]!");
    lines.push("stp x21, x22, [sp, #-16]!");
    lines.push("mov x19, x0");
    lines.push("mov x20, x1");
    lines.push("mov x21, x3");
    lines.push(`ldr x22, [x3, #${layout.sizeOffset}]`);
    // Call-info block: this, then the boxed argument count.
    lines.push("sub sp, sp, #16");
    lines.push("str x2, [sp]");
    lines.push("lsl x9, x22, #3");
    lines.push(`add x9, x9, #${layout.intTag}`);
    lines.push("str x9, [sp, #8]");
    // Stack arguments: max(count, minArgCount) - regLimit, never negative.
    arm64.movImm(lines, "x10", layout.minArgCount);
    lines.push("cmp x22, x10");
    lines.push("csel x10, x22, x10, gt");
    lines.push(`subs x10, x10, #${regLimit}`);
    lines.push("csel x10, x10, xzr, gt");
    lines.push("lsl x11, x10, #3");
    lines.push("add x11, x11, #15");
    lines.push("and x11, x11, #-16");
    lines.push("sub sp, sp, x11");
    lines.push(`ldr x12, [x21, #${layout.dataPtrOffset}]`);
    lines.push("mov x13, #0");
    lines.push(`${L("stack")}:`);
    lines.push("cmp x13, x10");
    lines.push(`b.ge ${L("regs")}`);
    lines.push(`add x14, x13, #${regLimit}`);
    lines.push(`mov x15, #${layout.undefinedValue}`);
    lines.push("cmp x14, x22");
    lines.push(`b.ge ${L("stack_store")}`);
    lines.push("ldr x15, [x12, x14, lsl #3]");
    lines.push(`${L("stack_store")}:`);
    lines.push("str x15, [sp, x13, lsl #3]");
    lines.push("add x13, x13, #1");
    lines.push(`b ${L("stack")}`);
    lines.push(`${L("regs")}:`);
    for (let index = 0; index < regLimit; index++) {
      const reg = ARG_REGS[index + 1]!;
      lines.push(`mov ${reg}, #${layout.undefinedValue}`);
      lines.push(`cmp x22, #${index}`);
      lines.push(`b.le ${L(`reg_${index}`)}`);
      lines.push(`ldr ${reg}, [x12, #${index * 8}]`);
      lines.push(`${L(`reg_${index}`)}:`);
    }
    lines.push("add x8, sp, x11");
    lines.push("mov x0, x20");
    lines.push("blr x19");
    lines.push("sub sp, x29, #32");
    lines.push("ldp x21, x22, [sp], #16");
    lines.push("ldp x19, x20, [sp], #16");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
  },
  emitRuntimeStrslice(lines) {
    // ntsc_strslice(x0=str, x1=startRaw bytes, x2=lenRaw bytes>0) -> String.
    // Mesmo idioma do strcat acima: buffer len+1 + NUL + objeto de 48 bytes.
    lines.push(".text");
    emitArm64StringUnits(lines, globalSymbol, emitSymbolHeader);
    emitSymbolHeader(lines, globalSymbol("ntsc_strslice"));
    lines.push(
      "stp x29, x30, [sp, #-48]!",
      "mov x29, sp",
      "stp x19, x20, [sp, #16]",
      "stp x21, x22, [sp, #32]",
      "mov x22, x0",
      "mov x20, x1",
      "mov x21, x2",
      "add x0, x2, #1",
      `bl ${globalSymbol("ntsc_alloc_raw")}`,
      "mov x19, x0",
      "ldr x1, [x22, #40]",
      "add x1, x1, x20",
      "mov x2, x21",
      `bl ${globalSymbol("memcpy")}`,
      "strb wzr, [x19, x21]",
      "mov x0, #48",
      `bl ${globalSymbol("ntsc_alloc_heap")}`,
      "ldp x9, x10, [x22, #24]",
      "mov x11, #5",
      "lsl x1, x21, #3",
      "add x1, x1, #1",
      "stp x11, xzr, [x0]",
      "stp xzr, x21, [x0, #16]",
      "stp x1, x19, [x0, #32]",
      // A piece of an ASCII text is ASCII; any other piece is counted.
      "eor x9, x10, x9, lsl #3",
      "cmp x9, #1",
      "b.ne .L_ntsc_strslice_wide",
      ".L_ntsc_strslice_done:",
      "ldp x21, x22, [sp, #32]",
      "ldp x19, x20, [sp, #16]",
      "ldp x29, x30, [sp], #48",
      "ret",
      ".L_ntsc_strslice_wide:",
      "mov x20, x0",
      "ldr x9, [x22, #8]",
      "and x9, x9, #2",
      "str x9, [x20, #8]",
      "mov x0, x19",
      "mov x1, x21",
      `bl ${globalSymbol("ntsc_utf16_units")}`,
      "lsl x1, x0, #3",
      "add x1, x1, #1",
      "str x1, [x20, #32]",
      "mov x0, x20",
      "b .L_ntsc_strslice_done",
    );
    // ntsc_string_from_bytes(x0=address, x1=lenRaw>=0) -> String with a copy of the bytes. Address 0: room that the caller
    // fills, and then seals if it is text (ntsc_string_seal).
    emitSymbolHeader(lines, globalSymbol("ntsc_string_from_bytes"));
    lines.push(
      "stp x29, x30, [sp, #-48]!",
      "mov x29, sp",
      "stp x19, x20, [sp, #16]",
      "str x21, [sp, #32]",
      "mov x20, x0",
      "mov x21, x1",
      "add x0, x1, #1",
      `bl ${globalSymbol("ntsc_alloc_raw")}`,
      "mov x19, x0",
      "strb wzr, [x19, x21]",
      "mov x0, x21",
      "cbz x20, .L_ntsc_string_from_bytes_room",
      "mov x0, x19",
      "mov x1, x20",
      "mov x2, x21",
      `bl ${globalSymbol("memcpy")}`,
      "mov x0, x19",
      "mov x1, x21",
      `bl ${globalSymbol("ntsc_utf16_units")}`,
      ".L_ntsc_string_from_bytes_room:",
      "lsl x20, x0, #3",
      "add x20, x20, #1",
      "mov x0, #48",
      `bl ${globalSymbol("ntsc_alloc_heap")}`,
      "mov x1, #5",
      "stp x1, xzr, [x0]",
      "stp xzr, x21, [x0, #16]",
      "stp x20, x19, [x0, #32]",
      "ldr x21, [sp, #32]",
      "ldp x19, x20, [sp, #16]",
      "ldp x29, x30, [sp], #48",
      "ret",
    );
  },
  emitRuntimeCryptoHelpers(lines) {
    emitArm64CryptoHelpers(lines, {
      symbol: globalSymbol,
      address: emitAdrpAdd,
      constSection: isMachO ? ".section __TEXT,__const" : ".section .rodata",
      darwin: isMachO,
      elf: usesElfAbi,
    });
  },
  emitRuntimeNumberHelpers(lines) {
    const valueToDoubleSymbol = globalSymbol("ntsc_value_to_double");
    const numberFromF64Symbol = globalSymbol("ntsc_number_from_f64");
    const stringFromCstrSymbol = globalSymbol("ntsc_string_from_cstr");
    const numberAddSymbol = globalSymbol("ntsc_number_add_runtime");
    const numberSubSymbol = globalSymbol("ntsc_number_sub_runtime");
    const numberMulSymbol = globalSymbol("ntsc_number_mul_runtime");
    const numberDivSymbol = globalSymbol("ntsc_number_div_runtime");
    const numberModSymbol = globalSymbol("ntsc_number_mod_runtime");
    const numberGeSymbol = globalSymbol("ntsc_number_ge_runtime");
    const numberLeSymbol = globalSymbol("ntsc_number_le_runtime");
    const numberGtSymbol = globalSymbol("ntsc_number_gt_runtime");
    const numberLtSymbol = globalSymbol("ntsc_number_lt_runtime");
    const numberTruthySymbol = globalSymbol("ntsc_number_truthy_flag_runtime");
    const numberToStringSymbol = globalSymbol("ntsc_number_to_string_runtime");
    const numberNormalizeIntSymbol = globalSymbol("ntsc_number_normalize_int_runtime");
    const valueToI32Symbol = globalSymbol("ntsc_value_to_i32_runtime");
    const valueToU32Symbol = globalSymbol("ntsc_value_to_u32_runtime");
    const heapPayloadValidatorSymbol = globalSymbol("ntsc_is_heap_payload");
    // Heap-ref validation inside ntsc_value_to_double: before reading the double
    // out of a boxed NUMBER, ask the GC whether the pointer really is a live heap
    // payload. It was enabled unconditionally for android+shared — i.e. the app's
    // production build — while darwin never had it.
    //
    // The cost is not small: ntsc_is_heap_payload calls ntsc_allocation_lookup, a
    // SEARCH over the GC's allocation registry, and value_to_double runs on EVERY
    // mem.writeF32/writeF64 of a fractional value. Measured on device: 1,8us per
    // write, which made emitting text quads (14.400 writes/frame) cost 33-59ms —
    // by itself the reason the same renderer code was ~10x slower on Android than
    // on macOS. Default is now OFF (matching darwin); set NTSC_VALIDATE_HEAP_REFS=1
    // to bring the check back when debugging a suspected bad Value.
    const validateHeapRefs = target.platform === "android" &&
      target.artifactMode === "shared" &&
      process.env.NTSC_VALIDATE_HEAP_REFS === "1";
    const mathCeilSymbol = globalSymbol("ntsc_math_ceil_runtime");
    const mathFloorSymbol = globalSymbol("ntsc_math_floor_runtime");
    const mathMaxSymbol = globalSymbol("ntsc_math_max_runtime");
    const mathMinSymbol = globalSymbol("ntsc_math_min_runtime");
    const valueStrictEqSymbol = globalSymbol("ntsc_value_strict_eq_runtime");
    const valueStrictNeSymbol = globalSymbol("ntsc_value_strict_ne_runtime");
    const snprintfSymbol = isMachO ? "___snprintf_chk" : globalSymbol("snprintf");
    lines.push(roDataSection);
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
    lines.push(literalSection);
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
    lines.push(`${valueToDoubleSymbol}:`);
    lines.push("and x1, x0, #7");
    lines.push("cmp x1, #1");
    lines.push("b.eq L_ntsc_value_to_double_int");
    lines.push("cmp x1, #0");
    lines.push("b.eq L_ntsc_value_to_double_ref");
    lines.push("mov x1, #34");
    lines.push("cmp x0, x1");
    lines.push("b.eq L_ntsc_value_to_double_nan");
    lines.push("mov x1, #42");
    lines.push("cmp x0, x1");
    lines.push("b.eq L_ntsc_value_to_double_pos_inf");
    lines.push("mov x1, #50");
    lines.push("cmp x0, x1");
    lines.push("b.eq L_ntsc_value_to_double_neg_inf");
    lines.push("L_ntsc_value_to_double_nan:");
    emitAdrpAdd(lines, "x1", "L_ntsc_number_nan_double");
    lines.push("ldr d0, [x1]");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_pos_inf:");
    emitAdrpAdd(lines, "x1", "L_ntsc_number_pos_inf_double");
    lines.push("ldr d0, [x1]");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_neg_inf:");
    emitAdrpAdd(lines, "x1", "L_ntsc_number_neg_inf_double");
    lines.push("ldr d0, [x1]");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_int:");
    lines.push("asr x1, x0, #3");
    lines.push("scvtf d0, x1");
    lines.push("ret");
    lines.push("L_ntsc_value_to_double_ref:");
    if (validateHeapRefs) {
      lines.push("cbz x0, L_ntsc_value_to_double_nan");
      lines.push("stp x29, x30, [sp, #-32]!");
      lines.push("mov x29, sp");
      lines.push("str x0, [sp, #16]");
      if (target.selfHostGc === true) {
        // The self-hosted (TS) ntsc_is_heap_payload speaks the value ABI: the
        // raw payload address must be TAGGED as an int Value on the way in
        // (its @abi("value","raw-return") wrapper already untags the 0/1
        // result for the cbz below). The C validator takes the raw pointer.
        lines.push("lsl x0, x0, #3");
        lines.push("orr x0, x0, #1");
      }
      lines.push(`bl ${heapPayloadValidatorSymbol}`);
      lines.push("cbz x0, L_ntsc_value_to_double_ref_invalid");
      lines.push("ldr x0, [sp, #16]");
      lines.push("ldp x29, x30, [sp], #32");
      lines.push("b L_ntsc_value_to_double_ref_load");
      lines.push("L_ntsc_value_to_double_ref_invalid:");
      lines.push("ldp x29, x30, [sp], #32");
      lines.push("b L_ntsc_value_to_double_nan");
      lines.push("L_ntsc_value_to_double_ref_load:");
    }
    lines.push("ldr x1, [x0]");
    lines.push("cmp x1, #6");
    lines.push("b.ne L_ntsc_value_to_double_other");
    lines.push("ldr d0, [x0, #32]");
    lines.push("ret");
    // A pointer of C that no number holds (kind 8): a rounded address is a wrong one, and NaN hides it.
    lines.push("L_ntsc_value_to_double_other:");
    lines.push("cmp x1, #8");
    lines.push("b.ne L_ntsc_value_to_double_nan");
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    emitAdrpAdd(lines, "x1", "L_ntsc_wide_pointer_str");
    lines.push("mov x0, #2");
    lines.push(`mov x2, #${WIDE_POINTER_MESSAGE_BYTES}`);
    lines.push(`bl ${globalSymbol("write")}`);
    lines.push(`bl ${globalSymbol("abort")}`);
    lines.push("brk #0");
    // LP64 FFI numbers are bounded by JS's exact integer range. Unsigned
    // number inputs reject negatives; opaque ForeignInt64 values bypass this.
    lines.push(`${globalSymbol("ntsc_value_to_safe_integer_runtime")}:`);
    lines.push("stp x29, x30, [sp, #-32]!");
    lines.push("mov x29, sp");
    lines.push("str x1, [sp, #16]");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("fcmp d0, d0");
    lines.push("b.vs L_ntsc_safe_integer_reject");
    lines.push("fabs d1, d0");
    lines.push("mov x1, #0x433fffffffffffff");
    lines.push("fmov d2, x1");
    lines.push("fcmp d1, d2");
    lines.push("b.gt L_ntsc_safe_integer_reject");
    lines.push("ldr x1, [sp, #16]");
    lines.push("cbz x1, L_ntsc_safe_integer_convert");
    lines.push("fcmp d0, #0.0");
    lines.push("b.lt L_ntsc_safe_integer_reject");
    lines.push("L_ntsc_safe_integer_convert:");
    lines.push("fcvtzs x0, d0");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push(`${globalSymbol("ntsc_assert_safe_integer_runtime")}:`);
    lines.push("stp x29, x30, [sp, #-32]!");
    lines.push("mov x29, sp");
    lines.push("cbz x1, L_ntsc_assert_safe_integer_signed");
    lines.push("tbnz x0, #63, L_ntsc_safe_integer_reject");
    lines.push("L_ntsc_assert_safe_integer_signed:");
    lines.push("mov x2, #0x1fffffffffffff");
    lines.push("cmp x0, x2");
    lines.push("b.gt L_ntsc_safe_integer_reject");
    lines.push("neg x2, x2");
    lines.push("cmp x0, x2");
    lines.push("b.lt L_ntsc_safe_integer_reject");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push("L_ntsc_safe_integer_reject:");
    lines.push(`bl ${globalSymbol("abort")}`);
    lines.push("brk #0");
    lines.push(`${valueToI32Symbol}:`);
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    lines.push(`bl ${valueToDoubleSymbol}`);
    emitDoubleToWord(lines, "L_ntsc_value_to_i32");
    lines.push("sxtw x0, w0");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    lines.push(`${valueToU32Symbol}:`);
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    lines.push(`bl ${valueToDoubleSymbol}`);
    emitDoubleToWord(lines, "L_ntsc_value_to_u32");
    lines.push("uxtw x0, w0");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    lines.push(`${numberNormalizeIntSymbol}:`);
    lines.push("mov x4, x0");
    lines.push("and x1, x0, #7");
    lines.push("cmp x1, #0");
    lines.push("b.ne L_ntsc_number_normalize_int_done");
    lines.push("cbz x0, L_ntsc_number_normalize_int_done");
    lines.push("ldr x1, [x0]");
    lines.push("cmp x1, #6");
    lines.push("b.ne L_ntsc_number_normalize_int_done");
    lines.push("ldr d0, [x0, #32]");
    lines.push("fcmp d0, d0");
    lines.push("b.vs L_ntsc_number_normalize_int_done");
    lines.push("fmov x1, d0");
    lines.push("mov x2, #0x8000000000000000");
    lines.push("cmp x1, x2");
    lines.push("b.eq L_ntsc_number_normalize_int_done");
    lines.push("fcvtzs x1, d0");
    lines.push("scvtf d1, x1");
    lines.push("fcmp d0, d1");
    lines.push("b.ne L_ntsc_number_normalize_int_done");
    lines.push("lsl x2, x1, #3");
    lines.push("asr x3, x2, #3");
    lines.push("cmp x3, x1");
    lines.push("b.ne L_ntsc_number_normalize_int_done");
    lines.push("add x0, x2, #1");
    lines.push("ret");
    lines.push("L_ntsc_number_normalize_int_done:");
    lines.push("mov x0, x4");
    lines.push("ret");
    lines.push(`${numberFromF64Symbol}:`);
    lines.push("stp x29, x30, [sp, #-32]!");
    lines.push("mov x29, sp");
    lines.push("str d0, [sp, #16]");
    lines.push("fcmp d0, d0");
    lines.push("b.vs L_ntsc_number_from_f64_nan");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_pos_inf_double");
    lines.push("ldr d1, [x9]");
    lines.push("fcmp d0, d1");
    lines.push("b.eq L_ntsc_number_from_f64_pos_inf");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_neg_inf_double");
    lines.push("ldr d1, [x9]");
    lines.push("fcmp d0, d1");
    lines.push("b.eq L_ntsc_number_from_f64_neg_inf");
    lines.push("fmov x1, d0");
    lines.push("mov x2, #0x8000000000000000");
    lines.push("cmp x1, x2");
    lines.push("b.eq L_ntsc_number_from_f64_alloc");
    // Integral fast-path: when d0 is integral and fits the tagged-int range,
    // return the tagged int directly (no heap box). This mirrors the check in
    // ntsc_number_normalize_int_runtime and skips the box that normalize would
    // otherwise allocate then discard for the overwhelmingly common integral
    // case (layout coordinates). NaN/+/-Inf are already handled above, so the
    // fcvtzs below never sees a saturating/trapping input.
    lines.push("fcvtzs x1, d0");
    lines.push("scvtf d1, x1");
    lines.push("fcmp d0, d1");
    lines.push("b.ne L_ntsc_number_from_f64_alloc");
    lines.push("lsl x2, x1, #3");
    lines.push("asr x3, x2, #3");
    lines.push("cmp x3, x1");
    lines.push("b.ne L_ntsc_number_from_f64_alloc");
    lines.push("add x0, x2, #1");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_alloc:");
    lines.push("mov x0, #40");
    lines.push(`bl ${globalSymbol("ntsc_alloc_heap")}`);
    lines.push("mov x1, #6");
    lines.push("str x1, [x0]");
    lines.push("mov x1, #0");
    lines.push("str x1, [x0, #8]");
    lines.push("str x1, [x0, #16]");
    lines.push("mov x1, #8");
    lines.push("str x1, [x0, #24]");
    lines.push("ldr d0, [sp, #16]");
    lines.push("str d0, [x0, #32]");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_nan:");
    lines.push("mov x0, #34");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_pos_inf:");
    lines.push("mov x0, #42");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push("L_ntsc_number_from_f64_neg_inf:");
    lines.push("mov x0, #50");
    lines.push("ldp x29, x30, [sp], #32");
    lines.push("ret");
    lines.push(`${stringFromCstrSymbol}:`);
    lines.push("stp x29, x30, [sp, #-64]!");
    lines.push("mov x29, sp");
    lines.push("stp x19, x20, [sp, #16]");
    lines.push("str x21, [sp, #32]");
    lines.push("mov x19, x0");
    lines.push(`bl ${globalSymbol("strlen")}`);
    lines.push("mov x20, x0");
    lines.push("add x0, x20, #1");
    lines.push(`bl ${globalSymbol("ntsc_alloc_raw")}`);
    lines.push("mov x21, x0");
    lines.push("mov x0, x21");
    lines.push("mov x1, x19");
    lines.push(`bl ${globalSymbol("strcpy")}`);
    lines.push("mov x0, #48");
    lines.push(`bl ${globalSymbol("ntsc_alloc_heap")}`);
    lines.push("mov x19, x0");
    lines.push("mov x0, #5");
    lines.push("str x0, [x19]");
    lines.push("mov x0, #0");
    lines.push("str x0, [x19, #8]");
    lines.push("str x0, [x19, #16]");
    lines.push("str x20, [x19, #24]");
    lines.push("lsl x0, x20, #3");
    lines.push("add x0, x0, #1");
    lines.push("str x0, [x19, #32]");
    lines.push("str x21, [x19, #40]");
    lines.push("mov x0, x19");
    lines.push("ldr x21, [sp, #32]");
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #64");
    lines.push("ret");
    // Value -> Number for numeric updates. Numbers keep their representation;
    // other primitive values are converted without allocation. String/object
    // coercion follows the existing numeric decoder's unsupported-value rule.
    emitSymbolHeader(lines, globalSymbol("ntsc_number_from_value_runtime"));
    lines.push("and x1, x0, #7");
    lines.push("cmp x1, #1");
    lines.push("b.eq L_ntsc_number_from_value_done");
    lines.push("cbz x1, L_ntsc_number_from_value_ref");
    lines.push("cmp x0, #10");
    lines.push("b.eq L_ntsc_number_from_value_zero");
    lines.push("cmp x0, #18");
    lines.push("b.eq L_ntsc_number_from_value_zero");
    lines.push("cmp x0, #26");
    lines.push("b.eq L_ntsc_number_from_value_one");
    lines.push("cmp x0, #42");
    lines.push("b.eq L_ntsc_number_from_value_done");
    lines.push("cmp x0, #50");
    lines.push("b.eq L_ntsc_number_from_value_done");
    lines.push("L_ntsc_number_from_value_nan:");
    lines.push("mov x0, #34");
    lines.push("ret");
    lines.push("L_ntsc_number_from_value_zero:");
    lines.push("mov x0, #1");
    lines.push("ret");
    lines.push("L_ntsc_number_from_value_one:");
    lines.push("mov x0, #9");
    lines.push("ret");
    lines.push("L_ntsc_number_from_value_ref:");
    lines.push("cbz x0, L_ntsc_number_from_value_nan");
    lines.push("ldr x1, [x0]");
    lines.push("cmp x1, #6");
    lines.push("b.ne L_ntsc_number_from_value_nan");
    lines.push("L_ntsc_number_from_value_done:");
    lines.push("ret");
    emitSymbolHeader(lines, numberAddSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("str x19, [sp, #16]");
    lines.push("mov x19, x1");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("str d0, [sp, #32]");
    lines.push("mov x0, x19");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("ldr d1, [sp, #32]");
    lines.push("fadd d0, d1, d0");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    emitSymbolHeader(lines, numberSubSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("str x19, [sp, #16]");
    lines.push("mov x19, x1");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("str d0, [sp, #32]");
    lines.push("mov x0, x19");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("ldr d1, [sp, #32]");
    lines.push("fsub d0, d1, d0");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    emitSymbolHeader(lines, numberMulSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("str x19, [sp, #16]");
    lines.push("mov x19, x1");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("str d0, [sp, #32]");
    lines.push("mov x0, x19");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("ldr d1, [sp, #32]");
    lines.push("fmul d0, d1, d0");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    emitSymbolHeader(lines, numberDivSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("str x19, [sp, #16]");
    lines.push("mov x19, x1");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("str d0, [sp, #32]");
    lines.push("mov x0, x19");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("ldr d1, [sp, #32]");
    lines.push("fdiv d0, d1, d0");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    emitSymbolHeader(lines, numberModSymbol);
    // A tagged integer is 8*n + 1. Subtract the tag and check both low
    // fields at once. The upper byte excludes negatives (including exact
    // multiples needing -0) and values outside the safe integer range.
    // Preserve x0/x1 for every exit to the general Number helper.
    lines.push("sub x9, x0, #1");
    lines.push("sub x10, x1, #1");
    lines.push("orr x11, x9, x10");
    lines.push("tst x11, #7");
    lines.push("b.ne L_ntsc_number_mod_f64");
    lines.push("lsr x11, x11, #56");
    lines.push("cbnz x11, L_ntsc_number_mod_f64");
    lines.push("cbz x10, L_ntsc_number_mod_f64");
    // (8*a)/(8*b) gives the same quotient. Subtract its scaled product
    // from the original tagged dividend to leave a tagged remainder.
    lines.push("udiv x11, x9, x10");
    lines.push("msub x0, x11, x10, x0");
    lines.push("ret");
    lines.push("L_ntsc_number_mod_f64:");
    lines.push("stp x29, x30, [sp, #-64]!");
    lines.push("mov x29, sp");
    lines.push("str x19, [sp, #16]");
    lines.push("mov x19, x1");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("str d0, [sp, #32]");
    lines.push("mov x0, x19");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("str d0, [sp, #40]");
    lines.push("ldr d1, [sp, #32]");
    lines.push("ldr d2, [sp, #40]");
    lines.push("fcmp d1, d1");
    lines.push("b.vs L_ntsc_number_mod_nan");
    lines.push("fcmp d2, d2");
    lines.push("b.vs L_ntsc_number_mod_nan");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_pos_inf_double");
    lines.push("ldr d3, [x9]");
    lines.push("fcmp d1, d3");
    lines.push("b.eq L_ntsc_number_mod_nan");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_neg_inf_double");
    lines.push("ldr d3, [x9]");
    lines.push("fcmp d1, d3");
    lines.push("b.eq L_ntsc_number_mod_nan");
    lines.push("fmov d3, xzr");
    lines.push("fcmp d2, d3");
    lines.push("b.eq L_ntsc_number_mod_nan");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_pos_inf_double");
    lines.push("ldr d3, [x9]");
    lines.push("fcmp d2, d3");
    lines.push("b.eq L_ntsc_number_mod_return_left");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_neg_inf_double");
    lines.push("ldr d3, [x9]");
    lines.push("fcmp d2, d3");
    lines.push("b.eq L_ntsc_number_mod_return_left");
    // A rounded quotient times the divisor can exceed the dividend.
    // Reduce magnitudes by powers of two instead. Each subtraction is
    // exact: the chosen multiple is between half the residue and the residue.
    lines.push("fabs d0, d1");
    lines.push("fabs d2, d2");
    lines.push("fcmp d0, d2");
    lines.push("b.lo L_ntsc_number_mod_return_left");
    lines.push("fmov d3, d2");
    lines.push("L_ntsc_number_mod_scale:");
    lines.push("fadd d4, d3, d3");
    lines.push("fcmp d4, d0");
    lines.push("b.hi L_ntsc_number_mod_reduce");
    lines.push("fmov d3, d4");
    lines.push("b L_ntsc_number_mod_scale");
    lines.push("L_ntsc_number_mod_reduce:");
    lines.push("fmov d4, #0.5");
    lines.push("L_ntsc_number_mod_digit:");
    lines.push("fcmp d0, d3");
    lines.push("b.lo L_ntsc_number_mod_next");
    lines.push("fsub d0, d0, d3");
    lines.push("L_ntsc_number_mod_next:");
    lines.push("fcmp d3, d2");
    lines.push("b.eq L_ntsc_number_mod_sign");
    lines.push("fmul d3, d3, d4");
    lines.push("b L_ntsc_number_mod_digit");
    lines.push("L_ntsc_number_mod_sign:");
    lines.push("fcmp d1, #0.0");
    lines.push("b.ge L_ntsc_number_mod_normalize");
    lines.push("fneg d0, d0");
    lines.push("L_ntsc_number_mod_normalize:");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #64");
    lines.push("ret");
    lines.push("L_ntsc_number_mod_return_left:");
    lines.push("fmov d0, d1");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #64");
    lines.push("ret");
    lines.push("L_ntsc_number_mod_nan:");
    lines.push("mov x0, #34");
    lines.push("ldr x19, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #64");
    lines.push("ret");
    // Relational operators of two strings compare their bytes, which gives the
    // order of their UTF-16 units but for a character of four bytes
    // (string-units.ts), and then their lengths; any other pair goes through
    // ToNumber. L_ntsc_value_string_order is a leaf: x0/x1 in, x9 out (0 = not
    // two strings, 1 less, 2 equal, 3 greater), clobbers x9-x15 only.
    lines.push("L_ntsc_value_string_order:");
    lines.push("mov x9, #0");
    lines.push("tst x0, #7");
    lines.push("b.ne L_ntsc_value_string_order_ret");
    lines.push("cbz x0, L_ntsc_value_string_order_ret");
    lines.push("tst x1, #7");
    lines.push("b.ne L_ntsc_value_string_order_ret");
    lines.push("cbz x1, L_ntsc_value_string_order_ret");
    lines.push("ldr x10, [x0]");
    lines.push("cmp x10, #5");
    lines.push("b.ne L_ntsc_value_string_order_ret");
    lines.push("ldr x10, [x1]");
    lines.push("cmp x10, #5");
    lines.push("b.ne L_ntsc_value_string_order_ret");
    lines.push("ldr x10, [x0, #24]");
    lines.push("ldr x11, [x1, #24]");
    lines.push("ldr x12, [x0, #40]");
    lines.push("ldr x13, [x1, #40]");
    lines.push("cmp x10, x11");
    lines.push("csel x14, x10, x11, lo");
    lines.push("L_ntsc_value_string_order_loop:");
    lines.push("cbz x14, L_ntsc_value_string_order_tail");
    lines.push("ldrb w15, [x12], #1");
    lines.push("ldrb w9, [x13], #1");
    lines.push("cmp w15, w9");
    lines.push("b.ne L_ntsc_value_string_order_differ");
    lines.push("sub x14, x14, #1");
    lines.push("b L_ntsc_value_string_order_loop");
    lines.push("L_ntsc_value_string_order_tail:");
    lines.push("cmp x10, x11");
    lines.push("b.lo L_ntsc_value_string_order_less");
    lines.push("b.hi L_ntsc_value_string_order_greater");
    lines.push("mov x9, #2");
    lines.push("ret");
    emitArm64StringOrderTail(lines);
    lines.push("L_ntsc_value_string_order_less:");
    lines.push("mov x9, #1");
    lines.push("ret");
    lines.push("L_ntsc_value_string_order_greater:");
    lines.push("mov x9, #3");
    lines.push("ret");
    lines.push("L_ntsc_value_string_order_ret:");
    lines.push("ret");
    // [symbol, name, double condition, string-order test (cmp x9, #n + condition)]
    const relational: Array<[string, string, string, number, string]> = [
      [numberGeSymbol, "ge", "ge", 2, "hs"],
      [numberLeSymbol, "le", "le", 2, "ls"],
      [numberGtSymbol, "gt", "gt", 3, "eq"],
      [numberLtSymbol, "lt", "lt", 1, "eq"],
    ];
    for (const [symbol, name, doubleCondition, order, orderCondition] of relational) {
      emitSymbolHeader(lines, symbol);
      lines.push("stp x29, x30, [sp, #-48]!");
      lines.push("mov x29, sp");
      lines.push("str x19, [sp, #16]");
      lines.push("mov x19, x1");
      lines.push("bl L_ntsc_value_string_order");
      lines.push(`cbz x9, L_ntsc_number_${name}_numeric`);
      lines.push(`cmp x9, #${order}`);
      lines.push(`b.${orderCondition} L_ntsc_number_${name}_true`);
      lines.push(`b L_ntsc_number_${name}_false`);
      lines.push(`L_ntsc_number_${name}_numeric:`);
      lines.push(`bl ${valueToDoubleSymbol}`);
      lines.push("str d0, [sp, #32]");
      lines.push("mov x0, x19");
      lines.push(`bl ${valueToDoubleSymbol}`);
      lines.push("ldr d1, [sp, #32]");
      lines.push("fcmp d1, d0");
      lines.push(`b.vs L_ntsc_number_${name}_false`);
      lines.push(`b.${doubleCondition} L_ntsc_number_${name}_true`);
      lines.push(`L_ntsc_number_${name}_false:`);
      lines.push("mov x0, #18");
      lines.push("ldr x19, [sp, #16]");
      lines.push("ldp x29, x30, [sp], #48");
      lines.push("ret");
      lines.push(`L_ntsc_number_${name}_true:`);
      lines.push("mov x0, #26");
      lines.push("ldr x19, [sp, #16]");
      lines.push("ldp x29, x30, [sp], #48");
      lines.push("ret");
    }
    emitSymbolHeader(lines, numberTruthySymbol);
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    lines.push(`bl ${valueToDoubleSymbol}`);
    lines.push("fcmp d0, d0");
    lines.push("b.vs L_ntsc_number_truthy_false");
    lines.push("fmov d1, xzr");
    lines.push("fcmp d0, d1");
    lines.push("b.eq L_ntsc_number_truthy_false");
    lines.push("mov x0, #1");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    lines.push("L_ntsc_number_truthy_false:");
    lines.push("mov x0, #0");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    emitSymbolHeader(lines, numberToStringSymbol);
    lines.push("mov x1, #0");
    lines.push("b L_ntsc_number_to_string_entry");
    emitSymbolHeader(lines, globalSymbol("ntsc_number_to_console_string_runtime"));
    lines.push("mov x1, #1");
    lines.push("L_ntsc_number_to_string_entry:");
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("stp x19, x20, [sp, #16]");
    lines.push("str x21, [sp, #32]");
    lines.push("sub sp, sp, #80");
    lines.push("mov x19, x0");
    lines.push("mov x20, x1");
    lines.push("mov x9, #34");
    lines.push("cmp x19, x9");
    lines.push("b.eq L_ntsc_number_to_string_nan");
    lines.push("mov x9, #42");
    lines.push("cmp x19, x9");
    lines.push("b.eq L_ntsc_number_to_string_pos_inf");
    lines.push("mov x9, #50");
    lines.push("cmp x19, x9");
    lines.push("b.eq L_ntsc_number_to_string_neg_inf");
    lines.push("mov x0, x19");
    lines.push(`bl ${valueToDoubleSymbol}`);
    // String(-0) is "0"; console retains its observable negative-zero spelling.
    lines.push("cbnz x20, L_ntsc_number_to_string_format");
    lines.push("fcmp d0, #0.0");
    lines.push("b.ne L_ntsc_number_to_string_format");
    lines.push("fmov d0, xzr");
    lines.push("L_ntsc_number_to_string_format:");
    // A whole number up to 2^53 is written here, last digit first: snprintf is some twenty times slower and its lock
    // makes the threads wait for each other. The bits say it, so NaN and the console's -0 go the long way.
    lines.push(
      "fcvtzs x9, d0", "scvtf d1, x9", "fmov x10, d0", "fmov x11, d1", "cmp x10, x11", "b.ne L_ntsc_number_to_string_long",
      "cmp x9, #0", "cneg x10, x9, mi", "lsr x11, x10, #53", "cbnz x11, L_ntsc_number_to_string_long",
      "add x0, sp, #79", "strb wzr, [x0]", "mov x11, #10",
      "L_ntsc_number_to_string_digit:",
      "udiv x12, x10, x11", "msub x13, x12, x11, x10", "add w13, w13, #48", "strb w13, [x0, #-1]!", "mov x10, x12",
      "cbnz x10, L_ntsc_number_to_string_digit",
      "tbz x9, #63, L_ntsc_number_to_string_made", "mov w13, #45", "strb w13, [x0, #-1]!",
      "b L_ntsc_number_to_string_made",
      "L_ntsc_number_to_string_long:",
    );
    lines.push("str d0, [sp, #72]");
    lines.push("add x0, sp, #16");
    lines.push("ldr d0, [sp, #72]");
    lines.push("mov x8, sp");
    lines.push("str d0, [x8]");
    lines.push("mov x1, #64");
    if (isMachO) {
      lines.push("mov w2, #0");
      lines.push("mov x3, #-1");
      emitAdrpAdd(lines, "x4", "L_ntsc_number_fmt");
    } else {
      emitAdrpAdd(lines, "x2", "L_ntsc_number_fmt");
    }
    lines.push(`bl ${snprintfSymbol}`);
    lines.push("add x0, sp, #16");
    lines.push("L_ntsc_number_to_string_made:");
    lines.push(`bl ${stringFromCstrSymbol}`);
    lines.push("add sp, sp, #80");
    lines.push("ldr x21, [sp, #32]");
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    lines.push("L_ntsc_number_to_string_nan:");
    emitAdrpAdd(lines, "x0", "L_ntsc_number_nan_str");
    lines.push(`bl ${stringFromCstrSymbol}`);
    lines.push("add sp, sp, #80");
    lines.push("ldr x21, [sp, #32]");
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    lines.push("L_ntsc_number_to_string_pos_inf:");
    emitAdrpAdd(lines, "x0", "L_ntsc_number_pos_inf_str");
    lines.push(`bl ${stringFromCstrSymbol}`);
    lines.push("add sp, sp, #80");
    lines.push("ldr x21, [sp, #32]");
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    lines.push("L_ntsc_number_to_string_neg_inf:");
    emitAdrpAdd(lines, "x0", "L_ntsc_number_neg_inf_str");
    lines.push(`bl ${stringFromCstrSymbol}`);
    lines.push("add sp, sp, #80");
    lines.push("ldr x21, [sp, #32]");
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    for (const [symbol, instruction] of [
      [mathCeilSymbol, "frintp"], [mathFloorSymbol, "frintm"],
      [globalSymbol("ntsc_number_neg_runtime"), "fneg"],
    ] as const) {
      emitSymbolHeader(lines, symbol);
      lines.push("stp x29, x30, [sp, #-16]!");
      lines.push("mov x29, sp");
      lines.push(`bl ${valueToDoubleSymbol}`);
      lines.push(`${instruction} d0, d0`);
      lines.push(`bl ${numberFromF64Symbol}`);
      lines.push("ldp x29, x30, [sp], #16");
      lines.push("ret");
    }
    // FMAX/FMIN already match ECMAScript: NaN if either input is NaN, and
    // -0 orders below +0.
    for (const [symbol, instruction] of [
      [mathMaxSymbol, "fmax"], [mathMinSymbol, "fmin"],
    ] as const) {
      emitSymbolHeader(lines, symbol);
      lines.push("stp x29, x30, [sp, #-48]!");
      lines.push("mov x29, sp");
      lines.push("str x19, [sp, #16]");
      lines.push("mov x19, x1");
      lines.push(`bl ${valueToDoubleSymbol}`);
      lines.push("str d0, [sp, #32]");
      lines.push("mov x0, x19");
      lines.push(`bl ${valueToDoubleSymbol}`);
      lines.push("ldr d1, [sp, #32]");
      lines.push(`${instruction} d0, d1, d0`);
      lines.push(`bl ${numberFromF64Symbol}`);
      lines.push("ldr x19, [sp, #16]");
      lines.push("ldp x29, x30, [sp], #48");
      lines.push("ret");
    }
    // Two different words are equal only as two strings of the same bytes, or as two numbers when at least one is
    // boxed. Everything else is answered here, without a frame. Bytes and length are compared, not up to a NUL
    // (KNOWN_ISSUES §100); constants with the same text share their data.
    emitSymbolHeader(lines, valueStrictEqSymbol);
    lines.push(...`
cmp x0, x1
b.eq L_ntsc_value_strict_eq_same
and x9, x0, #7
and x10, x1, #7
orr x11, x9, x10
cbnz x11, L_ntsc_value_strict_eq_mixed
cbz x0, L_ntsc_value_strict_eq_false
cbz x1, L_ntsc_value_strict_eq_false
ldr x9, [x0]
ldr x10, [x1]
cmp x9, x10
b.ne L_ntsc_value_strict_eq_false
cmp x9, #6
b.eq L_ntsc_value_strict_eq_numeric
cmp x9, #8
b.eq L_ntsc_value_strict_eq_pointer
cmp x9, #5
b.ne L_ntsc_value_strict_eq_false
ldr x9, [x0, #24]
ldr x10, [x1, #24]
cmp x9, x10
b.ne L_ntsc_value_strict_eq_false
ldr x12, [x0, #40]
ldr x13, [x1, #40]
cmp x12, x13
b.eq L_ntsc_value_strict_eq_true
L_ntsc_value_strict_eq_words:
subs x9, x9, #8
b.lt L_ntsc_value_strict_eq_rest
ldr x10, [x12], #8
ldr x11, [x13], #8
cmp x10, x11
b.eq L_ntsc_value_strict_eq_words
b L_ntsc_value_strict_eq_false
L_ntsc_value_strict_eq_rest:
adds x9, x9, #8
b.eq L_ntsc_value_strict_eq_true
L_ntsc_value_strict_eq_bytes:
ldrb w10, [x12], #1
ldrb w11, [x13], #1
cmp w10, w11
b.ne L_ntsc_value_strict_eq_false
subs x9, x9, #1
b.ne L_ntsc_value_strict_eq_bytes
L_ntsc_value_strict_eq_true:
mov x0, #26
ret
L_ntsc_value_strict_eq_mixed:
cbz x9, L_ntsc_value_strict_eq_left_reference
cbnz x10, L_ntsc_value_strict_eq_false
mov x12, x1
mov x13, x0
b L_ntsc_value_strict_eq_boxed
L_ntsc_value_strict_eq_left_reference:
mov x12, x0
mov x13, x1
L_ntsc_value_strict_eq_boxed:
cbz x12, L_ntsc_value_strict_eq_false
ldr x9, [x12]
cmp x9, #6
b.ne L_ntsc_value_strict_eq_false
tst x13, #1
b.ne L_ntsc_value_strict_eq_numeric
cmp x13, #42
b.hs L_ntsc_value_strict_eq_numeric
L_ntsc_value_strict_eq_false:
mov x0, #18
ret
L_ntsc_value_strict_eq_pointer:
ldr x9, [x0, #32]
ldr x10, [x1, #32]
cmp x9, x10
b.eq L_ntsc_value_strict_eq_true
b L_ntsc_value_strict_eq_false
L_ntsc_value_strict_eq_same:
cmp x0, #34
b.ne L_ntsc_value_strict_eq_true
b L_ntsc_value_strict_eq_false
L_ntsc_value_strict_eq_numeric:
stp x29, x30, [sp, #-32]!
mov x29, sp
str x1, [sp, #16]
bl ${valueToDoubleSymbol}
str d0, [sp, #24]
ldr x0, [sp, #16]
bl ${valueToDoubleSymbol}
ldr d1, [sp, #24]
ldp x29, x30, [sp], #32
fcmp d1, d0
b.eq L_ntsc_value_strict_eq_true
b L_ntsc_value_strict_eq_false`.trim().split("\n"));
    // true and false differ in one bit.
    emitSymbolHeader(lines, valueStrictNeSymbol);
    lines.push("stp x29, x30, [sp, #-16]!", "mov x29, sp", `bl ${valueStrictEqSymbol}`, "eor x0, x0, #8", "ldp x29, x30, [sp], #16", "ret");
  },
  emitRuntimePerformanceHelpers(lines) {
    // clock_gettime_nsec_np is a DARWIN-ONLY extension: linking it on Android/Linux
    // fails with "undefined symbol" (bionic/musl have no such function), so
    // performance.now() did not exist on Android at all until this shim. The
    // clock ids used here are the same on both (4 = CLOCK_MONOTONIC_RAW,
    // 0 = CLOCK_REALTIME); only the CALL differs — darwin returns nanoseconds
    // directly, POSIX clock_gettime fills a timespec we fold into ns.
    const perfClockSymbol = globalSymbol("ntsc_perf_clock_ns");

    const perfEnsureOriginSymbol = globalSymbol("ntsc_perf_ensure_origin");
    const perfNowSymbol = globalSymbol("ntsc_perf_now_runtime");
    const perfTimeOriginSymbol = globalSymbol("ntsc_perf_time_origin_runtime");
    const numberFromF64Symbol = globalSymbol("ntsc_number_from_f64");
    lines.push(bssSection);
    lines.push(".p2align 3");
    lines.push("_ntsc_perf_origin_initialized:");
    lines.push(".space 8");
    lines.push("_ntsc_perf_origin_mono_ns:");
    lines.push(".space 8");
    lines.push("_ntsc_perf_origin_real_ns:");
    lines.push(".space 8");
    lines.push(".text");
    // ntsc_perf_clock_ns(clockid) -> nanoseconds in x0.
    lines.push(`${perfClockSymbol}:`);
    if (target.platform === "android" || target.platform === "linux") {
      lines.push("stp x29, x30, [sp, #-32]!");
      lines.push("mov x29, sp");
      lines.push("add x1, sp, #16"); // struct timespec { i64 tv_sec; i64 tv_nsec; }
      lines.push(`bl ${globalSymbol("clock_gettime")}`);
      lines.push("ldr x9, [sp, #16]");
      lines.push("ldr x10, [sp, #24]");
      // 1e9 = 0x3B9ACA00 — not encodable as a single mov immediate on arm64.
      lines.push("movz x11, #0xCA00");
      lines.push("movk x11, #0x3B9A, lsl #16");
      lines.push("madd x0, x9, x11, x10");
      lines.push("ldp x29, x30, [sp], #32");
      lines.push("ret");
    } else {
      lines.push(`b ${globalSymbol("clock_gettime_nsec_np")}`);
    }
    lines.push(`${perfEnsureOriginSymbol}:`);
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_initialized");
    lines.push("ldr x10, [x9]");
    lines.push("cbnz x10, L_ntsc_perf_ensure_origin_done");
    lines.push("mov x0, #4");
    lines.push(`bl ${perfClockSymbol}`);
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_mono_ns");
    lines.push("str x0, [x9]");
    lines.push("mov x0, #0");
    lines.push(`bl ${perfClockSymbol}`);
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_real_ns");
    lines.push("str x0, [x9]");
    lines.push("mov x10, #1");
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_initialized");
    lines.push("str x10, [x9]");
    lines.push("L_ntsc_perf_ensure_origin_done:");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    emitSymbolHeader(lines, perfNowSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("stp x19, x20, [sp, #16]");
    lines.push(`bl ${perfEnsureOriginSymbol}`);
    lines.push("mov x0, #4");
    lines.push(`bl ${perfClockSymbol}`);
    lines.push("mov x19, x0");
    emitAdrpAdd(lines, "x20", "_ntsc_perf_origin_mono_ns");
    lines.push("ldr x20, [x20]");
    lines.push("sub x19, x19, x20");
    lines.push("cmp x19, #1");
    lines.push("b.ge L_ntsc_perf_now_positive");
    lines.push("mov x19, #1");
    lines.push("L_ntsc_perf_now_positive:");
    lines.push("scvtf d0, x19");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_million_double");
    lines.push("ldr d1, [x9]");
    lines.push("fdiv d0, d0, d1");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
    emitSymbolHeader(lines, perfTimeOriginSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("stp x19, x20, [sp, #16]");
    lines.push(`bl ${perfEnsureOriginSymbol}`);
    emitAdrpAdd(lines, "x19", "_ntsc_perf_origin_real_ns");
    lines.push("ldr x19, [x19]");
    lines.push("scvtf d0, x19");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_million_double");
    lines.push("ldr d1, [x9]");
    lines.push("fdiv d0, d0, d1");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
  },
  emitRuntimePerformanceNowHelper(lines) {
    // clock_gettime_nsec_np is a DARWIN-ONLY extension: linking it on Android/Linux
    // fails with "undefined symbol" (bionic/musl have no such function), so
    // performance.now() did not exist on Android at all until this shim. The
    // clock ids used here are the same on both (4 = CLOCK_MONOTONIC_RAW,
    // 0 = CLOCK_REALTIME); only the CALL differs — darwin returns nanoseconds
    // directly, POSIX clock_gettime fills a timespec we fold into ns.
    const perfClockSymbol = globalSymbol("ntsc_perf_clock_ns");

    const perfEnsureOriginSymbol = globalSymbol("ntsc_perf_ensure_origin");
    const perfNowSymbol = globalSymbol("ntsc_perf_now_runtime");
    const numberFromF64Symbol = globalSymbol("ntsc_number_from_f64");
    lines.push(bssSection);
    lines.push(".p2align 3");
    lines.push("_ntsc_perf_origin_initialized:");
    lines.push(".space 8");
    lines.push("_ntsc_perf_origin_mono_ns:");
    lines.push(".space 8");
    lines.push(".text");
    // ntsc_perf_clock_ns(clockid) -> nanoseconds in x0.
    lines.push(`${perfClockSymbol}:`);
    if (target.platform === "android" || target.platform === "linux") {
      lines.push("stp x29, x30, [sp, #-32]!");
      lines.push("mov x29, sp");
      lines.push("add x1, sp, #16"); // struct timespec { i64 tv_sec; i64 tv_nsec; }
      lines.push(`bl ${globalSymbol("clock_gettime")}`);
      lines.push("ldr x9, [sp, #16]");
      lines.push("ldr x10, [sp, #24]");
      // 1e9 = 0x3B9ACA00 — not encodable as a single mov immediate on arm64.
      lines.push("movz x11, #0xCA00");
      lines.push("movk x11, #0x3B9A, lsl #16");
      lines.push("madd x0, x9, x11, x10");
      lines.push("ldp x29, x30, [sp], #32");
      lines.push("ret");
    } else {
      lines.push(`b ${globalSymbol("clock_gettime_nsec_np")}`);
    }
    lines.push(`${perfEnsureOriginSymbol}:`);
    lines.push("stp x29, x30, [sp, #-16]!");
    lines.push("mov x29, sp");
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_initialized");
    lines.push("ldr x10, [x9]");
    lines.push("cbnz x10, L_ntsc_perf_ensure_origin_done");
    lines.push("mov x0, #4");
    lines.push(`bl ${perfClockSymbol}`);
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_mono_ns");
    lines.push("str x0, [x9]");
    lines.push("mov x10, #1");
    emitAdrpAdd(lines, "x9", "_ntsc_perf_origin_initialized");
    lines.push("str x10, [x9]");
    lines.push("L_ntsc_perf_ensure_origin_done:");
    lines.push("ldp x29, x30, [sp], #16");
    lines.push("ret");
    emitSymbolHeader(lines, perfNowSymbol);
    lines.push("stp x29, x30, [sp, #-48]!");
    lines.push("mov x29, sp");
    lines.push("stp x19, x20, [sp, #16]");
    lines.push(`bl ${perfEnsureOriginSymbol}`);
    lines.push("mov x0, #4");
    lines.push(`bl ${perfClockSymbol}`);
    lines.push("mov x19, x0");
    emitAdrpAdd(lines, "x20", "_ntsc_perf_origin_mono_ns");
    lines.push("ldr x20, [x20]");
    lines.push("sub x19, x19, x20");
    lines.push("cmp x19, #1");
    lines.push("b.ge L_ntsc_perf_now_positive");
    lines.push("mov x19, #1");
    lines.push("L_ntsc_perf_now_positive:");
    lines.push("scvtf d0, x19");
    emitAdrpAdd(lines, "x9", "L_ntsc_number_million_double");
    lines.push("ldr d1, [x9]");
    lines.push("fdiv d0, d0, d1");
    lines.push(`bl ${numberFromF64Symbol}`);
    lines.push("ldp x19, x20, [sp, #16]");
    lines.push("ldp x29, x30, [sp], #48");
    lines.push("ret");
  },

  movImm(lines, dst, value) {
    const asNumber = Math.trunc(value);
    const raw = BigInt(asNumber);
    const u64 = BigInt.asUintN(64, raw);
    const chunks = [0n, 16n, 32n, 48n].map((shift) => ({
      shift: Number(shift),
      value: Number((u64 >> shift) & 0xffffn),
    }));

    const first = chunks.find((c) => c.value !== 0);
    if (!first) {
      lines.push(`movz ${dst}, #0`);
      return;
    }

    lines.push(`movz ${dst}, #${first.value}, lsl #${first.shift}`);
    for (const chunk of chunks) {
      if (chunk.shift === first.shift) continue;
      if (chunk.value === 0) continue;
      lines.push(`movk ${dst}, #${chunk.value}, lsl #${chunk.shift}`);
    }
  },
  mov(lines, dst, src) {
    lines.push(`mov ${dst}, ${src}`);
  },
  add(lines, dst, a, b) {
    lines.push(`add ${dst}, ${a}, ${b}`);
  },
  addImm(lines, dst, src, value, nextTemp) {
    const imm = Math.trunc(value);
    const abs = Math.abs(imm);
    if (abs <= 4095) {
      if (imm >= 0) lines.push(`add ${dst}, ${src}, #${abs}`);
      else lines.push(`sub ${dst}, ${src}, #${abs}`);
      return;
    }
    const tmp = nextTemp();
    putDistance(lines, tmp, abs);
    if (imm >= 0) lines.push(`add ${dst}, ${src}, ${tmp}`);
    else lines.push(`sub ${dst}, ${src}, ${tmp}`);
  },
  sub(lines, dst, a, b) {
    lines.push(`sub ${dst}, ${a}, ${b}`);
  },
  mul(lines, dst, a, b) {
    lines.push(`mul ${dst}, ${a}, ${b}`);
  },
  div(lines, dst, a, b) {
    lines.push(`sdiv ${dst}, ${a}, ${b}`);
  },
  mod(lines, dst, a, b, nextTemp) {
    const tmp = nextTemp();
    lines.push(`sdiv ${tmp}, ${a}, ${b}`);
    lines.push(`mul ${tmp}, ${tmp}, ${b}`);
    lines.push(`sub ${dst}, ${a}, ${tmp}`);
  },
  toInt32(lines, dst, src) {
    lines.push(`sxtw ${dst}, ${toWReg(src)}`);
  },
  toUint32(lines, dst, src) {
    lines.push(`uxtw ${dst}, ${toWReg(src)}`);
  },
  and(lines, dst, a, b) {
    lines.push(`and ${dst}, ${a}, ${b}`);
  },
  andImm(lines, dst, src, value, _nextTemp) {
    const imm = Math.trunc(value);
    if (isLowBitsMask(imm) && imm <= 0xffffffff) {
      lines.push(`and ${dst}, ${src}, #${imm}`);
      return;
    }
    arm64.movImm(lines, "x16", imm);
    lines.push(`and ${dst}, ${src}, x16`);
  },
  or(lines, dst, a, b) {
    lines.push(`orr ${dst}, ${a}, ${b}`);
  },
  xor(lines, dst, a, b) {
    lines.push(`eor ${dst}, ${a}, ${b}`);
  },
  not(lines, dst, a) {
    lines.push(`mvn ${dst}, ${a}`);
  },
  shl(lines, dst, a, b) {
    lines.push(`lsl ${dst}, ${a}, ${b}`);
  },
  shlImm(lines, dst, src, bits) {
    lines.push(`lsl ${dst}, ${src}, #${bits}`);
  },
  shr(lines, dst, a, b) {
    lines.push(`asr ${dst}, ${a}, ${b}`);
  },
  shrImm(lines, dst, src, bits) {
    lines.push(`asr ${dst}, ${src}, #${bits}`);
  },
  ushr(lines, dst, a, b) {
    lines.push(`lsr ${dst}, ${a}, ${b}`);
  },
  ushrImm(lines, dst, src, bits) {
    lines.push(`lsr ${dst}, ${src}, #${bits}`);
  },
  xorImm(lines, dst, a, value, _nextTemp) {
    // Cada trecho contiguo de 1s e um imediato logico valido do `eor`; ate dois
    // trechos (ex.: 5 = 0b101, o kind de String) dispensam o temp. O temp vinha de
    // `nextTemp()`, que com o pool esgotado devolve um registrador VIVO (o do
    // operando que o chamador acabou de proteger) e o sobrescrevia com a constante.
    const runs = Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff ? onesRuns(value) : [];
    if (runs.length > 0 && runs.length <= 2) {
      let src = a;
      for (const run of runs) {
        lines.push(`eor ${dst}, ${src}, #${run}`);
        src = dst;
      }
      return;
    }
    // x16 (IP0) e scratch fora do pool: nunca guarda Value, entao nao disputa
    // registrador com nenhum operando vivo do emitter.
    arm64.movImm(lines, "x16", value);
    lines.push(`eor ${dst}, ${a}, x16`);
  },
  cmp(lines, dst, a, b, op) {
    const c = CMP_MAP[op] ?? "eq";
    lines.push(`cmp ${a}, ${b}`);
    lines.push(`cset ${dst}, ${c}`);
  },
  branchCmp(lines, a, b, op, label) {
    const c = CMP_MAP[op] ?? "eq";
    lines.push(`cmp ${a}, ${b}`);
    lines.push(`b.${c} ${label}`);
  },
  ret(lines) {
    lines.push("ret");
  },
  retValue(lines, reg) {
    if (reg !== "x0") lines.push(`mov x0, ${reg}`);
    lines.push("ret");
  },

  writeStdout(lines, bufLabel, len) {
    lines.push(`mov x0, #1`);
    emitAdrpAdd(lines, "x1", bufLabel);
    lines.push(`mov x2, #${len}`);
    if (usesElfAbi) {
      lines.push(`mov x8, #64`);
    } else {
      lines.push(`movz x16, #4`);
      lines.push(`movk x16, #0x200, lsl #16`);
    }
    lines.push(`svc #0`);
  },

  writeStdoutNumber(lines, reg, _nextTemp, id, stream) {
    const L = (s: string) => `.L_itoa${id}_${s}`;
    lines.push(`mov x6, ${reg}`);
    emitAdrpAdd(lines, "x7", "_itoa_buf");
    lines.push(`add x7, x7, #20`);
    lines.push(`mov x8, #10`);
    // x10: negative flag (0 = non-negative, 1 = negative)
    lines.push(`movz x10, #0`);
    lines.push(`tbz x6, #63, ${L("pos")}`);
    lines.push(`neg x6, x6`);
    lines.push(`movz x10, #1`);
    lines.push(`${L("pos")}:`);
    lines.push(`cbz x6, ${L("zero")}`);
    lines.push(`${L("loop")}:`);
    lines.push(`sdiv x9, x6, x8`);
    lines.push(`msub x6, x9, x8, x6`);
    lines.push(`add x6, x6, #48`);
    lines.push(`strb w6, [x7]`);
    lines.push(`sub x7, x7, #1`);
    lines.push(`mov x6, x9`);
    lines.push(`cbnz x9, ${L("loop")}`);
    lines.push(`b ${L("after_digits")}`);
    lines.push(`${L("zero")}:`);
    lines.push(`mov w6, #48`);
    lines.push(`strb w6, [x7]`);
    lines.push(`sub x7, x7, #1`);
    lines.push(`${L("after_digits")}:`);
    lines.push(`cbz x10, ${L("done")}`);
    lines.push(`mov w6, #45`);
    lines.push(`strb w6, [x7]`);
    lines.push(`sub x7, x7, #1`);
    lines.push(`${L("done")}:`);
    lines.push(`add x1, x7, #1`);
    emitAdrpAdd(lines, "x9", "_itoa_buf");
    lines.push(`add x9, x9, #21`);
    lines.push(`sub x2, x9, x1`);
    lines.push(`mov x0, #${stream}`);
    if (usesElfAbi) {
      lines.push(`mov x8, #64`);
    } else {
      lines.push(`movz x16, #4`);
      lines.push(`movk x16, #0x200, lsl #16`);
    }
    lines.push(`svc #0`);
  },

  loadMem(lines, dst, label, nextTemp) {
    let tmp = nextTemp();
    if (tmp === dst) tmp = nextTemp();
    emitAdrpAdd(lines, tmp, label);
    lines.push(`ldr ${dst}, [${tmp}]`);
  },
  storeMem(lines, label, src, nextTemp) {
    let tmp = nextTemp();
    if (tmp === src) tmp = nextTemp();
    emitAdrpAdd(lines, tmp, label);
    lines.push(`str ${src}, [${tmp}]`);
  },
  jumpIfZeroNear(lines, reg, label) {
    lines.push(`cbz ${reg}, ${label}`);
  },
  jumpIfNonZero(lines, reg, label) {
    lines.push(`cbnz ${reg}, ${label}`);
  },
  fuseFlagBranch(lines, reg) {
    // `cset R, cc` + `cbnz R, L`           -> `b.cc L`
    // `cset R, cc` + `cbnz R, S; b L; S:`  -> `b.cc S; b L; S:` (o desvio longo do jumpIfZero fica)
    // O flag `R` morreu aqui (o builder so chama apos `releaseTemp(R)` sem instrucao no meio); as condicoes
    // do `cset` e do `b.cond` sao as mesmas, entao nao ha inversao e o NaN do `fcmp` segue igual.
    const last = lines.length - 1;
    let branch = last;
    if (lines[last]?.endsWith(":") && lines[last - 1]?.startsWith("b ")) branch = last - 2;
    const jump = lines[branch];
    const set = lines[branch - 1];
    if (jump === undefined || set === undefined) return;
    const jumpMatch = /^cbnz (x\d+), (\S+)$/.exec(jump);
    const setMatch = /^cset (x\d+), (\w+)$/.exec(set);
    if (jumpMatch === null || setMatch === null || jumpMatch[1] !== reg || setMatch[1] !== reg) return;
    lines.splice(branch - 1, 2, `b.${setMatch[2]} ${jumpMatch[2]}`);
  },
  jump(lines, label) {
    lines.push(`b ${label}`);
  },
  emitLabel(lines, label) {
    lines.push(`${label}:`);
  },
  call(lines, symbol) {
    const sym = globalSymbol(symbol);
    lines.push(`bl ${sym}`);
  },
  writeStdoutFromPtr(lines, ptrReg, nextTemp, id, stream) {
    const L = (s: string) => `.L_wsp${id}_${s}`;
    const cnt = nextTemp();
    const tmp = nextTemp();
    const wt = tmp.replace(/^x/, "w");
    const max = nextTemp();
    lines.push(`mov x1, ${ptrReg}`);
    lines.push(`mov ${cnt}, #0`);
    lines.push(`mov ${max}, #1048576`); // 1MB safety limit
    lines.push(`${L("loop")}:`);
    lines.push(`cmp ${cnt}, ${max}`);
    lines.push(`b.hs ${L("done")}`);
    lines.push(`ldrb ${wt}, [x1, ${cnt}]`);
    lines.push(`cbz ${tmp}, ${L("done")}`);
    lines.push(`add ${cnt}, ${cnt}, #1`);
    lines.push(`b ${L("loop")}`);
    lines.push(`${L("done")}:`);
    lines.push(`mov x0, #${stream}`);
    lines.push(`mov x2, ${cnt}`);
    if (usesElfAbi) {
      lines.push(`mov x8, #64`);
    } else {
      lines.push(`mov x16, #4`);
      lines.push(`movk x16, #0x200, lsl #16`);
    }
    lines.push(`svc #0`);
  },
  loadFromReg(lines, dst, baseReg, offset, nextTemp) {
    if (offset === 0) {
      lines.push(`ldr ${dst}, [${baseReg}]`);
      return;
    }
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      lines.push(`ldr ${dst}, [${baseReg}, #${offset}]`);
      return;
    }
    if (isSignedUnscaledOffsetEncodable(offset)) {
      lines.push(`ldur ${dst}, [${baseReg}, #${offset}]`);
      return;
    }
    // Large frame offsets need address materialization. Use the dedicated ABI
    // scratch registers (x16/x17, IP0/IP1) — never value registers — instead of
    // nextTemp(), which can hand back a register still holding `dst`/`baseReg`
    // and silently clobber it (see KNOWN_ISSUES: arm64 large-offset addressing).
    void nextTemp;
    const addr = "x16";
    const abs = Math.abs(offset);
    if (abs <= 4095) {
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, #${abs}`);
      else lines.push(`add ${addr}, ${baseReg}, #${abs}`);
    } else {
      const offReg = "x17";
      putDistance(lines, offReg, abs);
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, ${offReg}`);
      else lines.push(`add ${addr}, ${baseReg}, ${offReg}`);
    }
    lines.push(`ldr ${dst}, [${addr}]`);
  },
  storeToReg(lines, baseReg, offset, src, nextTemp) {
    if (offset === 0) {
      lines.push(`str ${src}, [${baseReg}]`);
      return;
    }
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      lines.push(`str ${src}, [${baseReg}, #${offset}]`);
      return;
    }
    if (isSignedUnscaledOffsetEncodable(offset)) {
      lines.push(`stur ${src}, [${baseReg}, #${offset}]`);
      return;
    }
    // Large frame offsets need address materialization. Use the dedicated ABI
    // scratch registers (x16/x17, IP0/IP1) — never value registers — instead of
    // nextTemp(), which can hand back the register still holding `src`/`baseReg`
    // and silently clobber it (see KNOWN_ISSUES: arm64 large-offset addressing).
    void nextTemp;
    const addr = baseReg === "x16" ? "x17" : "x16";
    const srcUsesScratch = src === "x16" || src === "x17";
    if (srcUsesScratch) {
      lines.push("str x16, [sp, #-16]!");
      lines.push("str x17, [sp, #-16]!");
    }
    const abs = Math.abs(offset);
    if (abs <= 4095) {
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, #${abs}`);
      else lines.push(`add ${addr}, ${baseReg}, #${abs}`);
    } else {
      arm64.movImm(lines, addr, abs);
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, ${addr}`);
      else lines.push(`add ${addr}, ${baseReg}, ${addr}`);
    }
    let storeReg = src;
    if (src === addr) {
      storeReg = addr === "x16" ? "x17" : "x16";
      lines.push(`ldr ${storeReg}, [sp, #${src === "x16" ? 16 : 0}]`);
    }
    lines.push(`str ${storeReg}, [${addr}]`);
    if (srcUsesScratch) {
      lines.push("ldr x17, [sp], #16");
      lines.push("ldr x16, [sp], #16");
    }
  },
  loadFromRegSized(lines, dst, baseReg, offset, bytes, signed) {
    emitSizedAccess(lines, "ld", dst, baseReg, offset, bytes, signed);
  },
  storeToRegSized(lines, baseReg, offset, src, bytes) {
    emitSizedAccess(lines, "st", src, baseReg, offset, bytes, false);
  },
  loadGlobalAddress(lines, dst, label) {
    emitAdrpAdd(lines, dst, label);
  },
  callReg(lines, reg) {
    lines.push(`blr ${reg}`);
  },
  reserveOutgoingStackArgs(lines, slotCount, nextTemp) {
    const bytes = alignedOutgoingStackBytes(slotCount);
    emitSpAdjust(lines, "sub", bytes, nextTemp);
  },
  releaseOutgoingStackArgs(lines, slotCount, nextTemp) {
    const bytes = alignedOutgoingStackBytes(slotCount);
    emitSpAdjust(lines, "add", bytes, nextTemp);
  },
  storeOutgoingStackArg(lines, index, src, nextTemp) {
    const offset = index * 8;
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      lines.push(`str ${src}, [sp, #${offset}]`);
      return;
    }
    const addr = nextTemp();
    putDistance(lines, addr, offset);
    lines.push(`add ${addr}, sp, ${addr}`);
    lines.push(`str ${src}, [${addr}]`);
  },
  storeOutgoingFloatStackArg(lines, index, baseReg, offset, bits, nextTemp) {
    const slotOffset = index * 8;
    const fpReg = bits === 32 ? "s16" : "d16";
    const emitLoad = (addrBase: string, addrOffset?: number): void => {
      if (typeof addrOffset === "number") lines.push(`ldr ${fpReg}, [${addrBase}, #${addrOffset}]`);
      else lines.push(`ldr ${fpReg}, [${addrBase}]`);
    };
    if (offset === 0) {
      emitLoad(baseReg);
    } else if (isUnsignedLdrStrOffsetEncodable(offset)) {
      emitLoad(baseReg, offset);
    } else if (isSignedUnscaledOffsetEncodable(offset)) {
      lines.push(`ldur ${fpReg}, [${baseReg}, #${offset}]`);
    } else {
      const addr = nextTemp();
      const abs = Math.abs(offset);
      if (abs <= 4095) {
        if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, #${abs}`);
        else lines.push(`add ${addr}, ${baseReg}, #${abs}`);
      } else {
        const offReg = nextTemp();
        putDistance(lines, offReg, abs);
        if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, ${offReg}`);
        else lines.push(`add ${addr}, ${baseReg}, ${offReg}`);
      }
      emitLoad(addr);
    }
    if (isUnsignedLdrStrOffsetEncodable(slotOffset)) {
      lines.push(`str ${fpReg}, [sp, #${slotOffset}]`);
      return;
    }
    const slotAddr = nextTemp();
    putDistance(lines, slotAddr, slotOffset);
    lines.push(`add ${slotAddr}, sp, ${slotAddr}`);
    lines.push(`str ${fpReg}, [${slotAddr}]`);
  },
  loadIncomingStackArgDyn(lines, dst, indexReg, _nextTemp) {
    lines.push(`add ${dst}, x29, ${indexReg}, lsl #3`);
    lines.push(`ldr ${dst}, [${dst}, #96]`);
  },
  // Call info lives in a 16-byte block above the outgoing arguments; x8 (the
  // indirect-result register, unused by TS calls and by PLT/stub veneers, which
  // only clobber x16/x17) carries its address into the callee's prologue.
  reserveCallInfo(lines) {
    lines.push("sub sp, sp, #16");
  },
  storeCallInfo(lines, slot, src) {
    lines.push(`str ${src}, [sp, #${slot * 8}]`);
  },
  bindCallInfo(lines, outgoingSlotCount) {
    const bytes = alignedOutgoingStackBytes(outgoingSlotCount);
    if (bytes <= 4095) {
      lines.push(`add x8, sp, #${bytes}`);
      return;
    }
    arm64.movImm(lines, "x8", bytes);
    lines.push("add x8, sp, x8");
  },
  releaseCallInfo(lines) {
    lines.push("add sp, sp, #16");
  },
  stashCallInfo(lines, thisOffset, argcOffset, nextTemp) {
    // x9/x10 are free here: the prologue has not handed out any temporary.
    lines.push("ldr x9, [x8]");
    lines.push("ldr x10, [x8, #8]");
    arm64.storeToReg(lines, "x29", -thisOffset, "x9", nextTemp);
    arm64.storeToReg(lines, "x29", -argcOffset, "x10", nextTemp);
  },
  loadIncomingStackArg(lines, dst, index, nextTemp) {
    const offset = 96 + index * 8;
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      lines.push(`ldr ${dst}, [x29, #${offset}]`);
      return;
    }
    const addr = nextTemp();
    putDistance(lines, addr, offset);
    lines.push(`add ${addr}, x29, ${addr}`);
    lines.push(`ldr ${dst}, [${addr}]`);
  },
  storeFloatReturn(lines, baseReg, offset, bits, nextTemp) {
    const emitStore = (addrBase: string, addrOffset?: number): void => {
      if (bits === 32) {
        lines.push("fcvt s0, d0");
        if (typeof addrOffset === "number") {
          lines.push(`str s0, [${addrBase}, #${addrOffset}]`);
        } else {
          lines.push(`str s0, [${addrBase}]`);
        }
        return;
      }
      if (typeof addrOffset === "number") {
        lines.push(`str d0, [${addrBase}, #${addrOffset}]`);
      } else {
        lines.push(`str d0, [${addrBase}]`);
      }
    };
    if (offset === 0) {
      emitStore(baseReg);
      return;
    }
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      emitStore(baseReg, offset);
      return;
    }
    if (isSignedUnscaledOffsetEncodable(offset)) {
      if (bits === 32) {
        lines.push("fcvt s0, d0");
        lines.push(`stur s0, [${baseReg}, #${offset}]`);
      } else {
        lines.push(`stur d0, [${baseReg}, #${offset}]`);
      }
      return;
    }
    const addr = nextTemp();
    const abs = Math.abs(offset);
    if (abs <= 4095) {
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, #${abs}`);
      else lines.push(`add ${addr}, ${baseReg}, #${abs}`);
    } else {
      const offReg = nextTemp();
      putDistance(lines, offReg, abs);
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, ${offReg}`);
      else lines.push(`add ${addr}, ${baseReg}, ${offReg}`);
    }
    emitStore(addr);
  },
  loadFloatArg(lines, index, baseReg, offset, bits, nextTemp) {
    const reg = FLOAT_ARG_REGS[index];
    if (!reg) {
      throw new Error(`[asm:arm64] float arg index out of range: ${index}`);
    }
    const floatReg = bits === 32 ? reg.replace(/^d/, "s") : reg;
    const emitLoad = (addrBase: string, addrOffset?: number): void => {
      if (typeof addrOffset === "number") {
        lines.push(`ldr ${floatReg}, [${addrBase}, #${addrOffset}]`);
      } else {
        lines.push(`ldr ${floatReg}, [${addrBase}]`);
      }
    };
    if (offset === 0) {
      emitLoad(baseReg);
      return;
    }
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      emitLoad(baseReg, offset);
      return;
    }
    if (isSignedUnscaledOffsetEncodable(offset)) {
      lines.push(`ldur ${floatReg}, [${baseReg}, #${offset}]`);
      return;
    }
    const addr = nextTemp();
    const abs = Math.abs(offset);
    if (abs <= 4095) {
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, #${abs}`);
      else lines.push(`add ${addr}, ${baseReg}, #${abs}`);
    } else {
      const offReg = nextTemp();
      putDistance(lines, offReg, abs);
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, ${offReg}`);
      else lines.push(`add ${addr}, ${baseReg}, ${offReg}`);
    }
    emitLoad(addr);
  },
  storeFloatArg(lines, index, baseReg, offset, bits, nextTemp) {
    const reg = FLOAT_ARG_REGS[index];
    if (!reg) {
      throw new Error(`[asm:arm64] float arg index out of range: ${index}`);
    }
    const floatReg = bits === 32 ? reg.replace(/^d/, "s") : reg;
    const emitStore = (addrBase: string, addrOffset?: number): void => {
      if (typeof addrOffset === "number") {
        lines.push(`str ${floatReg}, [${addrBase}, #${addrOffset}]`);
      } else {
        lines.push(`str ${floatReg}, [${addrBase}]`);
      }
    };
    if (offset === 0) {
      emitStore(baseReg);
      return;
    }
    if (isUnsignedLdrStrOffsetEncodable(offset)) {
      emitStore(baseReg, offset);
      return;
    }
    if (isSignedUnscaledOffsetEncodable(offset)) {
      lines.push(`stur ${floatReg}, [${baseReg}, #${offset}]`);
      return;
    }
    const addr = nextTemp();
    const abs = Math.abs(offset);
    if (abs <= 4095) {
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, #${abs}`);
      else lines.push(`add ${addr}, ${baseReg}, #${abs}`);
    } else {
      const offReg = nextTemp();
      putDistance(lines, offReg, abs);
      if (offset < 0) lines.push(`sub ${addr}, ${baseReg}, ${offReg}`);
      else lines.push(`add ${addr}, ${baseReg}, ${offReg}`);
    }
    emitStore(addr);
  },
  promoteFloatReturnF32ToF64(lines) {
    lines.push("fcvt d0, s0");
  },
  };
}

export const arm64: ArchBackend = createArm64Backend({
  platform: "darwin",
  format: "macho",
  artifactMode: "executable",
});
