/**
 * ARMv7-A (armeabi-v7a) backend — porte P2-A11 (Android 11, 32-bit, Cortex-A7).
 * Plano/fases: documentation/history/armv7-port.md.
 *
 * Fase 0/1 (este esqueleto): registradores AAPCS32, prologo/epilogo, ALU,
 * branches, calls, loads/stores de WORD (Value de 32 bits — decisao 1.4 do
 * plano), writeStdout via syscall EABI. Metodos das fases 2+ lancam erro
 * NOMEADO em tempo de compilacao (o proximo a implementar fica evidente).
 *
 * Convencoes: modo ARM classico (.arm, nao Thumb2); ELF only; hard-float
 * (VFPv4, d0-d7 args); frame em r11; r7 reservado para numero de syscall.
 */
import type { ApplyCallLayout, ArchBackend, AsmTarget } from "./types.ts";
import { emitArmv7NumberHelpers } from "./armv7-number-helpers.ts";
import { isExportedSharedSymbol as isExportedSharedSymbolByPolicy } from "../exported-symbols";

const ARG_REGS = ["r0", "r1", "r2", "r3"];
const FLOAT_ARG_REGS = ["d0", "d1", "d2", "d3", "d4", "d5", "d6", "d7"];
// r12 (ip) NAO entra no pool: e o scratch PRIVADO do backend, o equivalente ao par
// x16/x17 do arm64. Sem ele, todo helper que precisa materializar um endereco ou um
// imediato grande tinha de pedir um temp ao pool — e num pool de 4 slots esse temp
// volta a ser o proprio operando. Foi assim que `storeMem` destruia o valor antes de
// grava-lo (acumulador de loop virava 0) e `writeStdoutFromPtr` derefava 0x0.
// r11 = frame; r13 = sp; r14 = lr.
const SCRATCH = "r12";
const TEMP_REGS = ["r4", "r5", "r6", "r7", "r8", "r9", "r10"];
const ALLOCABLE_REGS = ["r8", "r9", "r10", "r6", "r5"];
const CALLER_SAVED_REGS = ["r0", "r1", "r2", "r3", "r12"];
const CALLEE_SAVED_REGS = ["r4", "r5", "r6", "r7", "r8", "r9", "r10", "r11"];
const CMP_MAP: Record<string, string> = {
  eq: "eq", strictEq: "eq", ne: "ne", strictNe: "ne",
  lt: "lt", le: "le", gt: "gt", ge: "ge",
  // Comparacoes SEM SINAL (lane raw: enderecos acima de 2^31 nao sao negativos).
  ult: "lo", ule: "ls", ugt: "hi", uge: "hs",
};

function todo(method: string): never {
  throw new Error(
    `armv7 backend: '${method}' pendente — ver fase correspondente em documentation/history/armv7-port.md`,
  );
}

function isLocalLabel(symbol: string): boolean {
  return symbol.startsWith(".") || symbol.startsWith("L_");
}

function alignedOutgoingStackBytes(slotCount: number): number {
  if (slotCount <= 0) return 0;
  // AAPCS32: slots de 4 bytes; sp alinhado a 8 em chamadas publicas.
  const bytes = slotCount * 4;
  const remainder = bytes % 8;
  return remainder === 0 ? bytes : bytes + (8 - remainder);
}

export function createArmv7Backend(target: AsmTarget): ArchBackend {
  if (target.format !== "elf") {
    throw new Error("armv7 backend: apenas formato elf (android/linux)");
  }

  const globalSymbol = (symbol: string): string => symbol;
  const isExportedSharedSymbol = (symbol: string): boolean =>
    isExportedSharedSymbolByPolicy(symbol, false);
  let pcRelCounter = 0;

  const emitMovImm32 = (lines: string[], dst: string, value: number): void => {
    // movw/movt cobrem qualquer imediato de 32 bits.
    const v = value | 0;
    const lo = v & 0xffff;
    const hi = (v >>> 16) & 0xffff;
    lines.push(`movw ${dst}, #${lo}`);
    if (hi !== 0) lines.push(`movt ${dst}, #${hi}`);
  };

  const isDataProcessingImmediate = (value: number): boolean => {
    const unsigned = value >>> 0;
    for (let rotation = 0; rotation < 32; rotation += 2) {
      const rotated =
        ((unsigned << rotation) | (unsigned >>> ((32 - rotation) % 32))) >>> 0;
      if ((rotated & ~0xff) === 0) return true;
    }
    return false;
  };

  const emitSpAdjust = (
    lines: string[],
    op: "add" | "sub",
    bytes: number,
  ): void => {
    if (bytes <= 0) return;
    if (isDataProcessingImmediate(bytes)) {
      lines.push(`${op} sp, sp, #${bytes}`);
      return;
    }
    emitMovImm32(lines, SCRATCH, bytes);
    lines.push(`${op} sp, sp, ${SCRATCH}`);
  };

  // A nearby word holds the full signed PC-relative offset. Unlike the
  // movw/movt PREL expressions, its relocation is not limited to a 16-bit span.
  // ARM reads PC as the add instruction's address + 8; the branch skips data.
  // Only the destination is modified, and none of these instructions set flags.
  const emitAddress = (lines: string[], reg: string, symbol: string): void => {
    const sym = globalSymbol(symbol);
    const anchor = `.LPC_a7_${pcRelCounter++}`;
    const literal = `${anchor}_offset`;
    const end = `${anchor}_end`;
    lines.push(`ldr ${reg}, ${literal}`);
    lines.push(`${anchor}:`);
    lines.push(`add ${reg}, pc, ${reg}`);
    lines.push(`b ${end}`);
    lines.push(`${literal}:`);
    lines.push(`.word ${sym}-(${anchor}+8)`);
    lines.push(`${end}:`);
  };

  const backend: ArchBackend = {
    varRegSpill: true,
    softFloatAbi: true,
    numberHelpersNormalizeInPlace: true,
    wordSize: 4,
    slotSize: 8,
    argRegs: ARG_REGS,
    floatArgRegs: FLOAT_ARG_REGS,
    tempRegs: TEMP_REGS,
    allocableRegs: ALLOCABLE_REGS,
    callerSavedRegs: CALLER_SAVED_REGS,
    calleeSavedRegs: CALLEE_SAVED_REGS,
    returnReg: "r0",
    floatReturnReg: "d0",
    frameReg: "r11",
    stackReg: "sp",

    argFallback(_index: number): string {
      return todo("argFallback (args na stack, AAPCS32)");
    },

    entryWrapper(): string {
      const lines = [
        ".syntax unified",
        ".arch armv7-a",
        ".arch_extension idiv",
        ".fpu vfpv4",
        ".arm",
        ".text",
      ];
      // Executavel armv7 e HOSPEDADO: a bionic fornece o `_start` do crt e chama
      // `main`, e com isso vem malloc/strcmp/memcpy/setjmp/clock_gettime de graca —
      // o mesmo contrato que o alvo darwin ja tem via -lSystem. O `_start` proprio e
      // o stub de malloc da fase 1 (que existiam para o modelo `-nostdlib -static`)
      // colidiriam com os simbolos reais da libc.
      if (target.artifactMode === "shared") {
        // Biblioteca compartilhada: um construtor em .init_array roda o `main` (a
        // inicializacao de modulo do TS: globais, tabelas, registro do bridge) no
        // dlopen, ANTES de o host chamar qualquer `ntui_*`. Sem isso o `.so` carrega
        // e so quebra no primeiro acesso a estado global. Espelha arm64.ts.
        return [
          ".syntax unified",
          ".arch armv7-a",
          ".arch_extension idiv",
          ".fpu vfpv4",
          ".arm",
          '.section .init_array,"aw"',
          ".p2align 2",
          ".word __ntsc_shared_ctor",
          "",
          ".text",
          "__ntsc_shared_ctor:",
          "  push {r11, lr}",
          "  mov r11, sp",
          "  bl main",
          "  pop {r11, lr}",
          "  bx lr",
          "",
          ".globl main",
          ".type main, %function",
          "main:",
        ].join("\n") + "\n";
      }
      // Contrato do entryWrapper: termina emitindo o label do main (o corpo
      // top-level do programa e emitido logo apos este preambulo).
      lines.push(".globl main", ".type main, %function", "main:");
      return lines.join("\n") + "\n";
    },

    enterFrame(lines: string[], localBytes: number): void {
      // Salva TODOS os callee-saved (r4-r11) + lr. Antes so `{r11, lr}` era salvo, o
      // que basta num executavel autocontido mas VIOLA o AAPCS32 assim que quem chama
      // e a bionic ou o JNI — e o caso do `.so`. 9 palavras = 36 bytes, entao o `sub
      // sp, #4` recoloca sp no alinhamento de 8 que o ABI exige.
      // Consequencia: argumentos que vieram pela pilha ficam em [r11, #40]
      // (ver loadIncomingStackArg).
      lines.push("push {r4, r5, r6, r7, r8, r9, r10, r11, lr}");
      lines.push("sub sp, sp, #4");
      lines.push("mov r11, sp");
      if (localBytes > 0) {
        const aligned = localBytes % 8 === 0 ? localBytes : localBytes + (8 - (localBytes % 8));
        emitSpAdjust(lines, "sub", aligned);
      }
    },

    leaveFrame(lines: string[]): void {
      lines.push("mov sp, r11");
      lines.push("add sp, sp, #4");
      lines.push("pop {r4, r5, r6, r7, r8, r9, r10, r11, lr}");
    },

    emitGlobalFunction(lines: string[], symbol: string): void {
      const sym = globalSymbol(symbol);
      lines.push(`.globl ${sym}`);
      // ELF hospedado (exe E .so): toda funcao TS que NAO e superficie JNI/ntui_*
      // fica `.hidden`. Sem isso o linker exporta o simbolo no .dynsym e ele
      // INTERPOE a libc — `signal()` do ts-native-ui foi chamado pela propria
      // bionic no boot (antes do `main`), com `(int, handler)` como argumentos, e
      // o crash aparecia como "global lida como 0 em __ntui_createSignalBox".
      // Espelha emitSymbolHeader de arm64.ts (que ja esconde no .so); aqui vale
      // tambem para o executavel, que no arm64 e Mach-O e nao tem o problema.
      if (!isExportedSharedSymbol(sym)) lines.push(`.hidden ${sym}`);
      lines.push(`.type ${sym}, %function`);
      lines.push(`${sym}:`);
    },

    emitRuntimeArrayIndexHelper(lines: string[]): void {
      const L = (name: string): string => `.L_ntsc_array_index_${name}`;
      lines.push(".text");
      lines.push(".p2align 2");
      backend.emitGlobalFunction(lines, "ntsc_value_to_array_index");
      lines.push("and r1, r0, #7");
      lines.push("cmp r1, #1");
      lines.push(`bne ${L("number")}`);
      lines.push("asr r0, r0, #3");
      lines.push("cmp r0, #0");
      lines.push("mvnlt r0, #0");
      lines.push("bx lr");
      lines.push(`${L("number")}:`);
      lines.push("push {r4, lr}");
      // ntsc_value_to_double: r0 = Value -> d0 (internal convention of the number helpers).
      lines.push("bl ntsc_value_to_double");
      lines.push("vcvt.s32.f64 s2, d0");
      lines.push("vmov r0, s2");
      lines.push("cmp r0, #0");
      lines.push(`blt ${L("none")}`);
      lines.push("vcvt.f64.s32 d1, s2");
      lines.push("vcmp.f64 d0, d1");
      lines.push("vmrs APSR_nzcv, fpscr");
      lines.push(`bne ${L("none")}`);
      lines.push("pop {r4, pc}");
      lines.push(`${L("none")}:`);
      lines.push("mvn r0, #0");
      lines.push("pop {r4, pc}");
    },

    emitRuntimeApplyCall(lines: string[], layout: ApplyCallLayout): void {
      // r0 code, r1 env, r2 this, r3 array. r4-r7 keep code/env/array/count
      // across the call; r9 keeps the outgoing byte size until the call.
      const regLimit = ARG_REGS.length - 1;
      const L = (name: string): string => `.L_ntsc_apply_${name}`;
      lines.push(".text");
      lines.push(".p2align 2");
      backend.emitGlobalFunction(lines, "ntsc_apply_call");
      lines.push("push {r4, r5, r6, r7, r8, r9, r11, lr}");
      lines.push("mov r11, sp");
      lines.push("mov r4, r0");
      lines.push("mov r5, r1");
      lines.push("mov r6, r3");
      lines.push(`ldr r7, [r3, #${layout.sizeOffset}]`);
      lines.push("sub sp, sp, #8");
      lines.push("str r2, [sp]");
      lines.push("lsl r8, r7, #3");
      lines.push(`add r8, r8, #${layout.intTag}`);
      lines.push("str r8, [sp, #4]");
      emitMovImm32(lines, "r8", layout.minArgCount);
      lines.push("cmp r7, r8");
      lines.push("movgt r8, r7");
      lines.push(`subs r8, r8, #${regLimit}`);
      lines.push("movlt r8, #0");
      lines.push("lsl r9, r8, #2");
      lines.push("add r9, r9, #7");
      lines.push("bic r9, r9, #7");
      lines.push("sub sp, sp, r9");
      lines.push(`ldr ${SCRATCH}, [r6, #${layout.dataPtrOffset}]`);
      lines.push("mov r0, #0");
      lines.push(`${L("stack")}:`);
      lines.push("cmp r0, r8");
      lines.push(`bge ${L("regs")}`);
      lines.push(`add r1, r0, #${regLimit}`);
      lines.push(`mov r2, #${layout.undefinedValue}`);
      lines.push("cmp r1, r7");
      lines.push(`bge ${L("stack_store")}`);
      lines.push(`ldr r2, [${SCRATCH}, r1, lsl #2]`);
      lines.push(`${L("stack_store")}:`);
      lines.push("str r2, [sp, r0, lsl #2]");
      lines.push("add r0, r0, #1");
      lines.push(`b ${L("stack")}`);
      lines.push(`${L("regs")}:`);
      for (let index = 0; index < regLimit; index++) {
        const reg = ARG_REGS[index + 1]!;
        lines.push(`mov ${reg}, #${layout.undefinedValue}`);
        lines.push(`cmp r7, #${index}`);
        lines.push(`ble ${L(`reg_${index}`)}`);
        lines.push(`ldr ${reg}, [${SCRATCH}, #${index * 4}]`);
        lines.push(`${L(`reg_${index}`)}:`);
      }
      lines.push(`add ${SCRATCH}, sp, r9`);
      lines.push(`vmov s15, ${SCRATCH}`);
      lines.push("mov r0, r5");
      lines.push("blx r4");
      lines.push("mov sp, r11");
      lines.push("pop {r4, r5, r6, r7, r8, r9, r11, lr}");
      lines.push("bx lr");
    },

    emitRuntimeStrcat(lines: string[]): void {
      // Espelho do arm64 (arch/arm64.ts, emitRuntimeStrcat) no layout compat:
      // header 0/8/16/24, slot0 (length taggeada) em +32, slot1 (dataPtr) em +40,
      // objeto de string = 48 bytes. size (+24) e o comprimento em BYTES, cru.
      //
      // O simbolo tem de se chamar `ntsc_strcat` sem underscore: e assim que o
      // emitter o chama (expr.ts) e o backend armv7 nao prefixa nomes. Definir
      // `_ntsc_strcat` (copiado do x86_64, que prefixa) dava undefined symbol no
      // link de qualquer programa com concatenacao.
      lines.push(".text");
      lines.push(".globl ntsc_strcat");
      lines.push(".type ntsc_strcat, %function");
      lines.push("ntsc_strcat:");
      // Fast path: lado vazio devolve o OUTRO operando (strings imutaveis).
      // Espelho do arm64 — ver arch/arm64.ts, emitRuntimeStrcat.
      lines.push("ldr r2, [r0, #24]");
      lines.push("cmp r2, #0");
      lines.push("moveq r0, r1");
      lines.push("bxeq lr");
      lines.push("ldr r2, [r1, #24]");
      lines.push("cmp r2, #0");
      lines.push("bxeq lr");
      lines.push("push {r4, r5, r6, r7, r8, r9, lr}"); // 7 regs = 28 -> +4 de pad abaixo
      lines.push("sub sp, sp, #4"); // sp 8-alinhado (AAPCS32) antes de chamar alloc/memcpy
      lines.push("mov r4, r0"); // string esquerda
      lines.push("mov r5, r1"); // string direita
      lines.push("ldr r6, [r4, #24]"); // len esquerda (bytes)
      lines.push("ldr r7, [r5, #24]"); // len direita
      lines.push("add r6, r6, r7");
      lines.push("add r6, r6, #1"); // + terminador
      lines.push("mov r0, r6");
      lines.push("bl ntsc_alloc_raw");
      lines.push("mov r8, r0"); // buffer novo
      lines.push("mov r0, r8");
      lines.push("ldr r1, [r4, #40]");
      lines.push("ldr r2, [r4, #24]");
      lines.push("bl memcpy");
      lines.push("add r0, r8, r6");
      lines.push("sub r0, r0, r7");
      lines.push("sub r0, r0, #1");
      lines.push("ldr r1, [r5, #40]");
      lines.push("mov r2, r7");
      lines.push("bl memcpy");
      lines.push("add r0, r8, r6");
      lines.push("sub r0, r0, #1");
      lines.push("mov r1, #0");
      lines.push("strb r1, [r0]");
      lines.push("mov r0, #48"); // objeto String
      lines.push("bl ntsc_alloc_heap");
      lines.push("mov r7, r0");
      lines.push("mov r0, #5"); // HeapKind.String
      lines.push("str r0, [r7]");
      lines.push("mov r0, #0");
      lines.push("str r0, [r7, #8]"); // flags
      lines.push("str r0, [r7, #16]"); // shape
      lines.push("sub r6, r6, #1"); // len sem o terminador
      lines.push("str r6, [r7, #24]"); // size (cru)
      lines.push("lsl r0, r6, #3");
      lines.push("add r0, r0, #1"); // length taggeada
      lines.push("str r0, [r7, #32]");
      lines.push("str r8, [r7, #40]"); // dataPtr
      lines.push("mov r0, r7");
      lines.push("add sp, sp, #4");
      lines.push("pop {r4, r5, r6, r7, r8, r9, lr}");
      lines.push("bx lr");
    },

    emitRuntimeStrslice(lines: string[]): void {
      // ntsc_strslice(r0=str, r1=startRaw, r2=lenRaw>0) -> String em r0.
      // Espelho do arm64 no layout compat (ver arch/arm64.ts, emitRuntimeStrslice).
      lines.push(".text");
      lines.push(".globl ntsc_strslice");
      lines.push(".type ntsc_strslice, %function");
      lines.push("ntsc_strslice:");
      lines.push("push {r4, r5, r6, lr}"); // 16 bytes: sp continua 8-alinhado
      lines.push("mov r4, r0"); // str
      lines.push("mov r5, r1"); // startRaw
      lines.push("mov r6, r2"); // lenRaw
      lines.push("add r0, r6, #1");
      lines.push("bl ntsc_alloc_raw");
      lines.push("ldr r1, [r4, #40]"); // dataPtr da string
      lines.push("add r1, r1, r5"); // origem = dataPtr + start
      lines.push("mov r4, r0"); // r4 = buffer novo (str nao e mais necessaria)
      lines.push("mov r2, r6");
      lines.push("bl memcpy"); // r0 ja e o buffer
      lines.push("add r0, r4, r6");
      lines.push("mov r1, #0");
      lines.push("strb r1, [r0]"); // terminador
      lines.push("mov r0, #48");
      lines.push("bl ntsc_alloc_heap");
      lines.push("mov r1, #5"); // HeapKind.String
      lines.push("str r1, [r0, #0]");
      lines.push("mov r1, #0");
      lines.push("str r1, [r0, #8]");
      lines.push("str r1, [r0, #16]");
      lines.push("str r6, [r0, #24]"); // size em bytes, cru
      lines.push("lsl r1, r6, #3");
      lines.push("add r1, r1, #1");
      lines.push("str r1, [r0, #32]"); // length taggeada
      lines.push("str r4, [r0, #40]"); // dataPtr
      lines.push("pop {r4, r5, r6, lr}");
      lines.push("bx lr");
      // ntsc_string_from_bytes(r0=address, r1=lenRaw>=0) -> String com copia dos bytes.
      lines.push(".globl ntsc_string_from_bytes");
      lines.push(".type ntsc_string_from_bytes, %function");
      lines.push("ntsc_string_from_bytes:");
      lines.push("push {r4, r5, r6, lr}");
      lines.push("mov r5, r0"); // origem
      lines.push("mov r6, r1"); // lenRaw
      lines.push("add r0, r6, #1");
      lines.push("bl ntsc_alloc_raw");
      lines.push("mov r4, r0");
      lines.push("movs r1, r5");
      lines.push("beq .L_ntsc_string_from_bytes_room");
      lines.push("mov r2, r6");
      lines.push("bl memcpy");
      lines.push(".L_ntsc_string_from_bytes_room:");
      lines.push("add r0, r4, r6");
      lines.push("mov r1, #0");
      lines.push("strb r1, [r0]");
      lines.push("mov r0, #48");
      lines.push("bl ntsc_alloc_heap");
      lines.push("mov r1, #5");
      lines.push("str r1, [r0, #0]");
      lines.push("mov r1, #0");
      lines.push("str r1, [r0, #8]");
      lines.push("str r1, [r0, #16]");
      lines.push("str r6, [r0, #24]");
      lines.push("lsl r1, r6, #3");
      lines.push("add r1, r1, #1");
      lines.push("str r1, [r0, #32]");
      lines.push("str r4, [r0, #40]");
      lines.push("pop {r4, r5, r6, lr}");
      lines.push("bx lr");
    },

    emitRuntimeCryptoHelpers(lines: string[]): void {
      // No ARMv7 kernels yet (AArch32 crypto extensions exist only on ARMv8
      // cores): detection says "absent" and every kernel traps.
      lines.push(".text", ".p2align 2");
      for (const name of ["ntsc_crypto_has_aes", "ntsc_crypto_has_sha256"]) lines.push(`${name}:`, "mov r0, #0", "bx lr");
      for (const name of ["ntsc_crypto_aes128_expand_key", "ntsc_crypto_aes128_encrypt", "ntsc_crypto_aes128_ctr",
        "ntsc_crypto_ghash", "ntsc_crypto_sha256_blocks"]) lines.push(`${name}:`, "udf #0");
    },
    emitRuntimeNumberHelpers(lines: string[]): void {
      // Lane inteiro taggeado + lane f64 (VFPv4, softfp nas chamadas a bionic).
      // Espelho do arm64 no layout compat; ver armv7-number-helpers.ts.
      emitArmv7NumberHelpers(lines, target);
    },

    emitRuntimePerformanceHelpers(lines: string[]): void {
      // Emissor VAZIO deixava os simbolos indefinidos e reprovava o LINK de qualquer
      // programa que tocasse em performance. Trap nomeado falha no ponto certo.
      for (const sym of [
        "ntsc_perf_clock_ns",
        "ntsc_perf_ensure_origin",
        "ntsc_perf_now_runtime",
        "ntsc_perf_time_origin_runtime",
      ]) {
        lines.push(`.globl ${sym}`);
        lines.push(`${sym}:`);
        lines.push("udf #5 @ armv7: performance depende da lane f64 (fase seguinte)");
      }
    },

    emitRuntimePerformanceNowHelper(lines: string[]): void {
      for (const sym of ["ntsc_perf_now_runtime", "ntsc_perf_ensure_origin", "ntsc_perf_clock_ns"]) {
        lines.push(`.globl ${sym}`);
        lines.push(`${sym}:`);
        lines.push("udf #5 @ armv7: performance depende da lane f64 (fase seguinte)");
      }
    },

    movImm(lines: string[], dst: string, value: number): void {
      emitMovImm32(lines, dst, value);
    },

    mov(lines: string[], dst: string, src: string): void {
      if (dst !== src) lines.push(`mov ${dst}, ${src}`);
    },

    add(lines, dst, a, b) {
      lines.push(`add ${dst}, ${a}, ${b}`);
    },
    addImm(lines, dst, src, value, nextTemp) {
      if (value >= 0 && value <= 255) {
        lines.push(`add ${dst}, ${src}, #${value}`);
      } else if (value < 0 && -value <= 255) {
        lines.push(`sub ${dst}, ${src}, #${-value}`);
      } else {
        emitMovImm32(lines, SCRATCH, value);
        lines.push(`add ${dst}, ${src}, ${SCRATCH}`);
      }
    },
    sub(lines, dst, a, b) {
      lines.push(`sub ${dst}, ${a}, ${b}`);
    },
    mul(lines, dst, a, b) {
      lines.push(`mul ${dst}, ${a}, ${b}`);
    },
    div(lines, dst, a, b) {
      lines.push(`sdiv ${dst}, ${a}, ${b}`); // Cortex-A7 tem idiv
    },
    mod(lines, dst, a, b, _nextTemp) {
      lines.push(`sdiv ${SCRATCH}, ${a}, ${b}`);
      lines.push(`mls ${dst}, ${SCRATCH}, ${b}, ${a}`);
    },
    toInt32(lines, dst, src) {
      if (dst !== src) lines.push(`mov ${dst}, ${src}`); // ja e 32-bit
    },
    toUint32(lines, dst, src) {
      if (dst !== src) lines.push(`mov ${dst}, ${src}`);
    },
    and(lines, dst, a, b) {
      lines.push(`and ${dst}, ${a}, ${b}`);
    },
    andImm(lines, dst, src, value, nextTemp) {
      if (value >= 0 && value <= 255) {
        lines.push(`and ${dst}, ${src}, #${value}`);
      } else {
        emitMovImm32(lines, SCRATCH, value);
        lines.push(`and ${dst}, ${src}, ${SCRATCH}`);
      }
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
    xorImm(lines, dst, a, value, nextTemp) {
      if (value >= 0 && value <= 255) {
        lines.push(`eor ${dst}, ${a}, #${value}`);
      } else {
        emitMovImm32(lines, SCRATCH, value);
        lines.push(`eor ${dst}, ${a}, ${SCRATCH}`);
      }
    },
    cmp(lines, dst, a, b, op) {
      const cc = CMP_MAP[op];
      if (!cc) todo(`cmp op '${op}'`);
      lines.push(`cmp ${a}, ${b}`);
      lines.push(`mov ${dst}, #0`);
      lines.push(`mov${cc} ${dst}, #1`);
    },
    branchCmp(lines, a, b, op, label) {
      const cc = CMP_MAP[op];
      if (!cc) todo(`branchCmp op '${op}'`);
      lines.push(`cmp ${a}, ${b}`);
      lines.push(`b${cc} ${label}`);
    },
    ret(lines) {
      lines.push("bx lr");
    },
    retValue(lines, reg) {
      if (reg !== "r0") lines.push(`mov r0, ${reg}`);
      lines.push("bx lr");
    },

    writeStdout(lines, bufLabel, len) {
      lines.push("push {r7, lr}");
      lines.push("mov r0, #1");
      emitAddress(lines, "r1", bufLabel);
      emitMovImm32(lines, "r2", len);
      lines.push("mov r7, #4"); // write
      lines.push("svc #0");
      lines.push("pop {r7, lr}");
    },

    writeStdoutNumber(lines, reg, _nextTemp, labelId, stream) {
      // itoa decimal + write(1,...), com ZERO temps do pool. A versao anterior pedia
      // 5 (val, q, ten, buf, neg) de um pool que em ARM32 tem 4: o 5o voltava a ser o
      // 1o e `mov neg, #0` zerava o valor — TODO numero saia como "0" no device.
      // Aqui todos os registradores usados sao salvos na propria pilha (8 = 32 bytes,
      // mantendo sp alinhado a 8 como o AAPCS32 exige).
      const loop = `.L_a7_itoa_${labelId}`;
      const nosign = `.L_a7_itoa_ns_${labelId}`;
      lines.push("push {r0, r1, r2, r3, r4, r7, r12, lr}");
      lines.push(`mov r0, ${reg}`); // val (a push acima nao altera ${reg})
      lines.push("sub sp, sp, #16");
      lines.push("add r1, sp, #16"); // fim do buffer
      lines.push("mov r2, #0"); // negativo?
      lines.push("cmp r0, #0");
      lines.push("movlt r2, #1");
      lines.push("rsblt r0, r0, #0");
      lines.push("mov r3, #10");
      lines.push(`${loop}:`);
      lines.push("udiv r4, r0, r3");
      lines.push("mls r0, r4, r3, r0");
      lines.push("add r0, r0, #48");
      lines.push("sub r1, r1, #1");
      lines.push("strb r0, [r1]");
      lines.push("movs r0, r4");
      lines.push(`bne ${loop}`);
      lines.push("cmp r2, #0");
      lines.push(`beq ${nosign}`);
      lines.push("sub r1, r1, #1");
      lines.push("mov r0, #45"); // '-'
      lines.push("strb r0, [r1]");
      lines.push(`${nosign}:`);
      lines.push("add r2, sp, #16");
      lines.push("sub r2, r2, r1"); // len
      lines.push(`mov r0, #${stream}`);
      lines.push("mov r7, #4"); // write
      lines.push("svc #0");
      lines.push("add sp, sp, #16");
      lines.push("pop {r0, r1, r2, r3, r4, r7, r12, lr}");
    },

    loadMem(lines, dst, label, _nextTemp) {
      emitAddress(lines, dst, label);
      lines.push(`ldr ${dst}, [${dst}]`);
    },
    storeMem(lines, label, src, _nextTemp) {
      emitAddress(lines, SCRATCH, label);
      lines.push(`str ${src}, [${SCRATCH}]`);
    },
    jumpIfZeroNear(lines, reg, label) {
      lines.push(`cmp ${reg}, #0`, `beq ${label}`);
    },
    jumpIfNonZero(lines, reg, label) {
      lines.push(`cmp ${reg}, #0`);
      lines.push(`bne ${label}`);
    },
    jump(lines, label) {
      lines.push(`b ${label}`);
    },
    emitLabel(lines, label) {
      lines.push(`${label}:`);
    },
    call(lines, symbol) {
      lines.push(`bl ${globalSymbol(symbol)}`);
    },

    writeStdoutFromPtr(lines, ptrReg, _nextTemp, labelId, stream) {
      // strlen + write(1, ptr, len) sem NENHUM temp do pool. Pedir dois temps aqui
      // era um SIGSEGV latente: com 4 slots o pool devolvia o proprio ptrReg como
      // `len`, o `mov len, #0` apagava o ponteiro e o ldrb derefava 0x0. ptrReg vem
      // sempre do pool/var (r4-r10, r12), nunca de r0-r3, entao os scratch salvos
      // abaixo nao podem colidir com ele.
      const loop = `.L_a7_strlen_${labelId}`;
      const done = `.L_a7_strlen_done_${labelId}`;
      lines.push("push {r0, r1, r2, r3, r7, lr}");
      lines.push(`mov r3, ${ptrReg}`); // base
      lines.push("mov r2, #0"); // len
      lines.push(`${loop}:`);
      lines.push("ldrb r1, [r3, r2]");
      lines.push("cmp r1, #0");
      lines.push(`beq ${done}`);
      lines.push("add r2, r2, #1");
      lines.push(`b ${loop}`);
      lines.push(`${done}:`);
      lines.push("mov r1, r3");
      lines.push(`mov r0, #${stream}`);
      lines.push("mov r7, #4"); // write
      lines.push("svc #0");
      lines.push("pop {r0, r1, r2, r3, r7, lr}");
    },

    loadFromReg(lines, dst, baseReg, offset, nextTemp) {
      // Value de 32 bits: 'word' do alvo = 4 bytes.
      if (offset >= -4095 && offset <= 4095) {
        lines.push(`ldr ${dst}, [${baseReg}, #${offset}]`);
      } else {
        emitMovImm32(lines, SCRATCH, offset);
        lines.push(`ldr ${dst}, [${baseReg}, ${SCRATCH}]`);
      }
    },
    storeToReg(lines, baseReg, offset, src, nextTemp) {
      if (offset >= -4095 && offset <= 4095) {
        lines.push(`str ${src}, [${baseReg}, #${offset}]`);
      } else {
        emitMovImm32(lines, SCRATCH, offset);
        lines.push(`str ${src}, [${baseReg}, ${SCRATCH}]`);
      }
    },
    loadFromRegSized(lines, dst, baseReg, offset, bytes, signed, nextTemp) {
      const encodable = offset >= -255 && offset <= 4095;
      let base = baseReg;
      if (!encodable) {
        emitMovImm32(lines, SCRATCH, offset);
        lines.push(`add ${SCRATCH}, ${baseReg}, ${SCRATCH}`);
        base = SCRATCH;
        offset = 0;
      }
      if (bytes === 1) {
        lines.push(`${signed ? "ldrsb" : "ldrb"} ${dst}, [${base}, #${offset}]`);
      } else if (bytes === 2) {
        lines.push(`${signed ? "ldrsh" : "ldrh"} ${dst}, [${base}, #${offset}]`);
      } else if (bytes === 4) {
        lines.push(`ldr ${dst}, [${base}, #${offset}]`);
      } else {
        // Lane de 8 bytes no layout compat: o Value cabe em 32 bits e a memoria e
        // little-endian, entao a palavra BAIXA e o valor. A alta e descartada — quem
        // precisa de 64 bits de verdade (f64, i64/jlong) passa por box no heap.
        lines.push(`ldr ${dst}, [${base}, #${offset}]`);
      }
    },
    storeToRegSized(lines, baseReg, offset, src, bytes, nextTemp) {
      const encodable = offset >= -255 && offset <= 4095;
      let base = baseReg;
      if (!encodable) {
        emitMovImm32(lines, SCRATCH, offset);
        lines.push(`add ${SCRATCH}, ${baseReg}, ${SCRATCH}`);
        base = SCRATCH;
        offset = 0;
      }
      if (bytes === 1) {
        lines.push(`strb ${src}, [${base}, #${offset}]`);
      } else if (bytes === 2) {
        lines.push(`strh ${src}, [${base}, #${offset}]`);
      } else if (bytes === 4) {
        lines.push(`str ${src}, [${base}, #${offset}]`);
      } else {
        // Escreve o valor de 32 bits na palavra baixa e ZERA a alta, para que uma
        // leitura de 8 bytes feita por outro caminho nao veja lixo do slot anterior.
        lines.push(`str ${src}, [${base}, #${offset}]`);
        lines.push(`mov ${SCRATCH}, #0`);
        lines.push(`str ${SCRATCH}, [${base}, #${offset + 4}]`);
      }
    },
    loadGlobalAddress(lines, dst, label) {
      emitAddress(lines, dst, label);
    },
    callReg(lines, reg) {
      lines.push(`blx ${reg}`);
    },

    reserveOutgoingStackArgs(lines, slotCount, _nextTemp) {
      const bytes = alignedOutgoingStackBytes(slotCount);
      emitSpAdjust(lines, "sub", bytes);
    },
    releaseOutgoingStackArgs(lines, slotCount, _nextTemp) {
      const bytes = alignedOutgoingStackBytes(slotCount);
      emitSpAdjust(lines, "add", bytes);
    },
    storeOutgoingStackArg(lines, index, src, _nextTemp) {
      lines.push(`str ${src}, [sp, #${index * 4}]`);
    },
    storeOutgoingFloatStackArg(lines, index, baseReg, offset, bits, _nextTemp) {
      // AAPCS32 base (softfp): argumento de ponto flutuante que transborda vai para a
      // pilha em palavras de 4, como qualquer outro. Transita por SCRATCH (r12), que
      // e caller-saved e nao pertence ao pool.
      if (bits === 32) {
        lines.push(`ldr ${SCRATCH}, [${baseReg}, #${offset}]`);
        lines.push(`str ${SCRATCH}, [sp, #${index * 4}]`);
        return;
      }
      lines.push(`ldr ${SCRATCH}, [${baseReg}, #${offset}]`);
      lines.push(`str ${SCRATCH}, [sp, #${index * 4}]`);
      lines.push(`ldr ${SCRATCH}, [${baseReg}, #${offset + 4}]`);
      lines.push(`str ${SCRATCH}, [sp, #${index * 4 + 4}]`);
    },
    loadIncomingStackArgDyn(lines, dst, indexReg, _nextTemp) {
      // Same base as loadIncomingStackArg: [r11, #40], 4-byte stride.
      lines.push(`add ${dst}, r11, ${indexReg}, lsl #2`);
      lines.push(`ldr ${dst}, [${dst}, #40]`);
    },
    // Call info: an 8-byte block (two words) above the outgoing arguments. Its
    // address travels in s15: r12 (ip) is rewritten by PLT veneers and r0-r3
    // carry arguments, while no TS call path or prologue uses the VFP bank.
    reserveCallInfo(lines) {
      lines.push("sub sp, sp, #8");
    },
    storeCallInfo(lines, slot, src) {
      lines.push(`str ${src}, [sp, #${slot * 4}]`);
    },
    bindCallInfo(lines, outgoingSlotCount) {
      const bytes = alignedOutgoingStackBytes(outgoingSlotCount);
      if (bytes <= 255) {
        lines.push(`add ${SCRATCH}, sp, #${bytes}`);
      } else {
        emitMovImm32(lines, SCRATCH, bytes);
        lines.push(`add ${SCRATCH}, sp, ${SCRATCH}`);
      }
      lines.push(`vmov s15, ${SCRATCH}`);
    },
    releaseCallInfo(lines) {
      lines.push("add sp, sp, #8");
    },
    stashCallInfo(lines, thisOffset, argcOffset, nextTemp) {
      // r4/r5 were saved by the prologue and nothing uses them yet.
      lines.push(`vmov ${SCRATCH}, s15`);
      lines.push(`ldr r4, [${SCRATCH}]`);
      lines.push(`ldr r5, [${SCRATCH}, #4]`);
      backend.storeToReg(lines, "r11", -thisOffset, "r4", nextTemp);
      backend.storeToReg(lines, "r11", -argcOffset, "r5", nextTemp);
    },
    loadIncomingStackArg(lines, dst, index, _nextTemp) {
      // Prologo do armv7 salva r4-r11+lr (36 bytes) + 4 de padding = 40, e so entao
      // faz `mov r11, sp` — logo o primeiro argumento vindo pela pilha esta em
      // [r11, #40], com passo de 4 (o mesmo que storeOutgoingStackArg usa do outro
      // lado da chamada).
      const offset = 40 + index * 4;
      if (offset <= 4095) {
        lines.push(`ldr ${dst}, [r11, #${offset}]`);
        return;
      }
      emitMovImm32(lines, SCRATCH, offset);
      lines.push(`ldr ${dst}, [r11, ${SCRATCH}]`);
    },
    storeFloatReturn(lines, baseReg, offset, bits, _nextTemp) {
      // Retorno FP interno vive em d0 (VFPv4). Chamadas FFI para a bionic usam softfp
      // — a marshalizacao para registrador core e da camada de FFI (fase seguinte).
      if (bits === 32) {
        lines.push("vcvt.f32.f64 s0, d0");
        lines.push(`vstr s0, [${baseReg}, #${offset}]`);
        return;
      }
      lines.push(`vstr d0, [${baseReg}, #${offset}]`);
    },
    loadFloatArg(lines, index, baseReg, offset, bits, _nextTemp) {
      const reg = FLOAT_ARG_REGS[index];
      if (!reg) throw new Error(`[asm:armv7] float arg index fora do intervalo: ${index}`);
      if (bits === 32) {
        lines.push(`vldr s${index * 2}, [${baseReg}, #${offset}]`);
        return;
      }
      lines.push(`vldr ${reg}, [${baseReg}, #${offset}]`);
    },
    storeFloatArg(lines, index, baseReg, offset, bits, _nextTemp) {
      const reg = FLOAT_ARG_REGS[index];
      if (!reg) throw new Error(`[asm:armv7] float arg index fora do intervalo: ${index}`);
      if (bits === 32) {
        lines.push(`vstr s${index * 2}, [${baseReg}, #${offset}]`);
        return;
      }
      lines.push(`vstr ${reg}, [${baseReg}, #${offset}]`);
    },
    promoteFloatReturnF32ToF64(lines) {
      lines.push("vcvt.f64.f32 d0, s0");
    },
    moveFloatReturnFromCore(lines, bits) {
      // softfp: a bionic devolve f32 em r0 e f64 em r0:r1 (low word em r0).
      if (bits === 32) {
        lines.push("vmov s0, r0");
        lines.push("vcvt.f64.f32 d0, s0");
        return;
      }
      lines.push("vmov d0, r0, r1");
    },
  };

  return backend;
}
