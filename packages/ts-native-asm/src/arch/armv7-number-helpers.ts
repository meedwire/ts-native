/**
 * Helpers de numero do backend armv7 — lane inteiro taggeado + lane f64 (VFPv4).
 *
 * Espelho de arch/arm64.ts (emitRuntimeNumberHelpers), no layout compat do armv7
 * (slotSize 8: header 0/8/16/24, payload em +32). Convencoes deste arquivo:
 *
 * - Value em r0/r1 (palavra de 32 bits, tag nos 3 bits baixos). Double vai em d0/d1.
 * - ABI do processo e SOFTFP: toda chamada para a bionic (snprintf) passa o double
 *   em PAR de registradores core (r2:r3 aqui), com `vmov r2, r3, d0`.
 * - Helpers internos (value_to_double, from_f64) usam d0 entre si — e convencao
 *   nossa, nao da bionic, entao pode ser VFP.
 * - Clobber de VFP: d0-d7 sao caller-saved no AAPCS; nao salvamos.
 * - NumberObject no layout compat: 40 bytes — kind(0)=6, flags(8), shape(16),
 *   size(24)=8, f64 em +32 (8-alinhado porque ntsc_alloc_heap alinha a 16).
 */
import type { AsmTarget } from "./types.ts";

export function emitArmv7NumberHelpers(lines: string[], target: AsmTarget): void {
  void target;
  const P = (...l: string[]): void => {
    for (const x of l) lines.push(x);
  };

  // ---- constantes f64 (dados; .data para PIC via PC-rel) --------------------
  P(
    ".section .rodata",
    ".p2align 3",
    "L_a7_nan_double:",
    "  .word 0x00000000",
    "  .word 0x7ff80000",
    "L_a7_pos_inf_double:",
    "  .word 0x00000000",
    "  .word 0x7ff00000",
    "L_a7_neg_inf_double:",
    "  .word 0x00000000",
    "  .word 0xfff00000",
    "L_a7_number_fmt:",
    '  .asciz "%.15g"',
    "L_a7_nan_str:",
    '  .asciz "NaN"',
    "L_a7_pos_inf_str:",
    '  .asciz "Infinity"',
    "L_a7_neg_inf_str:",
    '  .asciz "-Infinity"',
    ".text",
  );

  // Endereco PC-relativo (PIC) de um label local.
  const adr = (reg: string, sym: string, id: string): string[] => [
    `movw ${reg}, #:lower16:(${sym}-(.LPC_nh_${id}+8))`,
    `movt ${reg}, #:upper16:(${sym}-(.LPC_nh_${id}+8))`,
    `.LPC_nh_${id}:`,
    `add ${reg}, pc`,
  ];
  let adrId = 0;
  const ADR = (reg: string, sym: string): void => {
    P(...adr(reg, sym, String(adrId++)));
  };

  const fn = (name: string): void => {
    P(`.globl ${name}`, `.type ${name}, %function`, `${name}:`);
  };

  // ===========================================================================
  // ntsc_value_to_double: r0 = Value -> d0 = double
  // int taggeado -> vcvt; boxed NUMBER -> ldr d0 [+32]; NaN/±Inf imediatos;
  // qualquer outro ref/imm -> NaN (como o arm64).
  // ===========================================================================
  fn("ntsc_value_to_double");
  P(
    "and r1, r0, #7",
    "cmp r1, #1",
    "beq .L_a7_v2d_int",
    "cmp r1, #0",
    "beq .L_a7_v2d_ref",
    "cmp r0, #34",
    "beq .L_a7_v2d_nan",
    "cmp r0, #42",
    "beq .L_a7_v2d_pinf",
    "cmp r0, #50",
    "beq .L_a7_v2d_ninf",
    ".L_a7_v2d_nan:",
  );
  ADR("r1", "L_a7_nan_double");
  P("vldr d0, [r1]", "bx lr", ".L_a7_v2d_pinf:");
  ADR("r1", "L_a7_pos_inf_double");
  P("vldr d0, [r1]", "bx lr", ".L_a7_v2d_ninf:");
  ADR("r1", "L_a7_neg_inf_double");
  P(
    "vldr d0, [r1]",
    "bx lr",
    ".L_a7_v2d_int:",
    "asr r1, r0, #3",
    "vmov s0, r1",
    "vcvt.f64.s32 d0, s0",
    "bx lr",
    ".L_a7_v2d_ref:",
    "cmp r0, #0",
    "beq .L_a7_v2d_nan",
    "ldr r1, [r0]",
    "cmp r1, #6",
    "bne .L_a7_v2d_nan",
    "vldr d0, [r0, #32]",
    "bx lr",
  );

  // ===========================================================================
  // ntsc_number_from_f64: d0 -> r0 = Value (int taggeado se integral e cabe em
  // 29 bits; imediatos para NaN/±Inf; senao NumberObject de 40 bytes).
  // ===========================================================================
  fn("ntsc_number_from_f64");
  P(
    "push {r4, lr}",
    "vpush {d0}",
    "vcmp.f64 d0, d0",
    "vmrs APSR_nzcv, FPSCR",
    "bvs .L_a7_f2v_nan",
  );
  ADR("r1", "L_a7_pos_inf_double");
  P("vldr d1, [r1]", "vcmp.f64 d0, d1", "vmrs APSR_nzcv, FPSCR", "beq .L_a7_f2v_pinf");
  ADR("r1", "L_a7_neg_inf_double");
  P(
    "vldr d1, [r1]",
    "vcmp.f64 d0, d1",
    "vmrs APSR_nzcv, FPSCR",
    "beq .L_a7_f2v_ninf",
    // IEEE -0 cannot become the tagged integer +0 during normalization.
    "vmov r1, r2, d0",
    "cmp r1, #0",
    "bne .L_a7_f2v_integral",
    "movw r3, #0",
    "movt r3, #32768",
    "cmp r2, r3",
    "beq .L_a7_f2v_alloc",
    ".L_a7_f2v_integral:",
    // integral? ATENCAO: s2/s3 SAO d1 — converter para d1 destruiria s2. Usa s4
    // (metade de d2) para o int e d1 para o double reconvertido.
    "vcvt.s32.f64 s4, d0",
    "vcvt.f64.s32 d1, s4",
    "vcmp.f64 d0, d1",
    "vmrs APSR_nzcv, FPSCR",
    "bne .L_a7_f2v_alloc",
    "vmov r1, s4",
    // cabe em 29 bits com sinal? (r1<<3)>>3 == r1
    "lsl r2, r1, #3",
    "asr r3, r2, #3",
    "cmp r3, r1",
    "bne .L_a7_f2v_alloc",
    "add r0, r2, #1",
    "vpop {d0}",
    "pop {r4, lr}",
    "bx lr",
    ".L_a7_f2v_alloc:",
    "mov r0, #40",
    "bl ntsc_alloc_heap",
    "mov r1, #6",
    "str r1, [r0]",
    "mov r1, #0",
    "str r1, [r0, #4]",
    "str r1, [r0, #8]",
    "str r1, [r0, #12]",
    "str r1, [r0, #16]",
    "str r1, [r0, #20]",
    "mov r1, #8",
    "str r1, [r0, #24]",
    "mov r1, #0",
    "str r1, [r0, #28]",
    "vpop {d0}",
    "vstr d0, [r0, #32]",
    "pop {r4, lr}",
    "bx lr",
    ".L_a7_f2v_nan:",
    "mov r0, #34",
    "vpop {d0}",
    "pop {r4, lr}",
    "bx lr",
    ".L_a7_f2v_pinf:",
    "mov r0, #42",
    "vpop {d0}",
    "pop {r4, lr}",
    "bx lr",
    ".L_a7_f2v_ninf:",
    "mov r0, #50",
    "vpop {d0}",
    "pop {r4, lr}",
    "bx lr",
  );

  // ntsc_number_from_u32: r0 = palavra crua (u32) -> Value. Cabe em 29 bits ->
  // int taggeado direto; senao via double (exato para 32 bits).
  fn("ntsc_number_from_u32");
  P(
    // Roundtrip COM SINAL (asr): o payload do int taggeado e signed de 29 bits —
    // 0x111111FF passava no teste unsigned, virava tag com bit 31 ligado e lia
    // como negativo (cores RGBA do renderer saiam vermelhas no P2).
    "lsl r1, r0, #3",
    "asr r2, r1, #3",
    "cmp r2, r0",
    "bne .L_a7_fu32_big",
    "add r0, r1, #1",
    "bx lr",
    ".L_a7_fu32_big:",
    "vmov s0, r0",
    "vcvt.f64.u32 d0, s0",
    "b ntsc_number_from_f64",
  );

  // ntsc_number_from_i32: r0 = i32 cru -> Value (29 bits com sinal -> int; senao
  // double com sinal).
  fn("ntsc_number_from_i32");
  P(
    "lsl r1, r0, #3",
    "asr r2, r1, #3",
    "cmp r2, r0",
    "bne .L_a7_fi32_big",
    "add r0, r1, #1",
    "bx lr",
    ".L_a7_fi32_big:",
    "vmov s0, r0",
    "vcvt.f64.s32 d0, s0",
    "b ntsc_number_from_f64",
  );

  // ===========================================================================
  // Aritmetica: fast path int taggeado; senao via double.
  //   add: (a<<3|1)+(b<<3|1)-1 ; overflow de 29 bits -> double
  // ===========================================================================
  const bothInt = (label: string): string[] => [
    "and r2, r0, #7",
    "cmp r2, #1",
    `bne ${label}`,
    "and r2, r1, #7",
    "cmp r2, #1",
    `bne ${label}`,
  ];
  // slow path comum: d0 = to_double(r0), d1 = to_double(r1), depois op, depois from_f64
  const slowBin = (name: string, op: string): void => {
    P(
      `.L_a7_${name}_slow:`,
      "push {r4, r5, r6, lr}",
      "mov r4, r0",
      "mov r5, r1",
      "bl ntsc_value_to_double",
      "vmov.f64 d2, d0",
      "mov r0, r5",
      "bl ntsc_value_to_double",
      "vmov.f64 d1, d0",
      "vmov.f64 d0, d2",
      op,
      "bl ntsc_number_from_f64",
      "pop {r4, r5, r6, lr}",
      "bx lr",
    );
  };

  // ToNumber keeps tagged/boxed Numbers intact and needs no allocation.
  fn("ntsc_number_from_value_runtime");
  P(
    "and r1, r0, #7",
    "cmp r1, #1",
    "beq .L_a7_from_value_done",
    "cmp r1, #0",
    "beq .L_a7_from_value_ref",
    "cmp r0, #10",
    "beq .L_a7_from_value_zero",
    "cmp r0, #18",
    "beq .L_a7_from_value_zero",
    "cmp r0, #26",
    "beq .L_a7_from_value_one",
    "cmp r0, #42",
    "beq .L_a7_from_value_done",
    "cmp r0, #50",
    "beq .L_a7_from_value_done",
    ".L_a7_from_value_nan:",
    "mov r0, #34",
    "bx lr",
    ".L_a7_from_value_zero:",
    "mov r0, #1",
    "bx lr",
    ".L_a7_from_value_one:",
    "mov r0, #9",
    "bx lr",
    ".L_a7_from_value_ref:",
    "cmp r0, #0",
    "beq .L_a7_from_value_nan",
    "ldr r1, [r0]",
    "cmp r1, #6",
    "bne .L_a7_from_value_nan",
    ".L_a7_from_value_done:",
    "bx lr",
  );

  fn("ntsc_number_add_runtime");
  P(...bothInt(".L_a7_add_slow"));
  P(
    // overflow-safe: soma destaggeada e checa se cabe
    "asr r2, r0, #3",
    "asr r3, r1, #3",
    "adds r2, r2, r3",
    "bvs .L_a7_add_slow",
    "lsl r3, r2, #3",
    "asr r12, r3, #3",
    "cmp r12, r2",
    "bne .L_a7_add_slow",
    "add r0, r3, #1",
    "bx lr",
  );
  slowBin("add", "vadd.f64 d0, d0, d1");

  fn("ntsc_number_sub_runtime");
  P(...bothInt(".L_a7_sub_slow"));
  P(
    "asr r2, r0, #3",
    "asr r3, r1, #3",
    "subs r2, r2, r3",
    "bvs .L_a7_sub_slow",
    "lsl r3, r2, #3",
    "asr r12, r3, #3",
    "cmp r12, r2",
    "bne .L_a7_sub_slow",
    "add r0, r3, #1",
    "bx lr",
  );
  slowBin("sub", "vsub.f64 d0, d0, d1");

  fn("ntsc_number_mul_runtime");
  P(...bothInt(".L_a7_mul_slow"));
  P(
    "asr r2, r0, #3",
    "asr r3, r1, #3",
    "smull r12, r2, r2, r3", // r2:r12 = 64-bit; cabe em 29 bits se r2 == sign-ext de (r12<<3>>3)
    "lsl r3, r12, #3",
    "asr r3, r3, #3",
    "cmp r3, r12",
    "bne .L_a7_mul_slow",
    "asr r3, r12, #31",
    "cmp r3, r2",
    "bne .L_a7_mul_slow",
    "lsl r0, r12, #3",
    "add r0, r0, #1",
    "bx lr",
  );
  slowBin("mul", "vmul.f64 d0, d0, d1");

  // div/mod: sempre via double (semantica JS: 7/2 = 3.5; % e fmod).
  fn("ntsc_number_div_runtime");
  P("b .L_a7_div_slow");
  slowBin("div", "vdiv.f64 d0, d0, d1");

  fn("ntsc_number_mod_runtime");
  P(
    ".L_a7_mod_slow:",
    "push {r4, r5, r6, lr}",
    "mov r4, r0",
    "mov r5, r1",
    "bl ntsc_value_to_double",
    "vmov.f64 d2, d0",
    "mov r0, r5",
    "bl ntsc_value_to_double",
    "vmov.f64 d1, d0",
    "vmov.f64 d0, d2",
    // fmod via bionic (softfp: d0 -> r0:r1, d1 -> r2:r3; retorno em r0:r1)
    "vmov r0, r1, d0",
    "vmov r2, r3, d1",
    "bl fmod",
    "vmov d0, r0, r1",
    "bl ntsc_number_from_f64",
    "pop {r4, r5, r6, lr}",
    "bx lr",
  );

  // ===========================================================================
  // Comparacoes: devolvem Value booleano (18/26). Fast path int; senao double.
  // NaN -> false (vmrs: V set).
  // ===========================================================================
  // Duas strings: bytes (UTF-8, ordem de code point) e depois comprimento;
  // qualquer outro par vai por ToNumber. Rotina folha: r0/r1 entram e ficam,
  // r2 sai (0 = nao sao duas strings, 1 menor, 2 igual, 3 maior).
  P(
    ".L_a7_string_order:",
    "push {r4, r5, r6, r7, r8, lr}",
    "mov r2, #0",
    "tst r0, #7",
    "bne .L_a7_string_order_ret",
    "cmp r0, #0",
    "beq .L_a7_string_order_ret",
    "tst r1, #7",
    "bne .L_a7_string_order_ret",
    "cmp r1, #0",
    "beq .L_a7_string_order_ret",
    "ldr r3, [r0]",
    "cmp r3, #5",
    "bne .L_a7_string_order_ret",
    "ldr r3, [r1]",
    "cmp r3, #5",
    "bne .L_a7_string_order_ret",
    "ldr r4, [r0, #32]",
    "asr r4, r4, #3",
    "ldr r5, [r1, #32]",
    "asr r5, r5, #3",
    "ldr r6, [r0, #40]",
    "ldr r7, [r1, #40]",
    "cmp r4, r5",
    "movlo r8, r4",
    "movhs r8, r5",
    ".L_a7_string_order_loop:",
    "cmp r8, #0",
    "beq .L_a7_string_order_tail",
    "ldrb r3, [r6], #1",
    "ldrb r12, [r7], #1",
    "cmp r3, r12",
    "blo .L_a7_string_order_less",
    "bhi .L_a7_string_order_greater",
    "sub r8, r8, #1",
    "b .L_a7_string_order_loop",
    ".L_a7_string_order_tail:",
    "cmp r4, r5",
    "blo .L_a7_string_order_less",
    "bhi .L_a7_string_order_greater",
    "mov r2, #2",
    "b .L_a7_string_order_ret",
    ".L_a7_string_order_less:",
    "mov r2, #1",
    "b .L_a7_string_order_ret",
    ".L_a7_string_order_greater:",
    "mov r2, #3",
    ".L_a7_string_order_ret:",
    "pop {r4, r5, r6, r7, r8, lr}",
    "bx lr",
  );
  // [simbolo, cond int, cond double, teste da ordem de string (cmp r2, #n + cond)]
  const cmps: Array<[string, string, string, number, string]> = [
    ["ntsc_number_lt_runtime", "lt", "mi", 1, "eq"], // double: lt quando N set (sem V)
    ["ntsc_number_le_runtime", "le", "ls", 2, "ls"],
    ["ntsc_number_gt_runtime", "gt", "gt", 3, "eq"],
    ["ntsc_number_ge_runtime", "ge", "ge", 2, "hs"],
  ];
  for (const [sym, icc, fcc, order, occ] of cmps) {
    fn(sym);
    P(...bothInt(`.L_a7_${icc}_slow`));
    P("cmp r0, r1", "mov r0, #18", `mov${icc} r0, #26`, "bx lr");
    P(
      `.L_a7_${icc}_slow:`,
      "push {r4, r5, r6, lr}",
      "bl .L_a7_string_order",
      "cmp r2, #0",
      `beq .L_a7_${icc}_numeric`,
      `cmp r2, #${order}`,
      "mov r0, #18",
      `mov${occ} r0, #26`,
      "pop {r4, r5, r6, lr}",
      "bx lr",
      `.L_a7_${icc}_numeric:`,
      "mov r4, r0",
      "mov r5, r1",
      "bl ntsc_value_to_double",
      "vmov.f64 d2, d0",
      "mov r0, r5",
      "bl ntsc_value_to_double",
      "vmov.f64 d1, d0",
      "vcmp.f64 d2, d1",
      "vmrs APSR_nzcv, FPSCR",
      "mov r0, #18",
      `bvs .L_a7_${icc}_done`, // unordered (NaN) -> false
      `mov${fcc} r0, #26`,
      `.L_a7_${icc}_done:`,
      "pop {r4, r5, r6, lr}",
      "bx lr",
    );
  }

  // normalize: int passa; NUMBER integral que cabe em 29 bits vira int.
  //
  // O teste integral e feito AQUI, inline. A versao anterior chamava
  // ntsc_number_from_f64 e descartava o resultado quando ele nao era inteiro —
  // mas from_f64 ALOCA uma caixa de 40 bytes justamente nesse caso. Ou seja:
  // todo normalize de valor fracionario (o corpo do render tem 110 sitios
  // estaticos) fabricava e jogava fora um NumberObject. arm64 e x86_64 sempre
  // fizeram o teste inline; so o armv7 — o alvo de PRODUCAO — pagava.
  //
  // Espelho de arm64.ts (L_ntsc_number_normalize_int_*). Cuidado do arquivo:
  // s2/s3 SAO d1, entao o inteiro vai em s4 (metade de d2) e o double
  // reconvertido em d1.
  fn("ntsc_number_normalize_int_runtime");
  P(
    "and r1, r0, #7",
    "cmp r1, #1",
    "bxeq lr",
    "cmp r1, #0",
    "bxne lr",
    "cmp r0, #0",
    "bxeq lr",
    "ldr r1, [r0]",
    "cmp r1, #6",
    "bxne lr",
    "vldr d0, [r0, #32]",
    "vcmp.f64 d0, d0",
    "vmrs APSR_nzcv, FPSCR",
    "bxvs lr", // NaN boxeado: devolve a caixa
    "vcvt.s32.f64 s4, d0",
    "vcvt.f64.s32 d1, s4",
    "vcmp.f64 d0, d1",
    "vmrs APSR_nzcv, FPSCR",
    "bxne lr", // nao e integral
    "vmov r1, s4",
    "lsl r2, r1, #3",
    "asr r3, r2, #3",
    "cmp r3, r1",
    "bxne lr", // nao cabe em 29 bits
    "add r0, r2, #1",
    "bx lr",
  );

  // truthy: flag CRUA 0/1. int: payload != 0; NUMBER: d != 0 e nao NaN.
  fn("ntsc_number_truthy_flag_runtime");
  P(
    "and r1, r0, #7",
    "cmp r1, #1",
    "bne .L_a7_truthy_slow",
    "asr r0, r0, #3",
    "cmp r0, #0",
    "mov r0, #0",
    "movne r0, #1",
    "bx lr",
    ".L_a7_truthy_slow:",
    "push {r4, lr}",
    "bl ntsc_value_to_double",
    "vcmp.f64 d0, #0.0",
    "vmrs APSR_nzcv, FPSCR",
    "mov r0, #1",
    "moveq r0, #0", // == 0
    "movvs r0, #0", // NaN
    "pop {r4, lr}",
    "bx lr",
  );

  // ToInt32 / ToUint32
  // ToInt32/ToUint32 (ECMAScript): MODULAR em 2^32, nao saturante. `vcvt.s32`
  // satura (2.8e9 virava 0x7FFFFFFF e `big | 0` dava -1). Caminho: d0 ->
  // fmod(d0, 2^32) (softfp: double em r0:r1 / r2:r3, retorno r0:r1) -> se negativo
  // soma 2^32 -> vcvt.u32 (agora em [0, 2^32)) -> o bit pattern e o mesmo para
  // i32 e u32; o emitter ja trata o sinal por fora (toInt32/toUint32 do backend).
  P(".section .rodata", ".p2align 3", "L_a7_two32_double:", "  .word 0x00000000", "  .word 0x41f00000", ".text");
  for (const sym of ["ntsc_value_to_i32_runtime", "ntsc_value_to_u32_runtime"]) {
    const tag = sym.includes("u32") ? "u32" : "i32";
    fn(sym);
    P(
      "and r1, r0, #7",
      "cmp r1, #1",
      `bne .L_a7_to${tag}_slow`,
      "asr r0, r0, #3",
      "bx lr",
      `.L_a7_to${tag}_slow:`,
      "push {r4, lr}",
      "bl ntsc_value_to_double",
      // NaN/Inf -> 0 (ECMAScript)
      "vcmp.f64 d0, d0",
      "vmrs APSR_nzcv, FPSCR",
      `bvs .L_a7_to${tag}_zero`,
    );
    ADR("r2", "L_a7_two32_double");
    P(
      "vldr d1, [r2]",
      "vmov r0, r1, d0",
      "vmov r2, r3, d1",
      "bl fmod",
      "vmov d0, r0, r1",
      // Truncar PARA ZERO antes de reduzir: fmod preserva o sinal e a fracao
      // (-2.7 -> -2.7); somar 2^32 e converter dava 4294967293 = -3 (errado:
      // `(-2.7)|0` e -2). |r| < 2^32 cabe em vcvt.u32 (trunca); negativo -> rsb
      // (= 2^32 - t mod 2^32, e 0 -> 0). VFPv4 nao tem vrintz.
      "vabs.f64 d1, d0",
      "vcvt.u32.f64 s4, d1",
      "vmov r0, s4",
      "vcmp.f64 d0, #0.0",
      "vmrs APSR_nzcv, FPSCR",
      `bpl .L_a7_to${tag}_pos`,
      "rsb r0, r0, #0",
      `.L_a7_to${tag}_pos:`,
      "pop {r4, lr}",
      "bx lr",
      `.L_a7_to${tag}_zero:`,
      "mov r0, #0",
      "pop {r4, lr}",
      "bx lr",
    );
  }

  for (const name of ["ceil", "floor"]) {
    fn(`ntsc_math_${name}_runtime`);
    P(
      "and r1, r0, #7",
      "cmp r1, #1",
      "bxeq lr",
      "push {r4, lr}",
      "bl ntsc_value_to_double",
      "vmov r0, r1, d0",
      `bl ${name}`,
      "vmov d0, r0, r1",
      "bl ntsc_number_from_f64",
      "pop {r4, lr}",
      "bx lr",
    );
  }
  fn("ntsc_number_neg_runtime");
  P(
    "push {r4, lr}",
    "bl ntsc_value_to_double",
    "vneg.f64 d0, d0",
    "bl ntsc_number_from_f64",
    "pop {r4, lr}",
    "bx lr",
  );

  // d2 = a, d0 = b. Unordered (V) propagates NaN via VADD; equal inputs merge
  // bitwise so max keeps +0 (AND) and min keeps -0 (ORR); otherwise the
  // ordered compare picks a when it wins (gt for max, mi for min).
  for (const [name, intPick, pick, mergeEqual] of [
    ["max", "movlt", "vmovgt.f64", "and"],
    ["min", "movgt", "vmovmi.f64", "orr"],
  ] as const) {
    fn(`ntsc_math_${name}_runtime`);
    P(...bothInt(`.L_a7_${name}_slow`));
    P("cmp r0, r1", `${intPick} r0, r1`, "bx lr");
    P(
      `.L_a7_${name}_slow:`,
      "push {r4, r5, r6, lr}",
      "mov r4, r0",
      "mov r5, r1",
      "bl ntsc_value_to_double",
      "vmov.f64 d2, d0",
      "mov r0, r5",
      "bl ntsc_value_to_double",
      "vcmp.f64 d2, d0",
      "vmrs APSR_nzcv, FPSCR",
      `bvs .L_a7_${name}_nan`,
      `bne .L_a7_${name}_ordered`,
      "vmov r0, r1, d2",
      "vmov r2, r3, d0",
      `${mergeEqual} r0, r0, r2`,
      `${mergeEqual} r1, r1, r3`,
      "vmov d0, r0, r1",
      `b .L_a7_${name}_done`,
      `.L_a7_${name}_nan:`,
      "vadd.f64 d0, d0, d2",
      `b .L_a7_${name}_done`,
      `.L_a7_${name}_ordered:`,
      `${pick} d0, d2`,
      `.L_a7_${name}_done:`,
      "bl ntsc_number_from_f64",
      "pop {r4, r5, r6, lr}",
      "bx lr",
    );
  }

  // ===========================================================================
  // strict_eq/ne: identidade (NaN !== NaN); string x string por conteudo;
  // numeros (int/NUMBER misturados) por valor double; senao false.
  // ===========================================================================
  fn("ntsc_value_strict_eq_runtime");
  P(
    "push {r4, r5, r6, lr}",
    "mov r4, r0",
    "mov r5, r1",
    "cmp r4, r5",
    "bne .L_a7_seq_diff",
    "cmp r4, #34",
    "beq .L_a7_seq_false",
    "b .L_a7_seq_true",
    ".L_a7_seq_diff:",
    // ambos ref?
    "and r6, r4, #7",
    "cmp r6, #0",
    "bne .L_a7_seq_numeric",
    "and r6, r5, #7",
    "cmp r6, #0",
    "bne .L_a7_seq_numeric",
    "cmp r4, #0",
    "beq .L_a7_seq_false",
    "cmp r5, #0",
    "beq .L_a7_seq_false",
    "ldr r6, [r4]",
    "cmp r6, #5",
    "bne .L_a7_seq_numeric",
    "ldr r6, [r5]",
    "cmp r6, #5",
    "bne .L_a7_seq_numeric",
    // Mesmo dado e mesmo comprimento: a mesma string. Senao comprimento e bytes
    // (.L_a7_string_order, sem libc): string tem NUL, e strcmp igualava "a\0" a "a".
    "ldr r0, [r4, #40]",
    "ldr r1, [r5, #40]",
    "cmp r0, r1",
    "bne .L_a7_seq_bytes",
    "ldr r0, [r4, #32]",
    "ldr r1, [r5, #32]",
    "cmp r0, r1",
    "beq .L_a7_seq_true",
    ".L_a7_seq_bytes:",
    "mov r0, r4",
    "mov r1, r5",
    "bl .L_a7_string_order",
    "cmp r2, #2",
    "beq .L_a7_seq_true",
    "b .L_a7_seq_false",
    ".L_a7_seq_numeric:",
    // so faz sentido se pelo menos um e numero (int ou NUMBER); to_double devolve
    // NaN para nao-numeros e NaN != NaN -> false (como o arm64).
    "mov r0, r4",
    "bl ntsc_value_to_double",
    "vmov.f64 d2, d0",
    "mov r0, r5",
    "bl ntsc_value_to_double",
    "vcmp.f64 d2, d0",
    "vmrs APSR_nzcv, FPSCR",
    "bvs .L_a7_seq_false",
    "beq .L_a7_seq_true",
    ".L_a7_seq_false:",
    "mov r0, #18",
    "pop {r4, r5, r6, lr}",
    "bx lr",
    ".L_a7_seq_true:",
    "mov r0, #26",
    "pop {r4, r5, r6, lr}",
    "bx lr",
  );
  fn("ntsc_value_strict_ne_runtime");
  P(
    "push {r4, lr}",
    "bl ntsc_value_strict_eq_runtime",
    "cmp r0, #26",
    "mov r0, #26",
    "moveq r0, #18",
    "pop {r4, lr}",
    "bx lr",
  );

  // ===========================================================================
  // ntsc_string_from_cstr: r0 = char* -> String heap (48 bytes, compat)
  // ===========================================================================
  fn("ntsc_string_from_cstr");
  P(
    "push {r4, r5, r6, lr}",
    "mov r4, r0",
    "bl strlen",
    "mov r5, r0",
    "add r0, r5, #1",
    "bl ntsc_alloc_raw",
    "mov r6, r0",
    "mov r0, r6",
    "mov r1, r4",
    "bl strcpy",
    "mov r0, #48",
    "bl ntsc_alloc_heap",
    "mov r4, r0",
    "mov r0, #5",
    "str r0, [r4]",
    "mov r0, #0",
    "str r0, [r4, #4]",
    "str r0, [r4, #8]",
    "str r0, [r4, #12]",
    "str r0, [r4, #16]",
    "str r0, [r4, #20]",
    "str r5, [r4, #24]",
    "str r0, [r4, #28]",
    "lsl r0, r5, #3",
    "add r0, r0, #1",
    "str r0, [r4, #32]",
    "mov r0, #0",
    "str r0, [r4, #36]",
    "str r6, [r4, #40]",
    "str r0, [r4, #44]",
    "mov r0, r4",
    "pop {r4, r5, r6, lr}",
    "bx lr",
  );

  // ===========================================================================
  // ntsc_number_to_string_runtime: r0 = Value -> String. int: %d via snprintf;
  // NUMBER: %.15g; NaN/±Inf: literais. Buffer de 32 bytes na pilha.
  // snprintf e SOFTFP: double em r2:r3 (alinhado a par par) — aqui (buf, 32, fmt, d)
  // -> r0=buf, r1=32, r2=fmt, e o double vai na PILHA (4o arg em diante), 8-alinhado.
  // ===========================================================================
  fn("ntsc_number_to_string_runtime");
  P("mov r1, #0", "b .L_a7_n2s_entry");
  fn("ntsc_number_to_console_string_runtime");
  P(
    "mov r1, #1",
    ".L_a7_n2s_entry:",
    "push {r4, r5, r6, lr}",
    "sub sp, sp, #48", // buf(32) em +8..+40, double em +0; 16 (push) + 48 = 64, sp 8-alinhado
    "mov r4, r0",
    "mov r5, r1",
    "cmp r4, #34",
    "beq .L_a7_n2s_nan",
    "cmp r4, #42",
    "beq .L_a7_n2s_pinf",
    "cmp r4, #50",
    "beq .L_a7_n2s_ninf",
    "and r1, r4, #7",
    "cmp r1, #1",
    "bne .L_a7_n2s_double",
    // int: itoa via snprintf("%d")
    "asr r3, r4, #3",
    "add r0, sp, #8",
    "mov r1, #32",
  );
  ADR("r2", "L_a7_int_fmt");
  P(
    "bl snprintf",
    "b .L_a7_n2s_make",
    ".L_a7_n2s_double:",
    "mov r0, r4",
    "bl ntsc_value_to_double",
    "cmp r5, #0",
    "bne .L_a7_n2s_format",
    "vcmp.f64 d0, #0.0",
    "vmrs APSR_nzcv, fpscr",
    "bne .L_a7_n2s_format",
    "mov r0, #0",
    "mov r1, #0",
    "vmov d0, r0, r1",
    ".L_a7_n2s_format:",
    // double vai na pilha: [sp, #0..7] (4o argumento, 8-alinhado)
    "vstr d0, [sp]",
    "add r0, sp, #8",
    "mov r1, #32",
  );
  ADR("r2", "L_a7_number_fmt");
  P(
    "bl snprintf",
    ".L_a7_n2s_make:",
    "add r0, sp, #8",
    "bl ntsc_string_from_cstr",
    "add sp, sp, #48",
    "pop {r4, r5, r6, lr}",
    "bx lr",
    ".L_a7_n2s_nan:",
  );
  ADR("r0", "L_a7_nan_str");
  P("b .L_a7_n2s_lit", ".L_a7_n2s_pinf:");
  ADR("r0", "L_a7_pos_inf_str");
  P("b .L_a7_n2s_lit", ".L_a7_n2s_ninf:");
  ADR("r0", "L_a7_neg_inf_str");
  P(
    ".L_a7_n2s_lit:",
    "bl ntsc_string_from_cstr",
    "add sp, sp, #48",
    "pop {r4, r5, r6, lr}",
    "bx lr",
  );
  P(".section .rodata", "L_a7_int_fmt:", '  .asciz "%d"', ".text");
}
