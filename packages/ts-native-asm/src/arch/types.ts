/**
 * Interface for architecture-specific assembly emission.
 * Add a new file (e.g. riscv64.ts), implement this interface, and register it.
 */

export type AsmPlatform = "darwin" | "linux" | "android" | "ios" | "ios-simulator" | "windows";
export type AsmObjectFormat = "macho" | "elf" | "coff";
export type ArtifactMode = "executable" | "shared";
/** Where a program writes: 1 is its output, 2 its errors. */
export type OutputStream = 1 | 2;

export interface AsmTarget {
  platform: AsmPlatform;
  /** Minimum iOS version encoded in Mach-O build metadata. Defaults to 15.1. */
  iosDeploymentTarget?: string;
  format: AsmObjectFormat;
  artifactMode: ArtifactMode;
  // When true (shared GC only), the GC/allocator is provided by the self-hosted
  // TS module: the asm builder emits the alloc register-spill shims and the
  // memory-snapshot BSS counters (which the TS GC references), and no C GC file
  // is linked.
  selfHostGc?: boolean;
}

/** Heap layout and Value constants the apply-call helper needs. */
export interface ApplyCallLayout {
  /** Byte offset of an array's element count. */
  sizeOffset: number;
  /** Byte offset of an array's data pointer. */
  dataPtrOffset: number;
  undefinedValue: number;
  intTag: number;
  /** Arguments always materialized (missing ones as undefined). */
  minArgCount: number;
}

// Os operadores sao `string` (validados pelo `switch` de cada backend, que lanca no default) e nao
// uniao de literais: literais de "add"/"eq"... criados aqui, antes dos da IR, reordenam as unioes
// impressas nos erros antigos de `scripts/dev/typecheck-baseline.txt`.
export type F64ArithOp = string;
export type F64UnaryOp = string;
export type F64CompareOp = string;

/**
 * Lane de double em registrador FP (d0/d1; xmm0/xmm1): o emitter avalia uma expressao
 * `number` composta com os operandos em d0 (esquerdo) e d1 (direito) e so cria o box do
 * resultado final. Os registradores FP NUNCA ficam vivos atraves de uma chamada: o
 * emitter guarda o operando esquerdo na pilha (`push`, slot de 16 bytes) enquanto avalia
 * o direito. d2..d4 sao rascunho de uma primitiva so. Sem pool, sem spill.
 */
export interface F64LaneBackend {
  /** Empilha d0 (slot de 16 bytes). */
  push(lines: string[]): void;
  /** Desempilha para d0 ou d1. */
  pop(lines: string[], reg: 0 | 1): void;
  /** d1 = d0. */
  move01(lines: string[]): void;
  /** d0 = (double) gpr (inteiro com sinal de 64 bits). */
  fromGpr(lines: string[], gpr: string): void;
  /** gpr = trunc(d0) como inteiro de 64 bits com sinal (so definido para |d0| < 2^63: o chamador testa a faixa). */
  toInt64(lines: string[], gpr: string): void;
  /** d0 = double em [base + offset] (base e um registrador inteiro). */
  load(lines: string[], base: string, offset: number): void;
  /** d(reg) = double guardado em `label + offset` (rotulo local de dado). */
  loadStatic(lines: string[], label: string, offset: number, reg: 0 | 1): void;
  /** d0 = d0 op d1. */
  arith(lines: string[], op: F64ArithOp): void;
  /** d0 = op(d0); clobbera d1..d4. `round` e o arredondamento do JS (meio para +Infinity, -0 preservado). */
  unary(lines: string[], op: F64UnaryOp): void;
  /** d0 = min/max(d0, d1) com a semantica do JS (NaN propaga, -0 < +0). */
  minMax(lines: string[], op: string): void;
  /** dst (registrador inteiro) = d0 op d1 ? 1 : 0, com a semantica de NaN do JS (so `ne` e verdadeiro). */
  compare(lines: string[], dst: string, op: F64CompareOp): void;
}

export interface ArchBackend {
  /** Lane de double em registrador; ausente no armv7 (softfp, helpers proprios): o emitter nao a usa. */
  readonly f64Lane?: F64LaneBackend;
  /**
   * Width of a Value in a register, and of every Value load/store, in bytes.
   * 8 on LP64 targets; 4 on armv7, where a Value is a 32-bit word.
   */
  readonly wordSize: 4 | 8;
  /**
   * Spacing of Value slots in MEMORY: heap header fields, object payload slots,
   * array elements. Distinct from `wordSize` on purpose — armv7 starts at 4/8, so
   * every Value is accessed 4 bytes at a time at offsets that stay spaced by 8
   * (coherent in little-endian). That keeps the whole existing offset arithmetic
   * valid while the register width narrows; compaction flips slotSize to 4 later.
   * See documentation/history/armv7-port.md §2.2.
   */
  readonly slotSize: 4 | 8;
  /**
   * True quando os helpers de aritmetica (`ntsc_number_add/sub/mul_runtime`) ja
   * devolvem o Value NORMALIZADO, tornando a chamada a
   * `ntsc_number_normalize_int_runtime` um passthrough puro. O armv7 e assim: os
   * helpers operam direto sobre a tag de inteiro. Pular a segunda chamada tira um
   * `bl` por operacao aritmetica E, o que importa mais, um temp vivo — o pool do
   * ARM32 tem 4 slots e essa cadeia pedia 5, entregando um registrador ainda vivo.
   */
  readonly numberHelpersNormalizeInPlace: boolean;
  /**
   * Spill de var regs para a pilha quando os registradores fisicos acabam (ver
   * ts-native-asm/src/index.ts, nextVarReg). So faz sentido em alvos com poucos
   * registradores (armv7: 7 para temps+vars contra 17 do arm64); arm64/x86_64
   * declaram false e ficam byte-identicos.
   */
  readonly varRegSpill: boolean;
  /**
   * Quantos dos tempRegs viram var regs (o resto e o pool de temps). Default
   * floor(n/2). armv7 (7 registradores) prefere 2 vars + 5 temps: var regs tem
   * spill para o frame; o pool de temps nao tem rede nenhuma.
   */
  readonly varRegCount?: number;
  readonly argRegs: readonly string[];
  readonly floatArgRegs: readonly string[];
  readonly tempRegs: readonly string[];
  readonly allocableRegs: readonly string[];
  readonly callerSavedRegs: readonly string[];
  readonly calleeSavedRegs: readonly string[];
  readonly returnReg: string;
  readonly floatReturnReg: string;
  readonly frameReg: string;
  /** Registrador do ponteiro de pilha (base de `loadFloatArg` sobre a area de argumentos FP empilhados). */
  readonly stackReg: string;
  /** The register that always reads 0, where the machine has one. */
  readonly zeroReg?: string;
  /** Fallback for arg index beyond argRegs length */
  argFallback(index: number): string;
  /** Full program preamble: section, _start (call main + exit syscall), _main label. No .c file needed. */
  entryWrapper(): string;
  /** Emit function prelude and establish frame pointer. localBytes is aligned by caller when needed. */
  enterFrame(lines: string[], localBytes: number): void;
  /** Tear down current frame (reverse of enterFrame). */
  leaveFrame(lines: string[]): void;
  /** Emit globally visible function label, applying target naming convention. */
  emitGlobalFunction(lines: string[], symbol: string): void;
  /** Emit runtime helper implementation for _ntsc_strcat. */
  emitRuntimeStrcat(lines: string[]): void;
  /** `ntsc_strslice(str, startRaw, lenRaw)` — fatia por memcpy num helper com
   * registradores explicitos. Existe porque a emissao inline estourava o pool
   * de temps/var-regs do armv7 (use-after-release silencioso). */
  emitRuntimeStrslice(lines: string[]): void;
  /** Emit runtime helper implementations for boxed fractional numbers. */
  emitRuntimeNumberHelpers(lines: string[]): void;
  /** Emit the native:crypto kernels (`ntsc_crypto_*`): CPU detection plus the
   * AES-128/GHASH/SHA-256 helpers, or trapping stubs where not implemented. */
  emitRuntimeCryptoHelpers(lines: string[]): void;
  /** Emit runtime helper implementations for monotonic/realtime performance clocks. */
  emitRuntimePerformanceHelpers(lines: string[]): void;
  /** Emit runtime helper implementation for performance.now() only. */
  emitRuntimePerformanceNowHelper(lines: string[]): void;
  movImm(lines: string[], dst: string, value: number): void;
  mov(lines: string[], dst: string, src: string): void;
  add(lines: string[], dst: string, a: string, b: string): void;
  addImm(
    lines: string[],
    dst: string,
    src: string,
    value: number,
    nextTemp: () => string,
  ): void;
  sub(lines: string[], dst: string, a: string, b: string): void;
  mul(lines: string[], dst: string, a: string, b: string): void;
  div(lines: string[], dst: string, a: string, b: string): void;
  mod(lines: string[], dst: string, a: string, b: string, nextTemp: () => string): void;
  toInt32(lines: string[], dst: string, src: string): void;
  toUint32(lines: string[], dst: string, src: string): void;
  and(lines: string[], dst: string, a: string, b: string): void;
  andImm(
    lines: string[],
    dst: string,
    src: string,
    value: number,
    nextTemp: () => string,
  ): void;
  or(lines: string[], dst: string, a: string, b: string): void;
  xor(lines: string[], dst: string, a: string, b: string): void;
  not(lines: string[], dst: string, a: string): void;
  shl(lines: string[], dst: string, a: string, b: string): void;
  shlImm(lines: string[], dst: string, src: string, bits: number): void;
  shr(lines: string[], dst: string, a: string, b: string): void;
  shrImm(lines: string[], dst: string, src: string, bits: number): void;
  ushr(lines: string[], dst: string, a: string, b: string): void;
  ushrImm(lines: string[], dst: string, src: string, bits: number): void;
  xorImm(lines: string[], dst: string, a: string, value: number, nextTemp: () => string): void;
  cmp(lines: string[], dst: string, a: string, b: string, op: string): void;
  branchCmp(lines: string[], a: string, b: string, op: string, label: string): void;
  ret(lines: string[]): void;
  retValue(lines: string[], reg: string): void;
  /** Emit write(1, bufLabel, len) syscall. Caller must add .data with bufLabel. */
  writeStdout(lines: string[], bufLabel: string, len: number): void;
  /** Emit itoa + write for register value (decimal). Uses nextTemp for scratch. labelId for unique labels. */
  writeStdoutNumber(lines: string[], reg: string, nextTemp: () => string, labelId: number, stream: OutputStream): void;
  /** Load 64-bit value from memory at label into dst reg. May use nextTemp for address calc. */
  loadMem(lines: string[], dst: string, label: string, nextTemp: () => string): void;
  /** Store 64-bit value from src reg to memory at label. May use nextTemp for address calc. */
  storeMem(lines: string[], label: string, src: string, nextTemp: () => string): void;
  /** Emit jump to label if reg is non-zero. */
  jumpIfNonZero(lines: string[], reg: string, label: string): void;
  jumpIfZeroNear?(lines: string[], reg: string, label: string): void;
  /**
   * Peephole opcional: `lines` termina num desvio sobre o flag `reg` (`jumpIfNonZero`/`jumpIfZero`) cujo flag
   * acabou de ser liberado sem nenhuma instrucao depois; se ele veio de um `cset`, o backend o troca por um
   * desvio condicional direto nos flags do `cmp` anterior. Chamado pelo builder SO quando `reg` morre ali.
   */
  fuseFlagBranch?(lines: string[], reg: string): void;
  /** Emit jump to label (unconditional). */
  jump(lines: string[], label: string): void;
  /** Emit a code label (for use as jump target). */
  emitLabel(lines: string[], label: string): void;
  /** Emit call to external symbol. Return value in returnReg. */
  call(lines: string[], symbol: string): void;
  /** Emit write(1, ptr, len) for null-terminated string at ptr. Uses nextTemp, labelId for unique labels. */
  writeStdoutFromPtr(lines: string[], ptrReg: string, nextTemp: () => string, labelId: number, stream: OutputStream): void;
  /** Load 64-bit from [baseReg + offset] into dst. May use nextTemp for address materialization. */
  loadFromReg(
    lines: string[],
    dst: string,
    baseReg: string,
    offset: number,
    nextTemp: () => string,
  ): void;
  /** Store 64-bit from src into [baseReg + offset]. May use nextTemp for address materialization. */
  storeToReg(
    lines: string[],
    baseReg: string,
    offset: number,
    src: string,
    nextTemp: () => string,
  ): void;
  /**
   * Load `bytes` (1|2|4|8) from [baseReg + offset] into dst (a 64-bit register).
   * `signed` selects sign- vs zero-extension to the full 64-bit register.
   * Used by the native:mem raw load/store lane.
   */
  loadFromRegSized(
    lines: string[],
    dst: string,
    baseReg: string,
    offset: number,
    bytes: 1 | 2 | 4 | 8,
    signed: boolean,
    nextTemp: () => string,
  ): void;
  /** Store the low `bytes` (1|2|4|8) of src into [baseReg + offset]. */
  storeToRegSized(
    lines: string[],
    baseReg: string,
    offset: number,
    src: string,
    bytes: 1 | 2 | 4 | 8,
    nextTemp: () => string,
  ): void;
  /** Load address of global label into dst. */
  loadGlobalAddress(lines: string[], dst: string, label: string): void;
  /** Emit indirect call to address in reg. */
  callReg(lines: string[], reg: string): void;
  /** Reserve aligned outgoing ABI stack argument area for `slotCount` 8-byte slots. */
  reserveOutgoingStackArgs(
    lines: string[],
    slotCount: number,
    nextTemp: () => string,
  ): void;
  /** Release aligned outgoing ABI stack argument area for `slotCount` 8-byte slots. */
  releaseOutgoingStackArgs(
    lines: string[],
    slotCount: number,
    nextTemp: () => string,
  ): void;
  /** Store a raw GP/pointer ABI argument into outgoing stack slot `index`. */
  storeOutgoingStackArg(
    lines: string[],
    index: number,
    src: string,
    nextTemp: () => string,
  ): void;
  /** Store a raw FP ABI argument from frame memory into outgoing stack slot `index`. */
  storeOutgoingFloatStackArg(
    lines: string[],
    index: number,
    baseReg: string,
    offset: number,
    bits: 32 | 64,
    nextTemp: () => string,
  ): void;
  /** Load an incoming overflow stack argument for TS-internal calls. */
  loadIncomingStackArg(
    lines: string[],
    dst: string,
    index: number,
    nextTemp: () => string,
  ): void;
  /**
   * `ntsc_apply_call(code, env, this, array)`: calls a TS function with the
   * elements of `array` as its arguments (a count known only at run time), the
   * call-info block filled with `this` and that count, and `undefined` up to
   * `minArgCount` arguments. Returns the callee's Value.
   */
  emitRuntimeApplyCall(lines: string[], layout: ApplyCallLayout): void;
  /**
   * `ntsc_value_to_array_index(value)`: the raw index when `value` is a number
   * with a non-negative integral value (`-0` and `2.0` included), -1 otherwise.
   * Uses `ntsc_value_to_double` (the number helpers must be emitted).
   */
  emitRuntimeArrayIndexHelper(lines: string[]): void;
  /** Load incoming overflow stack argument number `indexReg` (a raw integer register). */
  loadIncomingStackArgDyn(lines: string[], dst: string, indexReg: string, nextTemp: () => string): void;
  /**
   * TS call info: `this` (word 0) and the argument count (word 1) of a call, for
   * the functions that read them. The caller reserves the block on the stack
   * above the outgoing arguments, fills it, and passes its address in a register
   * that no linker stub or prologue touches (arm64 x8, x86_64 r10, ARMv7 s15).
   */
  reserveCallInfo(lines: string[]): void;
  /** Store word `slot` of the block reserved by `reserveCallInfo` (sp still at the block). */
  storeCallInfo(lines: string[], slot: 0 | 1, src: string): void;
  /** Point the call-info register at the block, above `outgoingSlotCount` reserved arguments. */
  bindCallInfo(lines: string[], outgoingSlotCount: number): void;
  releaseCallInfo(lines: string[]): void;
  /** Callee, right after `enterFrame`: copy both words to the frame (`fp - offset`). */
  stashCallInfo(lines: string[], thisOffset: number, argcOffset: number, nextTemp: () => string): void;
  /** Spill the current FP return register into memory using the requested scalar width. */
  storeFloatReturn(
    lines: string[],
    baseReg: string,
    offset: number,
    bits: 32 | 64,
    nextTemp: () => string,
  ): void;
  /** Load a scalar FP argument from memory into the ABI FP arg register at `index`. */
  loadFloatArg(
    lines: string[],
    index: number,
    baseReg: string,
    offset: number,
    bits: 32 | 64,
    nextTemp: () => string,
  ): void;
  /** Spill an incoming ABI FP argument register at `index` into memory. */
  storeFloatArg(
    lines: string[],
    index: number,
    baseReg: string,
    offset: number,
    bits: 32 | 64,
    nextTemp: () => string,
  ): void;
  /** Promote the current FP return register from f32 to f64 in place. */
  promoteFloatReturnF32ToF64(lines: string[]): void;
  /**
   * softfp (AAPCS32 base, Android armeabi-v7a): argumentos e retorno FP das
   * chamadas EXTERNAS viajam em registradores core (f32 = 1 palavra; f64 = par
   * par-alinhado r0:r1/r2:r3; excedente na pilha). Os helpers internos
   * (ntsc_number_*, ntsc_value_to_double) continuam em d0. Quando true, a camada
   * de FFI coloca floats nos arg regs inteiros e chama moveFloatReturnFromCore
   * depois da chamada externa.
   */
  readonly softFloatAbi?: boolean;
  /** softfp: r0 (f32) / r0:r1 (f64) -> d0 como f64. No-op nas outras ABIs. */
  moveFloatReturnFromCore?(lines: string[], bits: 32 | 64): void;
}
