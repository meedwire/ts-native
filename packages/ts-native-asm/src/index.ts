import { finalizeX86ElfAssembly } from "./arch/elf.ts";
import { finalizeWindowsAssembly, emitWindowsRuntimeInitializer, emitWindowsHostEntry, emitWindowsHostCall, type HostAbiScalar } from "./arch/windows.ts";
/**
 * Assembly Builder - architecture-aware assembly generation.
 * Use this API instead of emitting raw LLVM/assembly text.
 *
 * To add a new architecture:
 * 1. Create src/arch/<name>.ts implementing ArchBackend
 * 2. Register in src/arch/index.ts
 */

import {
  DEFAULT_ASM_TARGET,
  getBackend,
  type Arch,
  type AsmTarget,
  type AsmPlatform,
  type AsmObjectFormat,
  type ArtifactMode,
  type OutputStream,
  type F64LaneBackend,
  type F64ArithOp,
  type F64UnaryOp,
  type F64CompareOp,
} from "./arch/index.ts";
import { allocateLinearScan, buildCountedLoopLir } from "./lir.ts";
import { isExportedSharedSymbol as isExportedSharedSymbolByPolicy } from "./exported-symbols";
import { type BranchCondition, emitJumpIfBits, emitJumpIfCompare, foldFarBranches } from "./branches.ts";
import { runFramePostPass } from "./post/index";
import { arm64Allocation, FIRST_VIRTUAL } from "./post/arm64-allocation";
import { x86_64Allocation } from "./post/x86_64-allocation";
import { allocateRegisters } from "./post/register-allocation";

export type { Arch, AsmTarget, AsmPlatform, AsmObjectFormat, ArtifactMode, OutputStream };
// Politica de simbolos publicos de artefato compartilhado. Quem gera um bridge de
// host registra o proprio prefixo; o compilador nao conhece prefixo de projeto
// nenhum. Ver exported-symbols.ts.
export { registerExportedSymbolPrefix, clearRegisteredExportedSymbolPrefixes } from "./exported-symbols";

function escapeAsmCString(content: string): string {
  let out = "";
  let index = 0;
  while (index < content.length) {
    const code = content.charCodeAt(index);
    if (code === 92) out += "\\\\";
    else if (code === 34) out += '\\"';
    else if (code === 10) out += "\\n";
    else if (code === 13) out += "\\r";
    else if (code === 9) out += "\\t";
    else if (code === 0) out += "\\000";
    else if (code < 32 || code === 127) {
      const octal = code.toString(8).padStart(3, "0");
      out += "\\" + octal;
    } else if (code >= 0xd800 && code <= 0xdfff) {
      const point = content.codePointAt(index) ?? code;
      if (point > 0xffff) {
        out += content.slice(index, index + 2);
        index += 1;
      } else {
        // Half of a surrogate pair has no UTF-8: its three bytes are written one by one.
        out += [0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63)].map((byte) => "\\" + byte.toString(8)).join("");
      }
    } else {
      out += content.charAt(index);
    }
    index += 1;
  }
  return out;
}

export interface AssemblyBuilder {
  arch: Arch;
  /** Emit the platform C ABI entry when it differs from the internal convention. */
  emitHostAbiEntry(symbol: string, parameters: readonly HostAbiScalar[]): void;
  /**
   * Public surface of a plain (Value-ABI) function in a shared artifact. Windows has no
   * `dlsym` over every global: when the symbol is project-registered public surface, emit a
   * Microsoft x64 entry with the same name and the DLL export directive. `bodyParamCount`
   * excludes the leading env word; every word is an integer/tagged scalar.
   */
  emitPublicHostEntry(symbol: string, bodyParamCount: number): void;
  /** Says that the program was entered from the outside. After the arguments are in the frame: the argument registers are lost. */
  countHostEntry(): void;
  /** Call an external platform C ABI function from prepared internal ABI arguments. */
  callHostAbi(target: string, parameters: readonly HostAbiScalar[], indirect?: boolean, integerVariadic?: boolean): void;
  /** The text of a direct `callHostAbi` whose arguments are all integers. */
  hostCallLines(label: string, callee: string, integers: number): readonly string[];
  /** Apple ARM64 puts the unnamed C variadic arguments on the stack. */
  readonly cVariadicStackOnly: boolean;
  readonly supportsIntegerVariadicCalls: boolean;
  readonly argRegCount: number;
  /** The libc pair that keeps the registers and leaves the signal mask alone (the plain names make two system calls per `try` on Apple and Android). */
  readonly jumpSymbols: { readonly set: string; readonly long: string };
  /** Quantos temps o pool tem (armv7: 4; arm64/x86_64: 9). Sites do emitter que precisam economizar registradores so em pools estreitos leem isto — nunca `ctx.arch`. */
  readonly tempPoolSize: number;
  /** Ver ArchBackend.numberHelpersNormalizeInPlace. */
  readonly numberHelpersNormalizeInPlace: boolean;
  /** Largura do Value em registrador (ArchBackend.wordSize): 8 em LP64, 4 em armv7. */
  readonly wordSize: 4 | 8;
  readonly floatArgRegCount: number;
  readonly returnReg: string;
  readonly floatReturnReg: string;
  readonly frameReg: string;
  readonly stackReg: string;
  callerSavedTempRegs(): readonly string[];
  arg(index: number): string;
  temp(): string;
  releaseTemp(reg: string): void;
  /** True for a register of the temp pool (not a var register a variable may live in). */
  isTempPoolReg(reg: string): boolean;
  /** Guarda um valor enquanto outro é calculado. Dentro de uma função o lugar é um registrador virtual, e a pilha da
   *  máquina não se move; sem alocação por função (ARMv7) é a própria pilha. Todo `push` tem um `pop` no texto. */
  push(reg: string): void;
  pop(reg: string): void;
  /** O mesmo par ocupando um múltiplo de 16 bytes quando o lugar é a pilha: há uma chamada no meio. */
  pushAligned(reg: string): void;
  popAligned(reg: string): void;
  /** Descarta os `count` últimos `push`. */
  dropPushed(count: number): void;
  /** `returnReg` pode ter um valor vivo de quem chama (o pool do x86_64 o entrega como outro qualquer). */
  readonly returnRegHoldsValues: boolean;
  /** Load the value pushed `depth` pushes below the top (0 = top) without popping. */
  peekStack(reg: string, depth: number): void;
  /** Allocate a register for a variable (persists across expressions). Limited pool. */
  allocVarReg(): string;
  movImm(dst: string, value: number): string;
  mov(dst: string, src: string): string;
  add(dst: string, a: string, b: string): string;
  addImm(dst: string, src: string, value: number): string;
  sub(dst: string, a: string, b: string): string;
  mul(dst: string, a: string, b: string): string;
  div(dst: string, a: string, b: string): string;
  mod(dst: string, a: string, b: string): string;
  toInt32(dst: string, src: string): string;
  toUint32(dst: string, src: string): string;
  boxIntValue(dst: string, src: string): string;
  /**
   * Boxa uma PALAVRA crua (endereco, u32, contagem) como Value. Em wordSize 8 e
   * boxIntValue (61 bits cabem tudo; byte-identico). Em wordSize 4 chama
   * ntsc_number_from_u32: cabe em 29 bits -> int taggeado, senao NUMBER boxed (f64
   * guarda 32 bits exatos). E o que impede `mem.addr(mmap(...))` de virar
   * -200376320 no P2 — o box de 29 bits truncava o endereco COM SINAL.
   * Clobbera r0-r3/d0 no caminho de 32 bits (e uma chamada).
   */
  boxWordValue(dst: string, src: string, signed?: boolean): string;
  /** Inverso de boxWordValue: Value (int taggeado ou NUMBER em 32 bits) -> palavra crua. */
  unboxWordValue(dst: string, src: string): string;
  unboxIntValue(dst: string, src: string): string;
  emitUndefinedValue(dst: string): string;
  emitNullValue(dst: string): string;
  emitNaNValue(dst: string): string;
  emitPositiveInfinityValue(dst: string): string;
  emitNegativeInfinityValue(dst: string): string;
  boxBoolValue(dst: string, src: string): string;
  isIntValue(dstFlag: string, src: string): string;
  isBoolValue(dstFlag: string, src: string): string;
  isRefValue(dstFlag: string, src: string): string;
  isNullishValue(dstFlag: string, src: string): string;
  isNaNValue(dstFlag: string, src: string): string;
  emitTruthyValueFlag(dstFlag: string, src: string): string;
  and(dst: string, a: string, b: string): string;
  andImm(dst: string, src: string, value: number): string;
  or(dst: string, a: string, b: string): string;
  xor(dst: string, a: string, b: string): string;
  not(dst: string, a: string): string;
  shl(dst: string, a: string, b: string): string;
  shlImm(dst: string, src: string, bits: number): string;
  shr(dst: string, a: string, b: string): string;
  shrImm(dst: string, src: string, bits: number): string;
  ushr(dst: string, a: string, b: string): string;
  ushrImm(dst: string, src: string, bits: number): string;
  xorImm(dst: string, a: string, value: number): string;
  /**
   * Lane de double em d0/d1 (ver F64LaneBackend). `hasF64Lane` e falso no armv7: o emitter
   * mantem os helpers de Value. Os metodos abaixo lancam sem lane.
   */
  readonly hasF64Lane: boolean;
  /** An address of the system may be wider than 47 bits: Android marks the high byte, and Linux on arm64 uses 48 bits. */
  readonly hasWideAddresses: boolean;
  f64Push(): void;
  f64Pop(reg: 0 | 1): void;
  f64Move01(): void;
  f64FromGpr(gpr: string): void;
  /** gpr = trunc(d0) (inteiro de 64 bits); so valido para |d0| < 2^63 (o chamador testa a faixa). */
  f64ToInt64(gpr: string): void;
  f64Load(base: string, offset: number): void;
  f64LoadStatic(label: string, offset: number, reg: 0 | 1): void;
  f64Arith(op: F64ArithOp): void;
  f64Unary(op: F64UnaryOp): void;
  f64MinMax(op: string): void;
  f64Compare(dst: string, op: F64CompareOp): string;
  cmp(dst: string, a: string, b: string, op: string): string;
  branchCmp(a: string, b: string, op: string, label: string): void;
  enterFrame(localBytes: number): void;
  leaveFrame(): void;
  emitGlobalFunction(symbol: string): void;
  /** Appends finished instructions and labels, as they are. */
  emitLines(added: readonly string[]): void;
  /** `symbol` as the object format spells it. */
  spellSymbol(symbol: string): string;
  emitRuntimeStrcat(): void;
  /** Emits `ntsc_apply_call` (calls with a run-time argument list); `minArgCount` see ApplyCallLayout. */
  emitRuntimeApplyCall(minArgCount: number): void;
  /** Emits `ntsc_value_to_array_index` (needs the number helpers). */
  emitRuntimeArrayIndexHelper(): void;
  emitRuntimeStrslice(): void;
  emitRuntimeNumberHelpers(): void;
  emitRuntimeCryptoHelpers(): void;
  emitRuntimePerformanceHelpers(): void;
  emitRuntimePerformanceNowHelper(): void;
  ret(): string;
  retValue(reg: string): string;
  /**
   * Labels around what never changes nor goes away in .data: [start, end) holds the shapes and the strings,
   * [strings, end) only the strings. Marks them for emission; an address inside identifies its text for good.
   */
  constantData(): { start: string; strings: string; end: string };
  /** Add string to .data section. Returns label for writeStdout. */
  addData(content: string): string;
  /** Emit write(1, buf, len) syscall. Use label from addData. */
  writeStdout(bufLabel: string, len: number): void;
  /** Emit itoa + write for register value (decimal). */
  writeStdoutNumber(reg: string, stream?: OutputStream): void;
  /** Reserve BSS (uninitialized) memory. Returns label for loadMem/storeMem. */
  addBss(label: string, size: number): string;
  /** Load 64-bit value from memory at label into dst reg. */
  loadMem(dst: string, label: string): void;
  /** Store 64-bit value from src reg to memory at label. */
  storeMem(label: string, src: string): void;
  /** Jump to label if reg is non-zero. */
  jumpIfNonZero(reg: string, label: string): void;
  /** Branch on a raw zero without allocating a temporary comparison value. */
  jumpIfZero(reg: string, label: string, reach?: "conditional"): void;
  /** Unconditional jump to label. */
  jump(label: string): void;
  /** Emit a code label (for jumps). */
  emitLabel(label: string): void;
  /** Emit call to external symbol. Return value in returnReg. */
  call(symbol: string): void;
  /** Emit write(1, ptr, len) for null-terminated string at ptr. */
  writeStdoutFromPtr(ptrReg: string, stream?: OutputStream): void;
  /** Add raw chunk to .data section (e.g. for object structures). */
  addCustomData(chunk: string): void;
  /**
   * Dado IMUTAVEL com relocacao (moldes que o codigo copia com `memcpy`): vai para uma secao
   * fora do intervalo de raizes do GC (`__DATA_CONST,__const` no Mach-O, `.data.rel.ro` no ELF), entao
   * nao e varrido a cada coleta. No Windows (COFF) cai em `addCustomData`. Nunca escreva nele.
   */
  addConstData(chunk: string): void;
  /** Data the code writes and the collector never has to read: a section of its own, outside the range of roots. */
  addUnscannedData(chunk: string): void;
  /**
   * Directives for one Value-sized SLOT of initialized data. Never write `.quad`
   * by hand: ARM32 has no 64-bit relocation at all (`.quad <symbol>` is an
   * assembler error) and, in the armv7 compat layout, a slot is still 8 bytes wide
   * while the Value inside it is 4 — so the slot is emitted as a little-endian
   * word pair. See documentation/history/armv7-port.md §2.2.
   */
  dataSlotInt(value: number): string;
  /** One slot holding the address of `label`. */
  dataSlotPtr(label: string): string;
  /** Eight bytes of raw f64 bits (`0x...`), whatever the slot size is. */
  dataF64Bits(hexBits: string): string;
  /** `.p2align` directive matching the slot size. */
  dataSlotAlign(): string;

  loadGlobalAddress(dst: string, label: string): void;
  /** Address of a generated public C ABI entry, rather than its private body. */
  loadHostFunctionAddress(dst: string, symbol: string): void;
  callReg(reg: string): void;
  reserveOutgoingStackArgs(slotCount: number): void;
  releaseOutgoingStackArgs(slotCount: number): void;
  storeOutgoingStackArg(index: number, src: string): void;
  storeOutgoingFloatStackArg(
    index: number,
    baseReg: string,
    offset: number,
    bits: 32 | 64,
  ): void;
  loadIncomingStackArg(dst: string, index: number): void;
  loadIncomingStackArgDyn(dst: string, indexReg: string): void;
  reserveCallInfo(): void;
  storeCallInfo(slot: 0 | 1, src: string): void;
  bindCallInfo(outgoingSlotCount: number): void;
  releaseCallInfo(): void;
  stashCallInfo(thisOffset: number, argcOffset: number): void;
  storeFloatReturn(baseReg: string, offset: number, bits: 32 | 64): void;
  loadFloatArg(index: number, baseReg: string, offset: number, bits: 32 | 64): void;
  storeFloatArg(index: number, baseReg: string, offset: number, bits: 32 | 64): void;
  promoteFloatReturnF32ToF64(): void;
  /** Ver ArchBackend.softFloatAbi. */
  readonly softFloatAbi: boolean;
  moveFloatReturnFromCore(bits: 32 | 64): void;
  loadFromReg(dst: string, baseReg: string, offset: number): void;
  storeToReg(baseReg: string, offset: number, src: string): void;
  loadFromRegSized(
    dst: string,
    baseReg: string,
    offset: number,
    bytes: 1 | 2 | 4 | 8,
    signed: boolean,
  ): void;
  storeToRegSized(
    baseReg: string,
    offset: number,
    src: string,
    bytes: 1 | 2 | 4 | 8,
  ): void;
  emitCountedLoop(params: {
    start: number;
    end: number;
    step: number;
    compare: "lt" | "le" | "gt" | "ge";
    loopLabel: string;
    endLabel: string;
  }): void;
  allocHeap(dst: string, payloadBytes: number): string;
  initHeapHeader(
    base: string,
    kind: number,
    flags: number,
    shapeLabel: string | null,
    size: number,
  ): void;
  loadHeapKind(dst: string, base: string): string;
  loadHeapFlags(dst: string, base: string): string;
  loadHeapValueKind(dst: string, base: string): string;
  loadHeapShape(dst: string, base: string): string;
  loadHeapSize(dst: string, base: string): string;
  storeHeapSize(base: string, src: string): void;
  loadStringLength(dst: string, base: string): string;
  loadStringDataPtr(dst: string, base: string): string;
  // Array indirect-data-pointer ops (new growable array layout)
  loadArrayCapacity(dst: string, base: string): string;
  storeArrayCapacity(base: string, src: string): void;
  loadArrayDataPtr(dst: string, base: string): string;
  storeArrayDataPtr(base: string, src: string): void;
  loadArrayElem(dst: string, base: string, index: number): string;
  storeArrayElem(base: string, index: number, src: string): void;
  loadArrayElemDyn(dst: string, base: string, indexReg: string): string;
  storeArrayElemDyn(base: string, indexReg: string, src: string): void;
  allocRaw(dst: string, bytes: number): string;
  allocRawDyn(dst: string, bytesReg: string): string;
  loadHeapSlot(dst: string, base: string, index: number): string;
  loadHeapSlotDyn(dst: string, base: string, indexReg: string): string;
  loadShapeKeyPtrDyn(dst: string, shapeBase: string, indexReg: string): string;
  /** Goes to `hit` when `value` is a reference to a heap object of this kind; changes no register the caller holds. */
  jumpIfKind(value: string, kind: number, hit: string): void;
  /** Goes to `label` when the two words compare so; `b` as a number is from 0 to 4095. 64-bit targets only, like the two below. */
  jumpIfCompare(a: string, b: string | number, condition: BranchCondition, label: string): void;
  /** Goes to `label` when any of these low bits is on, or when none is. */
  jumpIfBits(value: string, bits: 1 | 7, on: boolean, label: string): void;
  /** Goes to `label` when both values are integers in the word, or when either is not. */
  jumpIfInts(a: string, b: string, both: boolean, label: string): void;
  /** Whether the target has `readAtSite` and `writeAtSite`. */
  propertySites: boolean;
  /**
   * A property whose name is a constant, read (written) through what this place of the program remembers: a pair of
   * words at `site`, the last shape seen here and the byte offset of the property in it. Goes to `miss`, with every
   * register as it was, for a value that is not a reference and for an object of another shape.
   */
  readAtSite(dst: string, object: string, site: string, miss: string): void;
  writeAtSite(object: string, src: string, site: string, miss: string): void;
  loadShapeKeyValueDyn(dst: string, shapeBase: string, indexReg: string): string;
  storeHeapSlot(base: string, index: number, src: string): void;
  storeHeapSlotDyn(base: string, indexReg: string, src: string): void;
  loadFieldSlot(dst: string, base: string, byteOffset: number): string;
  storeFieldSlot(base: string, byteOffset: number, src: string): void;
  testPresenceBit(
    dstFlag: string,
    base: string,
    presenceWordOffset: number,
    bitIndex: number,
  ): string;
  setPresenceBit(base: string, presenceWordOffset: number, bitIndex: number): void;
  clearPresenceBit(base: string, presenceWordOffset: number, bitIndex: number): void;
  cmpHeapShape(dstFlag: string, base: string, shapeLabel: string): string;
  /** Goes to `hit` when `value` is a heap object of that shape, to `miss` when it is not a reference; falls through for another shape. */
  branchOnHeapShape(value: string, shapeLabel: string, hit: string, miss: string): void;
  allocStringObjectFromPtrLen(dst: string, ptrReg: string, lenReg: string): string;
  resetRegisterState(): void;

  emit(): string;
}

/** These GC seams belong to the generated runtime, not to the host C ABI. */
const PRIVATE_RUNTIME_CALLS: ReadonlySet<string> = new Set(["ntsc_gc_page_alloc", "ntsc_gc_page_free", "ntsc_gc_capture_registers", "ntsc_gc_query_stack_bounds", "ntsc_gc_clock_gettime"]);
const NTSC_MEMORY_SNAPSHOT_ALLOCATIONS = "_ntsc_memory_snapshot_allocations";
const NTSC_MEMORY_SNAPSHOT_BYTES = "_ntsc_memory_snapshot_bytes";
const NTSC_MEMORY_SNAPSHOT_HEAP_ALLOCATIONS = "_ntsc_memory_snapshot_heap_allocations";
const NTSC_MEMORY_SNAPSHOT_HEAP_BYTES = "_ntsc_memory_snapshot_heap_bytes";
const NTSC_MEMORY_SNAPSHOT_RAW_ALLOCATIONS = "_ntsc_memory_snapshot_raw_allocations";
const NTSC_MEMORY_SNAPSHOT_RAW_BYTES = "_ntsc_memory_snapshot_raw_bytes";
const NTSC_GC_CYCLES = "_ntsc_gc_cycles";
const NTSC_GC_COLLECTED_BYTES = "_ntsc_gc_collected_bytes";
/** How many times the program was entered from the outside: what a collection halfway through its mark asks before it goes on. */
const NTSC_HOST_ENTRIES = "_ntsc_host_entries";
const NTSC_HOST_ENTERED = "ntsc_host_entered";
const NTSC_GC_ROOTS_START = "_ntsc_gc_roots_start";
const NTSC_GC_ROOTS_END = "_ntsc_gc_roots_end";
// Live-set counters: only the self-hosted (TS) GC path defines these in the
// image (the C runtime owns them otherwise, and the host-malloc fallback does
// not track a live set at all).
const NTSC_MEMORY_SNAPSHOT_LIVE_ALLOCATIONS = "_ntsc_memory_snapshot_live_allocations";
const NTSC_MEMORY_SNAPSHOT_LIVE_BYTES = "_ntsc_memory_snapshot_live_bytes";

const NTSC_ALLOC_HEAP_SYMBOL = "ntsc_alloc_heap";
const NTSC_ALLOC_RAW_SYMBOL = "ntsc_alloc_raw";
// Value-ABI entry points of the self-hosted GC kernel that the alloc spill
// shims tail into (bytes tagged on entry, payload Value untagged on return).
const NTSC_GC_ALLOC_HEAP_IMPL_SYMBOL = "ntsc_gc_alloc_heap_impl";
const NTSC_GC_ALLOC_RAW_IMPL_SYMBOL = "ntsc_gc_alloc_raw_impl";
const NTSC_GC_COLLECT_SYMBOL = "ntsc_gc_collect";

export function build(options: {
  arch: Arch;
  platform?: AsmPlatform;
  iosDeploymentTarget?: string;
  format?: AsmObjectFormat;
  artifactMode?: ArtifactMode;
  selfHostGc?: boolean;
  /** Told of each symbol that `call` and `loadGlobalAddress` write. */
  onSymbol?: (symbol: string) => void;
}): AssemblyBuilder {
  const { arch, onSymbol } = options;
  const target: AsmTarget = {
    platform: options.platform ?? DEFAULT_ASM_TARGET.platform,
    iosDeploymentTarget: options.iosDeploymentTarget,
    format: options.format ?? DEFAULT_ASM_TARGET.format,
    artifactMode: options.artifactMode ?? DEFAULT_ASM_TARGET.artifactMode,
    selfHostGc: options.selfHostGc ?? false,
  };
  const backend = getBackend(arch, target);
  const lines: string[] = [];
  // `post/` apaga linhas deixando "" (o comprimento de `lines` nomeia rotulos); so entao `emit()` as descarta
  let postPassRemovedLines = false;
  const dataChunks: string[] = [];
  const stringChunks: string[] = [];
  let constantDataMarked = false;
  // Desvio sobre um flag que MORRE ali (o helper que chama sabe que o proximo uso e uma escrita): o backend funde
  // `cset` + `cbnz` num `b.cond` direto nos flags do `cmp` (arm64; os demais backends nao tem `fuseFlagBranch`).
  const branchOnDeadFlag = (reg: string, label: string): void => {
    backend.jumpIfNonZero(lines, reg, label);
    backend.fuseFlagBranch?.(lines, reg);
  };
  const constChunks: string[] = [];
  const unscannedChunks: string[] = [];
  const bssChunks: string[] = [];
  const isLocalSymbol = (label: string): boolean => label.startsWith(".") || label.startsWith("L_");
  const isExportedSharedSymbol = (label: string): boolean => {
    const logical = label.startsWith("_") && !label.startsWith("__") ? label.slice(1) : label;
    return isExportedSharedSymbolByPolicy(logical, true);
  };
  const shouldHideSharedSymbol = (label: string): boolean =>
    target.platform === "android" &&
    target.artifactMode === "shared" &&
    !isLocalSymbol(label) &&
    !isExportedSharedSymbol(label);
  let dataIndex = 0;
  // Intern identical immutable C-string constants to a single label/pointer.
  // Safe (read-only data) and enables a pointer-equality fast path in the runtime
  // string helpers: string-literal values carry the .asciz address directly
  // (string-core), so two values of the same literal now share a data pointer.
  const dataStringCache = new Map<string, string>();
  let itoaIndex = 0;
  let wspIndex = 0;
  let valueHelperIndex = 0;
  let memoryTelemetryBssAdded = false;
  let memoryTelemetryHelpersNeeded = false;
  let memoryTelemetryHelpersEmitted = false;
  let memoryTelemetryHeapWrapperNeeded = false;
  let memoryTelemetryRawWrapperNeeded = false;
  const usesSharedGcRuntime = target.selfHostGc === true ||
    target.artifactMode === "shared" &&
    (target.platform === "android" || target.platform === "darwin" || target.platform === "ios" || target.platform === "ios-simulator" || target.platform === "windows");
  // Self-hosted GC: the TS kernel (runtime/gc/kernel.ts) provides every GC
  // symbol, so the asm builder — not the (now-dropped) C runtime — must define
  // the alloc spill shims and the 10 telemetry BSS counters.
  const useTsGcRuntime = usesSharedGcRuntime && target.selfHostGc === true;
  /** The stack bounds and the pages come from the same calls on Linux and on Android. */
  const isLinuxKernel = target.platform === "android" || target.platform === "linux";

  const numTempRegs = backend.tempRegs.length;
  const numVarRegs = backend.varRegCount ?? Math.max(1, Math.floor(numTempRegs / 2));
  // NTSC_ASM_SIM_TEMP_LIMIT / NTSC_ASM_SIM_SCRATCH_LIMIT (diagnostics only, default
  // OFF): shrink the temp pool and the reserveInternalTemp scratch pool down to a
  // narrower target's width, so the ARM32 register pressure (tempLimit 4 and scratch
  // {r0-r3} vs 9 and {x0-x7} on arm64) surfaces on the FAST host matrix instead of on
  // the POS device. Pair with NTSC_ASM_TEMP_DEBUG=throw. See documentation/armv7-port.
  // Truthiness, not definedness: an empty var must NOT arm it (same trap the
  // NTSC_ASM_DEADSCAN_* gate below documents).
  const readSimLimit = (name: string): number | undefined => {
    const raw = process.env[name] || undefined;
    if (raw === undefined) return undefined;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(`[ts-native-asm] ${name} must be a positive integer (got ${raw})`);
    }
    return parsed;
  };
  const simTempLimit = readSimLimit("NTSC_ASM_SIM_TEMP_LIMIT");
  const tempLimit =
    simTempLimit === undefined
      ? numTempRegs - numVarRegs
      : Math.min(simTempLimit, numTempRegs - numVarRegs);

  const tempPoolRegs = backend.tempRegs.slice(0, tempLimit);
  // Temp pool: a bump counter whose releaseTemp only pops the LIFO top. This
  // looks like a leak (out-of-order releases never return their register) and
  // it IS one — but the emitter DEPENDS on it: dozens of call sites release a
  // temp while the value is still read further down the emitted control flow
  // (jump targets emitted after the release). Honouring those releases — any
  // free-list, LIFO or LRU, or a "recycle a dead register" policy on
  // exhaustion — hands a live register to the next allocation and silently
  // miscompiles (repro: fixtures/checks/classes/class_extends_chain_unbound.ts
  // SIGSEGVs; the first bad deviation is the emitPropertyRead inside
  // maybeBindMethodCall, expr.ts ~3421). So the allocation ORDER stays exactly
  // as it always was; what is added is bookkeeping: heldTemps tracks which
  // registers are formally held so NTSC_ASM_TEMP_DEBUG=warn|throw can report
  // REAL exhaustion (> tempLimit simultaneously held), which is where live
  // registers get clobbered for real. The premature-release sites are tracked
  // as debt.
  //
  // NTSC_ASM_DEADSCAN_FROM/_TO/_TRACE (diagnostics only, default OFF) let a
  // bisection deviate from the legacy order on a chosen window of exhaustion
  // events to locate those use-after-release sites.
  let tempIndex = 0;
  let exhaustCount = 0;
  const heldTemps = new Set<string>();
  const heldSites = new Map<string, string>();

  const trackAlloc = (reg: string): void => {
    heldTemps.add(reg);
    if (process.env.NTSC_ASM_TEMP_DEBUG) {
      heldSites.set(reg, (new Error().stack ?? "").split("\n").slice(3, 6).join(" | "));
    }
  };

  const requireF64Lane = (): F64LaneBackend => {
    if (backend.f64Lane === undefined) throw new Error(`[ts-native-asm] ${arch}: sem lane de double em registrador`);
    return backend.f64Lane;
  };

  // Inside a frame a register is a VIRTUAL one, new at every request: two values never share a name, whenever the emitter
  // releases them. `leaveFrame()` gives each a physical register or a place in the frame (`post/register-allocation.ts`), so
  // the pool below, which hands out a register still in use when it wraps, is only for code out of a frame and for the
  // targets with no allocation yet. `NTSC_ASM_ALLOC=0` turns it off, to compare.
  const allocation = process.env.NTSC_ASM_ALLOC === "0" ? null : arch === "arm64" ? arm64Allocation : arch === "x86_64" ? x86_64Allocation(target.platform === "windows") : null;
  const wordBranches = (): "arm64" | "x86_64" => {
    if (arch === "arm64" || arch === "x86_64") return arch;
    throw new Error(`[ts-native-asm] no jump that compares in place on ${arch}`);
  };
  const inVirtualFrame = (): boolean => allocation !== null && varSpillFrames.length > 0;
  let virtualIndex = FIRST_VIRTUAL;
  /** O que está guardado com `push` na função em curso, do mais antigo ao mais novo. */
  const pushed: string[] = [];
  const nextVirtual = (): string => `${arch === "x86_64" ? "%v" : "x"}${String(virtualIndex++)}`;

  const nextTemp = (): string => {
    if (inVirtualFrame()) return nextVirtual();
    if (tempIndex < tempLimit) {
      const reg = tempPoolRegs[tempIndex++];
      if (!reg) throw new Error("No temp registers available");
      trackAlloc(reg);
      return reg;
    }
    const exhaustSeq = exhaustCount++;
    // Truthiness, not definedness: `NTSC_ASM_DEADSCAN_FROM=` (empty — the usual
    // "disable" idiom, and what `export X=$UNSET` produces) must NOT arm the
    // deviation. Number("") is 0, so a definedness gate here silently turned it
    // fully ON and miscompiled every build that inherited an empty var.
    const dsFrom = process.env.NTSC_ASM_DEADSCAN_FROM || undefined;
    const dsTo = process.env.NTSC_ASM_DEADSCAN_TO || undefined;
    if (dsFrom !== undefined || dsTo !== undefined) {
      const allowed =
        (dsFrom === undefined || exhaustSeq >= Number(dsFrom)) &&
        (dsTo === undefined || exhaustSeq < Number(dsTo));
      if (allowed) {
        for (let i = 0; i < tempLimit; i++) {
          const cand = tempPoolRegs[(tempIndex + i) % tempLimit]!;
          if (!heldTemps.has(cand)) {
            if (i > 0 && process.env.NTSC_ASM_DEADSCAN_TRACE) {
              console.error(
                `[deadscan] seq=${exhaustSeq} legacy=${tempPoolRegs[tempIndex % tempLimit]} picked=${cand} at:\n` +
                  (new Error().stack ?? "").split("\n").slice(2, 7).join("\n"),
              );
            }
            tempIndex++;
            trackAlloc(cand);
            return cand;
          }
        }
      }
    }
    // Legacy round-robin. If the register handed out is still formally held,
    // this is a genuine over-subscription: the caller gets a LIVE register.
    const reg = tempPoolRegs[tempIndex++ % tempLimit];
    if (!reg) throw new Error("No temp registers available");
    const tempDebug = process.env.NTSC_ASM_TEMP_DEBUG;
    if (tempDebug && heldTemps.has(reg)) {
      const site = (new Error().stack ?? "").split("\n").slice(2, 8).join("\n");
      const msg =
        `[ts-native-asm] temp pool over-subscribed: ${reg} is still held ` +
        `(${heldTemps.size}/${tempLimit} held) and is being handed out again at:\n${site}\n` +
        `  ${reg} was allocated at: ${heldSites.get(reg) ?? "?"}`;
      if (tempDebug === "throw") throw new Error(msg);
      console.error(msg);
    }
    trackAlloc(reg);
    return reg;
  };

  const releasePoolTemp = (reg: string): void => {
    if (inVirtualFrame()) return;
    // Var reg no topo LIFO: devolve o slot de var (nao e temp do pool).
    if (!tempPoolRegs.includes(reg) && releaseVarReg(reg)) return;
    if (tempPoolRegs[(tempIndex - 1) % tempLimit] !== reg) {
      // Out-of-order release: the counter does NOT rewind, so the slot stays
      // taken. Keeping the register in heldTemps is deliberate — it is exactly
      // the released-but-still-occupying case, and dropping it here would make
      // the re-issue at the wrap invisible to NTSC_ASM_TEMP_DEBUG (which is the
      // detector for the F3 failure class). Registers only leave heldTemps when
      // the slot genuinely returns to the pool.
      return;
    }
    tempIndex--;
    heldTemps.delete(reg);
  };

  let varRegIndex = 0;
  const varRegAt = (i: number): string => backend.tempRegs[numTempRegs - numVarRegs + (i % numVarRegs)]!;
  // Release LIFO de var regs. O emitter JA chama releaseTemp(varReg) na ordem certa em
  // dezenas de sites (ex.: emitConcatPointers) — mas releasePoolTemp so reconhecia
  // temps do pool, entao era no-op e o var reg ficava ocupado ate o reset da
  // statement. Numa concatenacao em cadeia isso acumulava 234 var regs vivos com 3
  // disponiveis (medido no app POS em armv7), reentregando o primeiro em silencio.
  // Devolver o topo LIFO faz a intencao que ja estava no codigo virar realidade.
  // SPILL de var regs (so alvos estreitos — backend.varRegSpill). Quando os var regs
  // fisicos acabam, o proximo allocVarReg reutiliza o registrador do slot mais
  // antigo, mas SALVA o valor dele na pilha antes (`push R`), e o release LIFO do
  // dono novo o RESTAURA (`pop R`). O dono antigo volta a ver seu valor no mesmo
  // registrador. Correto porque o uso e aninhado (o novo e alocado depois e
  // liberado antes); onde nao for aninhado o emitter ja estava errado no arm64.
  // O que faz isso ser necessario: o ARM32 tem 7 registradores para temps+vars
  // contra 17 do arm64, e uma unica concat de strings pede 6 vars. Nenhuma divisao
  // de 7 fecha — precisa de memoria.
  // Spill vai para SLOTS FIXOS do frame, nao para a pilha: o emitter faz push/pop
  // proprios entre allocVarReg e o release do var reg, e um spill na pilha
  // quebrava o aninhamento (um `str r8` meu ficava orfao e o `ldr r9` do emitter
  // pegava o valor errado — crash real em borderRadiusCornersFromValue). A area de
  // spill fica ABAIXO de tudo que o emitter usa: enterFrame e corrigido ao fechar
  // a funcao para reservar exatamente o maior numero de slots observado, e os
  // slots sao enderecados por
  // [frameReg - localBytes - (i+1)*slotSize]. Reentrancia: cada chamada tem seu
  // frame, entao recursao e segura.
  interface VarSpillFrame {
    localBytes: number;
    maxSpillSlots: number;
    prologueStart: number;
    prologueEnd: number;
  }
  const varSpillFrames: VarSpillFrame[] = [];
  const activeVarSpillFrame = (): VarSpillFrame => {
    const frame = varSpillFrames[varSpillFrames.length - 1];
    if (!frame) {
      throw new Error("[ts-native-asm] var reg spill requires an active frame");
    }
    return frame;
  };
  const varSpillSlot: Array<number | null> = []; // por indice de alocacao: slot de spill ou null
  let varSpillNext = 0;
  const spillOffset = (slotIdx: number): number =>
    -(activeVarSpillFrame().localBytes + (slotIdx + 1) * backend.slotSize);
  const releaseVarReg = (reg: string): boolean => {
    // So em alvos com varRegSpill: no arm64/x86_64 o release continua no-op (como
    // sempre foi) e a emissao fica byte-identica. O release so tem sentido junto
    // com o spill — e o que fecha o ciclo.
    if (!backend.varRegSpill) return false;
    if (varRegIndex === 0 || varRegAt(varRegIndex - 1) !== reg) return false;
    varRegIndex--;
    const slot = varSpillSlot.pop() ?? null;
    if (process.env.NTSC_ASM_VAR_TRACE) lines.push(`@ var-release ${reg} idx=${varRegIndex} slot=${slot}`);
    if (slot !== null) {
      // Restaura o valor do dono antigo do mesmo registrador fisico.
      backend.loadFromReg(lines, reg, backend.frameReg, spillOffset(slot), nextTemp);
      varSpillNext = slot;
    }
    return true;
  };
  const nextVarReg = (): string => {
    if (inVirtualFrame()) return nextVirtual();
    const idx = numTempRegs - numVarRegs + (varRegIndex % numVarRegs);
    const reg = backend.tempRegs[idx];
    if (!reg) throw new Error("No var registers available");
    const overflow = varRegIndex >= numVarRegs;
    varRegIndex++;
    if (overflow && process.env.NTSC_ASM_VAR_DEBUG) {
      const msg = `[ts-native-asm] var regs over-subscribed: ${varRegIndex}/${numVarRegs} in one statement at:\n` +
        (new Error().stack ?? "").split("\n").slice(2, 7).join("\n");
      if (process.env.NTSC_ASM_VAR_DEBUG === "throw") throw new Error(msg);
      console.error(msg);
    }
    if (process.env.NTSC_ASM_VAR_TRACE) {
      lines.push(`@ var-alloc ${reg} idx=${varRegIndex - 1}${overflow ? ` SPILL slot=${varSpillNext}` : ""} at ${(new Error().stack ?? "").split("\n").slice(3, 6).map((l) => l.trim().replace(/^at /, "").replace(/\(.*\/([^/]+)\)$/, "$1")).join(" < ")}`);
    }
    if (overflow && backend.varRegSpill) {
      const slot = varSpillNext++;
      const frame = activeVarSpillFrame();
      frame.maxSpillSlots = Math.max(frame.maxSpillSlots, varSpillNext);
      backend.storeToReg(lines, backend.frameReg, spillOffset(slot), reg, nextTemp);
      varSpillSlot.push(slot);
    } else {
      varSpillSlot.push(null);
    }
    return reg;
  };

  const inverseCmp = (op: "lt" | "le" | "gt" | "ge"): "lt" | "le" | "gt" | "ge" => {
    switch (op) {
      case "lt":
        return "ge";
      case "le":
        return "gt";
      case "gt":
        return "le";
      case "ge":
        return "lt";
    }
  };

  // Todo o layout de objeto deriva de slotSize — nada de 8 literal daqui pra baixo.
  // Em arm64/x86_64 slotSize é 8 e estes valores são exatamente os de sempre
  // (0/8/16/24/32); o porte armv7 é quem muda o parâmetro.
  const SLOT = backend.slotSize;
  const HEAP_KIND_OFFSET = 0;
  const HEAP_FLAGS_OFFSET = SLOT;
  const HEAP_SHAPE_OFFSET = SLOT * 2;
  const HEAP_SIZE_OFFSET = SLOT * 3;
  const HEAP_PAYLOAD_OFFSET = SLOT * 4;
  const VALUE_TAG_MASK = 0x7;
  const VALUE_INT_TAG = 0x1;
  const VALUE_UNDEFINED = 0x02;
  const VALUE_NULL = 0x0a;
  const VALUE_FALSE = 0x12;
  const VALUE_TRUE = 0x1a;
  const VALUE_NAN = 0x22;
  const VALUE_POS_INFINITY = 0x2a;
  const VALUE_NEG_INFINITY = 0x32;
  const HEAP_KIND_STRING = 5;
  const HEAP_KIND_NUMBER = 6;

  const ensureMemoryTelemetryBss = (): void => {
    if (memoryTelemetryBssAdded) return;
    // The C shared runtime owns these symbols — unless we self-host the GC in
    // TS, in which case the asm builder is the sole definer.
    if (usesSharedGcRuntime && !useTsGcRuntime) {
      memoryTelemetryBssAdded = true;
      return;
    }
    const fields = [
      NTSC_MEMORY_SNAPSHOT_ALLOCATIONS,
      NTSC_MEMORY_SNAPSHOT_BYTES,
      NTSC_MEMORY_SNAPSHOT_HEAP_ALLOCATIONS,
      NTSC_MEMORY_SNAPSHOT_HEAP_BYTES,
      NTSC_MEMORY_SNAPSHOT_RAW_ALLOCATIONS,
      NTSC_MEMORY_SNAPSHOT_RAW_BYTES,
      // Live-set counters exist only in the self-hosted GC image; the kernel
      // caches their addresses via foreign.symbolAddress.
      ...(useTsGcRuntime
        ? [NTSC_MEMORY_SNAPSHOT_LIVE_ALLOCATIONS, NTSC_MEMORY_SNAPSHOT_LIVE_BYTES, NTSC_HOST_ENTRIES]
        : []),
      NTSC_GC_CYCLES,
      NTSC_GC_COLLECTED_BYTES,
    ];
    for (const field of fields) {
      if (!shouldHideSharedSymbol(field)) {
        bssChunks.push(`.globl ${field}`);
        if (target.platform === "android" && target.artifactMode === "shared") {
          bssChunks.push(`.hidden ${field}`);
        }
      }
      bssChunks.push(`.p2align 4`);
      bssChunks.push(`${field}:`);
      bssChunks.push(`  .space 8`);
    }
    memoryTelemetryBssAdded = true;
  };

  const emitIncrementMemoryCounter = (label: string, amountReg: string): void => {
    const current = reserveInternalTemp([amountReg, backend.returnReg]);
    const next = reserveInternalTemp([amountReg, backend.returnReg, current.reg]);
    backend.loadMem(lines, current.reg, label, nextTemp);
    backend.add(lines, next.reg, current.reg, amountReg);
    backend.storeMem(lines, label, next.reg, nextTemp);
    releaseInternalTemp(next.reg);
    releaseReservedTemps(next.skipped);
    releaseInternalTemp(current.reg);
    releaseReservedTemps(current.skipped);
  };

  const emitIncrementMemoryCounterByOne = (label: string, oneReg: string): void => {
    backend.movImm(lines, oneReg, 1);
    emitIncrementMemoryCounter(label, oneReg);
  };

  const emitMemoryAllocationWrapper = (
    symbol: string,
    allocationCountLabel: string,
    byteCountLabel: string,
  ): void => {
    const bytesSlotOffset = -8;
    const returnReg = backend.returnReg;
    const doneLabel = `.L_${symbol}_done`;
    const countLabel = `.L_${symbol}_count`;
    const oneReg = reserveInternalTemp([returnReg]);
    const bytesReg = reserveInternalTemp([returnReg, oneReg.reg]);

    backend.emitGlobalFunction(lines, symbol);
    backend.enterFrame(lines, 16);
    backend.storeToReg(lines, backend.frameReg, bytesSlotOffset, backend.argRegs[0]!, nextTemp);
    backend.call(lines, "malloc");
    backend.jumpIfNonZero(lines, returnReg, countLabel);
    backend.jump(lines, doneLabel);
    backend.emitLabel(lines, countLabel);
    emitIncrementMemoryCounterByOne(NTSC_MEMORY_SNAPSHOT_ALLOCATIONS, oneReg.reg);
    backend.loadFromReg(lines, bytesReg.reg, backend.frameReg, bytesSlotOffset, nextTemp);
    emitIncrementMemoryCounter(NTSC_MEMORY_SNAPSHOT_BYTES, bytesReg.reg);
    emitIncrementMemoryCounterByOne(allocationCountLabel, oneReg.reg);
    backend.loadFromReg(lines, bytesReg.reg, backend.frameReg, bytesSlotOffset, nextTemp);
    emitIncrementMemoryCounter(byteCountLabel, bytesReg.reg);
    backend.emitLabel(lines, doneLabel);
    backend.leaveFrame(lines);
    backend.ret(lines);

    releaseInternalTemp(bytesReg.reg);
    releaseReservedTemps(bytesReg.skipped);
    releaseInternalTemp(oneReg.reg);
    releaseReservedTemps(oneReg.skipped);
  };

  const emitHostAllocationFallback = (symbol: string): void => {
    backend.emitGlobalFunction(lines, symbol);
    if (arch === "arm64") {
      lines.push("stp x29, x30, [sp, #-16]!");
      lines.push("mov x29, sp");
      backend.call(lines, "malloc");
      lines.push("ldp x29, x30, [sp], #16");
      backend.ret(lines);
      return;
    }
    if (arch === "armv7") {
      lines.push("push {r11, lr}");
      lines.push("mov r11, sp");
      backend.call(lines, "malloc");
      lines.push("pop {r11, lr}");
      backend.ret(lines);
      return;
    }
    // On x86_64 the caller's `call` left the stack 8 bytes off.
    if (arch === "x86_64") lines.push("subq $8, %rsp");
    backend.call(lines, "malloc");
    if (arch === "x86_64") lines.push("addq $8, %rsp");
    backend.ret(lines);
  };

  // Self-hosted GC alloc spill shim: o codigo gerado chama ntsc_alloc_heap/_raw
  // com uma contagem de bytes CRUA e espera um ponteiro CRU de volta.
  //
  // O shim taggeava o tamanho aqui ((n << 3) | 1) porque o impl TS falava o
  // value ABI. O modulo do GC virou `"use raw"` e isso deixou de valer: num
  // modulo raw o wrapper NAO converte parametro nenhum (statements-functions.ts,
  // "raw-return/raw-param sao satisfeitos por construcao"), entao o corpo lia a
  // palavra taggeada como numero cru e pedia 8n+1 bytes.
  //
  // Efeito medido antes do conserto (200 mil strings vivas, differencial que
  // cancela o overhead fixo): +498 bytes de heap por objeto para +64 bytes de
  // payload = fator 7,8x. Os impls agora declaram "raw-param" e o tamanho
  // atravessa cru — o emitter recusa "raw-param" fora de modulo raw, entao o
  // contrato fica verificado no build em vez de comentado.
  const emitTsGcAllocShim = (symbol: string, implSymbol: string): void => {
    backend.emitGlobalFunction(lines, symbol);
    if (arch === "arm64") {
      lines.push("stp x29, x30, [sp, #-16]!");
      lines.push("mov x29, sp");
      // NTSC_GC_STRESS=N (so em tempo de compilacao; desligado = nenhuma instrucao a mais): coleta a cada N
      // alocacoes, antes de alocar. A trava evita reentrada (o init do kernel e o proprio coletor alocam).
      const stressEvery = Number(process.env.NTSC_GC_STRESS ?? "0");
      if (Number.isInteger(stressEvery) && stressEvery > 0) {
        const state = `_ntsc_gc_stress_state_${symbol}`;
        bssChunks.push(".p2align 4", `${state}:`, "  .space 16");
        const skip = `.L_gc_stress_skip_${symbol}`;
        backend.loadGlobalAddress(lines, "x9", state);
        lines.push("ldr x10, [x9, #8]", `cbnz x10, ${skip}`); // dentro de uma coleta: nao conta
        lines.push("ldr x10, [x9]", "add x10, x10, #1", "str x10, [x9]");
        lines.push(`movz x11, #${stressEvery & 0xffff}`);
        if (stressEvery > 0xffff) lines.push(`movk x11, #${(stressEvery >>> 16) & 0xffff}, lsl #16`);
        lines.push("cmp x10, x11", `b.lo ${skip}`, "str xzr, [x9]", "movz x10, #1", "str x10, [x9, #8]");
        lines.push("str x0, [sp, #-16]!", "str x9, [sp, #-16]!");
        backend.call(lines, NTSC_GC_COLLECT_SYMBOL);
        lines.push("ldr x9, [sp], #16", "str xzr, [x9, #8]", "ldr x0, [sp], #16");
        lines.push(`${skip}:`);
      }
      backend.call(lines, implSymbol);
      lines.push("ldp x29, x30, [sp], #16");
      backend.ret(lines);
      return;
    }
    if (arch === "armv7") {
      lines.push("push {r11, lr}");
      lines.push("mov r11, sp");
      backend.call(lines, implSymbol);
      lines.push("pop {r11, lr}");
      backend.ret(lines);
      return;
    }
    // x86_64: arg0=%rdi, return=%rax. subq $8 realigns rsp to 16 before the call
    // (shim entry has rsp ≡ 8 mod 16 after the caller's `call`).
    lines.push("subq $8, %rsp");
    backend.call(lines, implSymbol);
    lines.push("addq $8, %rsp");
    backend.ret(lines);
  };

  const emitMemoryTelemetryHelpers = (): void => {
    if (!memoryTelemetryHelpersNeeded || memoryTelemetryHelpersEmitted) return;
    if (useTsGcRuntime) {
      // Both symbols are defined unconditionally: the woven kernel itself
      // allocates (transient handle boxes during init), and either shim may be
      // reached from generated code.
      emitTsGcAllocShim(NTSC_ALLOC_HEAP_SYMBOL, NTSC_GC_ALLOC_HEAP_IMPL_SYMBOL);
      emitTsGcAllocShim(NTSC_ALLOC_RAW_SYMBOL, NTSC_GC_ALLOC_RAW_IMPL_SYMBOL);
      memoryTelemetryHelpersEmitted = true;
      return;
    }
    if (usesSharedGcRuntime) {
      memoryTelemetryHelpersEmitted = true;
      return;
    }
    if (memoryTelemetryHeapWrapperNeeded) {
      emitHostAllocationFallback(NTSC_ALLOC_HEAP_SYMBOL);
    }
    if (memoryTelemetryRawWrapperNeeded) {
      emitHostAllocationFallback(NTSC_ALLOC_RAW_SYMBOL);
    }
    memoryTelemetryHelpersEmitted = true;
  };

  // ntsc_gc_capture_registers(buf): spill callee-saved integer registers + sp
  // into buf so a self-hosted (TS) conservative collector can scan them. Replaces
  // setjmp, which is not FFI-callable. Emitted whenever the program uses the
  // shared GC runtime (the TS GC reads this via foreign.symbolAddress). Leaf, no
  // frame. buf must hold >= 13 words (arm64) / 7 words (x86_64).
  const emitGcCaptureRegistersShim = (): void => {
    if (!usesSharedGcRuntime) return;
    backend.emitGlobalFunction(lines, "ntsc_gc_capture_registers");
    if (arch === "armv7") {
      // r4-r11 + sp + lr em slots de 8 bytes (o kernel varre o buffer de 8 em 8, e o
      // layout compat mantem esse passo). A palavra ALTA de cada slot e zerada: sem
      // isso o scan conservador leria lixo do slot anterior como candidato a ponteiro.
      lines.push("mov r1, #0");
      const regs = ["r4", "r5", "r6", "r7", "r8", "r9", "r10", "r11"];
      regs.forEach((reg, i) => {
        lines.push(`str ${reg}, [r0, #${i * 8}]`);
        lines.push(`str r1, [r0, #${i * 8 + 4}]`);
      });
      lines.push("mov r2, sp");
      lines.push("str r2, [r0, #64]");
      lines.push("str r1, [r0, #68]");
      lines.push("str lr, [r0, #72]");
      lines.push("str r1, [r0, #76]");
      lines.push("bx lr");
      return;
    }
    if (arch === "arm64") {
      lines.push(
        "stp x19, x20, [x0, #0]",
        "stp x21, x22, [x0, #16]",
        "stp x23, x24, [x0, #32]",
        "stp x25, x26, [x0, #48]",
        "stp x27, x28, [x0, #64]",
        "stp x29, x30, [x0, #80]",
        "mov x1, sp",
        "str x1, [x0, #96]",
        "ret",
      );
    } else {
      lines.push(
        "movq %rbx, 0(%rdi)",
        "movq %rbp, 8(%rdi)",
        "movq %r12, 16(%rdi)",
        "movq %r13, 24(%rdi)",
        "movq %r14, 32(%rdi)",
        "movq %r15, 40(%rdi)",
        "movq %rsp, 48(%rdi)",
        "ret",
      );
    }
  };

  // ntsc_gc_query_stack_bounds(buf): write the conservative stack-scan window
  // as two u64 words into buf — [stack_high @0, stack_size @8] with
  // stack_low = stack_high - stack_size — so the self-hosted (TS) GC can scan
  // [marker, stack_high]. Per-platform because the stack APIs differ:
  //   - darwin: the whole thread stack via pthread_self +
  //     pthread_get_stackaddr_np/_stacksize_np (macOS-only _np API).
  //   - android: the FULL active stack — [sp at call time, real stack top],
  //     real bounds via bionic pthread_getattr_np + pthread_attr_getstack. The
  //     low side gets 256 bytes of slack (clamped to the stack base) so the
  //     caller's register snapshot, captured one wrapper frame deeper, still
  //     falls inside the window; the high side is the real stack top (every
  //     page from sp up to the base is mapped, so scanning it is safe). The
  //     earlier sp + 64KB cap could sever live Values under deep render
  //     recursion + mid-render auto-GC (the scroll-stream crash: a mis-scanned
  //     GC magic 0x6e74736367637631 "ntscgcv1"). On failure (or sp outside the
  //     reported stack) buf stays [0, 0] and the kernel skips the stack scan.
  // C-ABI, void return, allocation-free: safe to call INSIDE a collect, so the
  // kernel queries it fresh on every collect (required on android, where the
  // window follows the current sp).
  // On the main thread of Android pthread_getattr_np reads the whole of /proc/self/maps, 5 to 10 ms in an app.
  // Its stack never moves and its pthread_t is never given to another thread, so arm64 and x86_64 ask once and
  // keep [pthread_self, base, size] in .L_ntsc_gc_main_stack.
  const emitGcQueryStackBoundsShim = (): void => {
    // Windows implements this OS seam in runtime/windows/ntsc_runtime.windows.c.
    if (target.platform === "windows") return;
    if (!usesSharedGcRuntime) return;
    if (isLinuxKernel && arch !== "armv7") lines.push(".section .bss", ".p2align 3", ".L_ntsc_gc_main_stack:", ".space 24", ".text");
    backend.emitGlobalFunction(lines, "ntsc_gc_query_stack_bounds");
    if (arch === "armv7") {
      // Mesma janela do arm64/android: [max(sp - 256, base), topo real da pilha],
      // via pthread_getattr_np + pthread_attr_getstack. Escreve dois slots de 8 bytes
      // (high @0, size @8) com a palavra alta zerada. Em falha o buffer fica [0, 0] e
      // o kernel pula o scan de pilha.
      lines.push("push {r4, r5, r6, r7, r8, lr}"); // 24 bytes, sp fica 8-alinhado
      lines.push("sub sp, sp, #80"); // attr @sp+0 (bionic: 24B), base @sp+64, size @sp+68
      lines.push("mov r4, r0"); // buf
      lines.push("add r5, sp, #104"); // sp do CHAMADOR (24 do push + 80 do sub)
      lines.push("mov r1, #0");
      lines.push("str r1, [r4]");
      lines.push("str r1, [r4, #4]");
      lines.push("str r1, [r4, #8]");
      lines.push("str r1, [r4, #12]");
      backend.call(lines, "pthread_self");
      lines.push("mov r1, sp"); // &attr
      backend.call(lines, "pthread_getattr_np");
      lines.push("cmp r0, #0");
      lines.push("bne .L_a7_qsb_done");
      lines.push("mov r0, sp");
      lines.push("add r1, sp, #64"); // &stack_base
      lines.push("add r2, sp, #68"); // &stack_size
      backend.call(lines, "pthread_attr_getstack");
      lines.push("cmp r0, #0");
      lines.push("bne .L_a7_qsb_done");
      lines.push("ldr r1, [sp, #64]"); // base (low)
      lines.push("ldr r2, [sp, #68]"); // size
      lines.push("add r2, r1, r2"); // topo real
      lines.push("cmp r5, r1"); // sp precisa cair dentro da pilha relatada
      lines.push("blo .L_a7_qsb_done");
      lines.push("cmp r5, r2");
      lines.push("bhs .L_a7_qsb_done");
      lines.push("sub r6, r5, #256"); // folga p/ o snapshot de registradores
      lines.push("cmp r6, r1");
      lines.push("movlo r6, r1");
      lines.push("mov r7, #0");
      lines.push("str r2, [r4]"); // high = topo
      lines.push("str r7, [r4, #4]");
      lines.push("sub r8, r2, r6"); // size = high - low
      lines.push("str r8, [r4, #8]");
      lines.push("str r7, [r4, #12]");
      lines.push(".L_a7_qsb_done:");
      lines.push("add sp, sp, #80");
      lines.push("pop {r4, r5, r6, r7, r8, lr}");
      lines.push("bx lr");
      return;
    }
    if (arch === "arm64") {
      if (isLinuxKernel) {
        lines.push(
          "stp x29, x30, [sp, #-128]!",
          "mov x29, sp",
          "stp x19, x20, [x29, #16]",
          "str x21, [x29, #112]",
          "mov x19, x0", // buf
          "add x20, x29, #128", // sp at entry (== caller sp)
          "str xzr, [x19]",
          "str xzr, [x19, #8]",
        );
        backend.call(lines, "pthread_self");
        lines.push(
          "mov x21, x0",
          "adrp x1, .L_ntsc_gc_main_stack",
          "add x1, x1, :lo12:.L_ntsc_gc_main_stack",
          "ldr x2, [x1]",
          "ldp x3, x4, [x1, #8]",
          "stp x3, x4, [x29, #96]",
          "cmp x2, x21",
          "b.eq .L_ntsc_gc_qsb_known",
          "add x1, x29, #32", // pthread_attr_t scratch (64 bytes)
        );
        backend.call(lines, "pthread_getattr_np");
        lines.push(
          "cbnz w0, .L_ntsc_gc_qsb_done",
          "add x0, x29, #32",
          "add x1, x29, #96", // &stack_base out-slot
          "add x2, x29, #104", // &stack_size out-slot
        );
        backend.call(lines, "pthread_attr_getstack");
        lines.push("cbnz w0, .L_ntsc_gc_qsb_done");
        backend.call(lines, "getpid");
        lines.push("str w0, [x29, #120]");
        backend.call(lines, "gettid");
        lines.push(
          "ldr w1, [x29, #120]",
          "cmp w0, w1",
          "b.ne .L_ntsc_gc_qsb_known",
          "adrp x1, .L_ntsc_gc_main_stack",
          "add x1, x1, :lo12:.L_ntsc_gc_main_stack",
          "ldp x3, x4, [x29, #96]",
          "stp x3, x4, [x1, #8]",
          "str x21, [x1]",
          ".L_ntsc_gc_qsb_known:",
          "ldr x1, [x29, #96]", // stack base (low)
          "ldr x2, [x29, #104]", // stack size
          "add x2, x1, x2", // real stack top (== high; scan the FULL active stack)
          // sp must lie inside the reported stack, else bail with [0, 0].
          "cmp x20, x1",
          "b.lo .L_ntsc_gc_qsb_done",
          "cmp x20, x2",
          "b.hs .L_ntsc_gc_qsb_done",
          // Scan [max(sp - 256 slack, base), real stack top]. The whole active
          // stack (sp .. top) is live and mapped; the old sp + 64KB cap could
          // sever live Values under deep render recursion (scroll-stream crash).
          "sub x4, x20, #256", // low = max(sp - 256 slack, base)
          "cmp x4, x1",
          "csel x4, x4, x1, hs",
          "str x2, [x19]", // high = real stack top
          "sub x4, x2, x4", // size = high - low
          "str x4, [x19, #8]",
          ".L_ntsc_gc_qsb_done:",
          "ldp x19, x20, [x29, #16]",
          "ldr x21, [x29, #112]",
          "ldp x29, x30, [sp], #128",
          "ret",
        );
        return;
      }
      lines.push(
        "stp x29, x30, [sp, #-32]!",
        "mov x29, sp",
        "stp x19, x20, [x29, #16]",
        "mov x19, x0", // buf
      );
      backend.call(lines, "pthread_self");
      lines.push("mov x20, x0");
      backend.call(lines, "pthread_get_stackaddr_np"); // x0 = self already
      lines.push("str x0, [x19]", "mov x0, x20");
      backend.call(lines, "pthread_get_stacksize_np");
      lines.push(
        "str x0, [x19, #8]",
        "ldp x19, x20, [x29, #16]",
        "ldp x29, x30, [sp], #32",
        "ret",
      );
      return;
    }
    // x86_64 Android mirrors the arm64 stack window logic.
    if (isLinuxKernel) {
      lines.push(
        "pushq %rbp",
        "movq %rsp, %rbp",
        "pushq %rbx",
        "pushq %r12",
        "subq $96, %rsp", // attr(64) @rsp+0, base @rsp+64, size @rsp+72, self @rsp+80, pid @rsp+88
        "movq %rdi, %rbx", // buf
        "leaq 16(%rbp), %r12", // sp at entry (== caller sp)
        "movq $0, (%rbx)",
        "movq $0, 8(%rbx)",
      );
      backend.call(lines, "pthread_self");
      lines.push(
        "movq %rax, 80(%rsp)",
        "movq .L_ntsc_gc_main_stack+8(%rip), %rcx",
        "movq .L_ntsc_gc_main_stack+16(%rip), %rdx",
        "movq %rcx, 64(%rsp)",
        "movq %rdx, 72(%rsp)",
        "cmpq .L_ntsc_gc_main_stack(%rip), %rax",
        "je .L_ntsc_gc_qsb_known",
        "movq %rax, %rdi",
        "movq %rsp, %rsi",
      );
      backend.call(lines, "pthread_getattr_np");
      lines.push(
        "testl %eax, %eax",
        "jnz .L_ntsc_gc_qsb_done",
        "movq %rsp, %rdi",
        "leaq 64(%rsp), %rsi",
        "leaq 72(%rsp), %rdx",
      );
      backend.call(lines, "pthread_attr_getstack");
      lines.push("testl %eax, %eax", "jnz .L_ntsc_gc_qsb_done");
      backend.call(lines, "getpid");
      lines.push("movl %eax, 88(%rsp)");
      backend.call(lines, "gettid");
      lines.push(
        "cmpl 88(%rsp), %eax",
        "jne .L_ntsc_gc_qsb_known",
        "movq 64(%rsp), %rcx",
        "movq 72(%rsp), %rdx",
        "movq 80(%rsp), %rax",
        "movq %rcx, .L_ntsc_gc_main_stack+8(%rip)",
        "movq %rdx, .L_ntsc_gc_main_stack+16(%rip)",
        "movq %rax, .L_ntsc_gc_main_stack(%rip)",
        ".L_ntsc_gc_qsb_known:",
        "movq 64(%rsp), %rcx", // base (low)
        "movq 72(%rsp), %rdx", // size
        "addq %rcx, %rdx", // real top (== high; scan the FULL active stack)
        "cmpq %rcx, %r12",
        "jb .L_ntsc_gc_qsb_done",
        "cmpq %rdx, %r12",
        "jae .L_ntsc_gc_qsb_done",
        // Scan [max(sp - 256 slack, base), real stack top]. The whole active
        // stack (sp .. top) is live and mapped; the old sp + 64KB cap could
        // sever live Values under deep render recursion (scroll-stream crash).
        "movq %rdx, %rax", // high = real stack top
        "leaq -256(%r12), %rsi", // low = max(sp - 256 slack, base)
        "cmpq %rcx, %rsi",
        "cmovbq %rcx, %rsi",
        "movq %rax, (%rbx)",
        "subq %rsi, %rax",
        "movq %rax, 8(%rbx)",
        ".L_ntsc_gc_qsb_done:",
        "addq $96, %rsp",
        "popq %r12",
        "popq %rbx",
        "popq %rbp",
        "ret",
      );
      return;
    }
    lines.push(
      "pushq %rbp",
      "movq %rsp, %rbp",
      "pushq %rbx",
      "pushq %r12",
      "movq %rdi, %rbx", // buf
    );
    backend.call(lines, "pthread_self");
    lines.push("movq %rax, %r12", "movq %rax, %rdi");
    backend.call(lines, "pthread_get_stackaddr_np");
    lines.push("movq %rax, (%rbx)", "movq %r12, %rdi");
    backend.call(lines, "pthread_get_stacksize_np");
    lines.push(
      "movq %rax, 8(%rbx)",
      "popq %r12",
      "popq %rbx",
      "popq %rbp",
      "ret",
    );
  };

  // ntsc_gc_clock_gettime(buf): allocation-free diagnostic clock shim used by
  // the woven GC. The wrapper has a GC-specific symbol so weaving the timer
  // kernel (which also binds libc clock_gettime) cannot emit duplicate FFI
  // helper labels. CLOCK_REALTIME is 0 on every supported libc.
  const emitGcClockGettimeShim = (): void => {
    // Windows implements this OS seam in runtime/windows/ntsc_runtime.windows.c.
    if (target.platform === "windows") return;
    if (!usesSharedGcRuntime) return;
    backend.emitGlobalFunction(lines, "ntsc_gc_clock_gettime");
    backend.enterFrame(lines, 16);
    backend.mov(lines, backend.argRegs[1]!, backend.argRegs[0]!);
    backend.movImm(lines, backend.argRegs[0]!, 0);
    backend.call(lines, "clock_gettime");
    backend.leaveFrame(lines);
    backend.ret(lines);
  };

  // Atomic: a thread that only waits also enters the program.
  const emitHostEnteredShim = (): void => {
    backend.emitGlobalFunction(lines, NTSC_HOST_ENTERED);
    if (arch === "x86_64") {
      lines.push(`lock incq ${NTSC_HOST_ENTRIES}(%rip)`);
      backend.ret(lines);
      return;
    }
    const [address, value, busy] = [backend.argRegs[0]!, arch === "armv7" ? "r1" : "x1", arch === "armv7" ? "r2" : "w2"];
    backend.loadGlobalAddress(lines, address, NTSC_HOST_ENTRIES);
    lines.push(`.L_${NTSC_HOST_ENTERED}_again:`);
    lines.push(`${arch === "armv7" ? "ldrex" : "ldxr"} ${value}, [${address}]`);
    lines.push(`add ${value}, ${value}, #1`);
    lines.push(`${arch === "armv7" ? "strex" : "stxr"} ${busy}, ${value}, [${address}]`);
    lines.push(`cmp ${busy}, #0`);
    lines.push(`${arch === "armv7" ? "bne" : "b.ne"} .L_${NTSC_HOST_ENTERED}_again`);
    backend.ret(lines);
  };

  // ntsc_gc_page_alloc(buf, size) / ntsc_gc_page_free(ptr, size): chunk-grade
  // raw memory for the self-hosted (TS) GC, returned through an out-slot so no
  // FFI pointer-return boxing (an allocation) happens inside the allocator.
  // Per-platform bodies:
  //   - darwin: posix_memalign(buf, 4096, size) / free(ptr) — byte-identical
  //     to the D2-D4-proven kernel behavior (size is ignored by free).
  //   - android: mmap(NULL, size, PROT_READ|PROT_WRITE,
  //     MAP_PRIVATE|MAP_ANONYMOUS, -1, 0) / munmap(ptr, size). REQUIRED, not
  //     just C-GC parity: bionic malloc-family pointers carry a top-byte TBI
  //     tag (0xB4...) that cannot round-trip the kernel's 61-bit tagged-int
  //     lane (lsl#3/asr#3 morphs 0xB4 into 0xF4 → free() aborts with "pointer
  //     tag truncated"); mmap pages are untagged addresses < 2^48, which the
  //     kernel's payload_min/max ordering and double-lane exactness assume.
  // On failure page_alloc writes 0 into buf.
  const emitTsGcPageShims = (): void => {
    // Windows implements this OS seam in runtime/windows/ntsc_runtime.windows.c.
    if (target.platform === "windows") return;
    backend.emitGlobalFunction(lines, "ntsc_gc_page_alloc");
    if (arch === "armv7") {
      // mmap(NULL, size, PROT_READ|PROT_WRITE, MAP_PRIVATE|MAP_ANONYMOUS, -1, 0).
      // Sem este caso o codigo caia no ramo x86_64 e emitia `pushq %rbp` num .s ARM32.
      lines.push("push {r4, lr}");
      lines.push("mov r4, r0"); // buf
      // HINT de endereco BAIXO (64 MiB), nao NULL. Em ARM32 o lane de inteiro
      // taggeado carrega 29 bits: um ponteiro >= 2^28 nao sobrevive a `(p<<3)|1`, e
      // o kernel do GC guarda enderecos em variaveis `number` (o control block, os
      // chunks) que o compilador boxa exatamente assim. Com a arena ancorada abaixo
      // de 256 MiB todo ponteiro do GC cabe no payload. Sem MAP_FIXED: se a faixa
      // estiver ocupada o kernel escolhe outra e o `.so` falha de forma visivel em
      // vez de corromper enderecos em silencio.
      lines.push("movw r0, #0");
      lines.push("movt r0, #0x0400"); // 0x04000000
      lines.push("mov r2, #3"); // PROT_READ|PROT_WRITE
      lines.push("mov r3, #34"); // MAP_PRIVATE|MAP_ANONYMOUS
      lines.push("mvn r12, #0"); // fd = -1
      lines.push("sub sp, sp, #8");
      lines.push("str r12, [sp]"); // 5o arg: fd
      lines.push("mov r12, #0");
      lines.push("str r12, [sp, #4]"); // 6o arg: offset
      backend.call(lines, "mmap");
      lines.push("add sp, sp, #8");
      lines.push("cmn r0, #1"); // MAP_FAILED (-1) vira 0
      lines.push("moveq r0, #0");
      lines.push("str r0, [r4]");
      lines.push("pop {r4, lr}");
      lines.push("bx lr");
      backend.emitGlobalFunction(lines, "ntsc_gc_page_free");
      lines.push("b munmap"); // (ptr, size) ja estao em r0, r1
      return;
    }
    if (arch === "arm64") {
      if (isLinuxKernel) {
        lines.push(
          "stp x29, x30, [sp, #-32]!",
          "mov x29, sp",
          "str x19, [x29, #16]",
          "mov x19, x0", // buf
          // mmap(NULL, size(x1), PROT_READ|PROT_WRITE=3, MAP_PRIVATE|MAP_ANONYMOUS=0x22, -1, 0)
          "mov x0, xzr",
          "mov x2, #3",
          "mov x3, #34",
          "mov x4, #-1",
          "mov x5, xzr",
        );
        backend.call(lines, "mmap");
        lines.push(
          "cmn x0, #1", // MAP_FAILED = -1 -> store 0
          "csel x0, xzr, x0, eq",
          "str x0, [x19]",
          "ldr x19, [x29, #16]",
          "ldp x29, x30, [sp], #32",
          "ret",
        );
      } else {
        lines.push(
          "stp x29, x30, [sp, #-32]!",
          "mov x29, sp",
          "str x19, [x29, #16]",
          "mov x19, x0", // buf
          "mov x2, x1", // size
          "mov x1, #4096", // page alignment
        );
        backend.call(lines, "posix_memalign");
        lines.push(
          "cbz w0, .L_ntsc_gc_pga_done",
          "str xzr, [x19]", // failure: force 0 (POSIX leaves *buf undefined)
          ".L_ntsc_gc_pga_done:",
          "ldr x19, [x29, #16]",
          "ldp x29, x30, [sp], #32",
          "ret",
        );
      }
      backend.emitGlobalFunction(lines, "ntsc_gc_page_free");
      // Args are already in place (ptr, size); free ignores its second arg.
      lines.push(isLinuxKernel ? "b munmap" : "b _free");
      return;
    }
    // x86_64 page shims use the target platform syscall ABI.
    if (isLinuxKernel) {
      lines.push(
        "pushq %rbp",
        "movq %rsp, %rbp",
        "pushq %rbx",
        "pushq %rbx",
        "movq %rdi, %rbx", // buf
        // mmap(NULL, size(%rsi), 3, 0x22, -1, 0)
        "xorl %edi, %edi",
        "movl $3, %edx",
        "movl $34, %ecx",
        "movq $-1, %r8",
        "xorl %r9d, %r9d",
      );
      backend.call(lines, "mmap");
      lines.push(
        "cmpq $-1, %rax",
        "jne .L_ntsc_gc_pga_store",
        "xorl %eax, %eax",
        ".L_ntsc_gc_pga_store:",
        "movq %rax, (%rbx)",
        "popq %rbx",
        "popq %rbx",
        "popq %rbp",
        "ret",
      );
      backend.emitGlobalFunction(lines, "ntsc_gc_page_free");
      lines.push("jmp munmap");
      return;
    }
    lines.push(
      "pushq %rbp",
      "movq %rsp, %rbp",
      "pushq %rbx",
      "pushq %rbx",
      "movq %rdi, %rbx", // buf
      "movq %rsi, %rdx", // size
      "movq $4096, %rsi", // page alignment
    );
    backend.call(lines, "posix_memalign");
    lines.push(
      "testl %eax, %eax",
      "jz .L_ntsc_gc_pga_done",
      "movq $0, (%rbx)", // failure: force 0
      ".L_ntsc_gc_pga_done:",
      "popq %rbx",
      "popq %rbx",
      "popq %rbp",
      "ret",
    );
    backend.emitGlobalFunction(lines, "ntsc_gc_page_free");
    lines.push("jmp _free");
  };

  // Scratch registers handed out by reserveInternalTemp. Without this set, each
  // value helper only avoided the registers it was TOLD about, so a helper called
  // from inside another helper happily re-issued a register the outer one still
  // held. That was not theoretical: emitTruthyValueFlag parked a zero in a scratch
  // register and then called isNaNValue/isIntValue, both of which picked that same
  // register — the int path ended up comparing `intRaw != tag` instead of
  // `intRaw != 0`, making `if (0)` truthy and `if (1)` falsy.
  const heldInternalTemps = new Set<string>();

  const releaseInternalTemp = (reg: string): void => {
    heldInternalTemps.delete(reg);
    releasePoolTemp(reg);
  };

  const reserveInternalTemp = (
    avoid: readonly string[],
  ): { reg: string; skipped: string[] } => {
    if (inVirtualFrame()) return { reg: nextVirtual(), skipped: [] };
    const avoidSet = new Set(avoid.filter((value): value is string => value.length > 0));
    const fullScratchPool = Array.from(
      new Set([
        ...backend.argRegs,
        backend.returnReg,
      ]),
    );
    const simScratchLimit = readSimLimit("NTSC_ASM_SIM_SCRATCH_LIMIT");
    const scratchPool =
      simScratchLimit === undefined
        ? fullScratchPool
        : fullScratchPool.slice(0, simScratchLimit);
    for (const reg of scratchPool) {
      if (avoidSet.has(reg) || heldInternalTemps.has(reg)) continue;
      heldInternalTemps.add(reg);
      return { reg, skipped: [] };
    }
    // Fallback: um temp do pool do emitter que NAO esteja vivo (heldTemps). No
    // ARM32 o scratch {r0-r3} coincide com os arg regs, e quando os operandos do
    // helper ja sao r0-r3 o scratch esgota em chamadas triviais. Um temp do pool
    // comprovadamente livre e tao bom quanto — e so e usado ate o release.
    for (const reg of tempPoolRegs) {
      if (avoidSet.has(reg) || heldTemps.has(reg) || heldInternalTemps.has(reg)) continue;
      heldInternalTemps.add(reg);
      return { reg, skipped: [] };
    }
    throw new Error(
      `Internal temp allocation exhausted (avoid=${[...avoidSet].join(",")}` +
        `, held=${[...heldInternalTemps].join(",")}, poolHeld=${[...heldTemps].join(",")})`,
    );
  };

  const releaseReservedTemps = (_skipped: readonly string[]): void => {};

  /** The byte offset that `site` remembers for the shape of `object`, in a scratch register the caller releases. */
  const offsetAtSite = (object: string, avoid: readonly string[], site: string, miss: string): string => {
    const offset = reserveInternalTemp(avoid).reg;
    const shape = reserveInternalTemp([...avoid, offset]).reg;
    if (arch === "arm64") {
      const seen = reserveInternalTemp([...avoid, offset, shape]).reg;
      lines.push(`tst ${object}, #${VALUE_TAG_MASK}`, `b.ne ${miss}`, `cbz ${object}, ${miss}`);
      lines.push(`ldr ${shape}, [${object}, #${HEAP_SHAPE_OFFSET}]`);
      backend.loadGlobalAddress(lines, offset, site);
      lines.push(`ldr ${seen}, [${offset}]`, `cmp ${shape}, ${seen}`, `b.ne ${miss}`, `ldr ${offset}, [${offset}, #8]`);
      releaseInternalTemp(seen);
    } else {
      lines.push(`testq $${VALUE_TAG_MASK}, ${object}`, `jne ${miss}`, `testq ${object}, ${object}`, `je ${miss}`);
      lines.push(`movq ${HEAP_SHAPE_OFFSET}(${object}), ${shape}`, `cmpq ${site}(%rip), ${shape}`, `jne ${miss}`, `movq ${site}+8(%rip), ${offset}`);
    }
    releaseInternalTemp(shape);
    return offset;
  };

  const api = {
    arch,
    argRegCount: backend.argRegs.length,
    // The pair that leaves the signal mask alone: the other asks the kernel for it, and each `try` cost 1.8 us on macOS. Mach-O adds one underscore to every name of C.
    jumpSymbols: target.platform === "windows" ? { set: "setjmp", long: "longjmp" } : target.format === "macho" ? { set: "__setjmp", long: "__longjmp" } : { set: "_setjmp", long: "_longjmp" },
    cVariadicStackOnly: arch === "arm64" && (target.platform === "darwin" || target.platform === "ios" || target.platform === "ios-simulator"),
    // AAPCS32 passes variadic integers/pointers exactly like fixed ones (r0-r3, then
    // the stack), so ARMv7 needs no special sequence either.
    supportsIntegerVariadicCalls: (backend.wordSize === 8 || arch === "armv7") && target.platform !== "windows",
    tempPoolSize: tempLimit,
    numberHelpersNormalizeInPlace: backend.numberHelpersNormalizeInPlace,
    softFloatAbi: backend.softFloatAbi === true,
    wordSize: backend.wordSize,
    floatArgRegCount: backend.floatArgRegs.length,
    returnReg: backend.returnReg,
    floatReturnReg: backend.floatReturnReg,
    frameReg: backend.frameReg,
    stackReg: backend.stackReg,
    isTempPoolReg(reg: string): boolean {
      return tempPoolRegs.includes(reg);
    },
    callerSavedTempRegs(): readonly string[] {
      // What is live across a call is never in a register the call destroys.
      if (inVirtualFrame()) return [];
      return backend.callerSavedRegs.filter((reg) =>
        reg !== backend.returnReg && backend.tempRegs.includes(reg)
      );
    },
    arg(index: number): string {
      return backend.argRegs[index] ?? backend.argFallback(index);
    },
    temp(): string {
      return nextTemp();
    },
    releaseTemp(reg: string) {
      releasePoolTemp(reg);
    },
    get returnRegHoldsValues() {
      return !inVirtualFrame();
    },
    pushAligned(reg: string) {
      this.push(reg);
      if (!inVirtualFrame()) this.push(reg);
    },
    popAligned(reg: string) {
      if (!inVirtualFrame()) this.pop(reg);
      this.pop(reg);
    },
    dropPushed(count: number) {
      if (inVirtualFrame()) {
        if (pushed.length < count) throw new Error("[ts-native-asm] dropPushed without push");
        pushed.length -= count;
      } else if (arch === "x86_64") lines.push(`addq $${String(count * 8)}, %rsp`);
      else lines.push(`add sp, sp, #${String(count * 16)}`);
    },
    push(reg: string) {
      if (inVirtualFrame()) {
        const place = nextVirtual();
        backend.mov(lines, place, reg);
        pushed.push(place);
      } else if (arch === "x86_64") {
        lines.push(`pushq ${reg}`);
      } else {
        lines.push(`str ${reg}, [sp, #-16]!`);
      }
    },
    pop(reg: string) {
      if (inVirtualFrame()) {
        const place = pushed.pop();
        if (place === undefined) throw new Error("[ts-native-asm] pop without push");
        backend.mov(lines, reg, place);
      } else if (arch === "x86_64") {
        lines.push(`popq ${reg}`);
      } else {
        lines.push(`ldr ${reg}, [sp], #16`);
      }
    },
    peekStack(reg: string, depth: number) {
      if (inVirtualFrame()) {
        const place = pushed[pushed.length - 1 - depth];
        if (place === undefined) throw new Error("[ts-native-asm] peekStack below the first push");
        backend.mov(lines, reg, place);
        return;
      }
      // Same strides as push/pop: 8 bytes (pushq), 16 bytes (str [sp, #-16]!).
      if (arch === "x86_64") lines.push(`movq ${depth * 8}(%rsp), ${reg}`);
      else lines.push(`ldr ${reg}, [sp, #${depth * 16}]`);
    },
    allocVarReg(): string {
      return nextVarReg();
    },
    resetRegisterState(): void {
      tempIndex = 0;
      heldTemps.clear();
      heldInternalTemps.clear();
      varRegIndex = 0;
      varSpillSlot.length = 0;
      varSpillNext = 0;
    },
    movImm(dst, value) {
      backend.movImm(lines, dst, value);
      return dst;
    },
    mov(dst, src) {
      backend.mov(lines, dst, src);
      return dst;
    },
    add(dst, a, b) {
      backend.add(lines, dst, a, b);
      return dst;
    },
    addImm(dst, src, value) {
      backend.addImm(lines, dst, src, value, nextTemp);
      return dst;
    },
    sub(dst, a, b) {
      backend.sub(lines, dst, a, b);
      return dst;
    },
    mul(dst, a, b) {
      backend.mul(lines, dst, a, b);
      return dst;
    },
    div(dst, a, b) {
      backend.div(lines, dst, a, b);
      return dst;
    },
    mod(dst, a, b) {
      backend.mod(lines, dst, a, b, nextTemp);
      return dst;
    },
    toInt32(dst, src) {
      backend.toInt32(lines, dst, src);
      return dst;
    },
    toUint32(dst, src) {
      backend.toUint32(lines, dst, src);
      return dst;
    },
    boxIntValue(dst, src) {
      backend.shlImm(lines, dst, src, 3);
      backend.addImm(lines, dst, dst, VALUE_INT_TAG, nextTemp);
      return dst;
    },
    boxWordValue(dst, src, signed = false) {
      if (backend.wordSize === 8) {
        backend.shlImm(lines, dst, src, 3);
        backend.addImm(lines, dst, dst, VALUE_INT_TAG, nextTemp);
        return dst;
      }
      // Chamada de runtime: arg0 <- src, retorno em returnReg. Os temps do pool sao
      // callee-saved no armv7 (r4-r10), entao sobrevivem; so r0-r3 sao clobberados.
      // `signed`: a palavra e um i32 (resultado de |, &, ^, <<, >>) — negativos que
      // nao cabem em 29 bits viram double com sinal, nao u32.
      backend.mov(lines, backend.argRegs[0]!, src);
      backend.call(lines, signed ? "ntsc_number_from_i32" : "ntsc_number_from_u32");
      backend.mov(lines, dst, backend.returnReg);
      return dst;
    },
    unboxIntValue(dst, src) {
      backend.shrImm(lines, dst, src, 3);
      return dst;
    },
    unboxWordValue(dst, src) {
      if (backend.wordSize === 8) {
        backend.shrImm(lines, dst, src, 3);
        return dst;
      }
      // Inverso de boxWordValue: em 32 bits a palavra pode ter vindo como NUMBER
      // (endereco/RGBA acima de 29 bits) — ntsc_value_to_u32_runtime trata int
      // taggeado e NUMBER; asr #3 num ponteiro de heap dava lixo (glShaderSource
      // recebia 0xf0248fa7 como `&source` no P2). Clobbera r0-r3.
      backend.mov(lines, backend.argRegs[0]!, src);
      backend.call(lines, "ntsc_value_to_u32_runtime");
      backend.mov(lines, dst, backend.returnReg);
      return dst;
    },
    emitUndefinedValue(dst) {
      backend.movImm(lines, dst, VALUE_UNDEFINED);
      return dst;
    },
    emitNullValue(dst) {
      backend.movImm(lines, dst, VALUE_NULL);
      return dst;
    },
    emitNaNValue(dst) {
      backend.movImm(lines, dst, VALUE_NAN);
      return dst;
    },
    emitPositiveInfinityValue(dst) {
      backend.movImm(lines, dst, VALUE_POS_INFINITY);
      return dst;
    },
    emitNegativeInfinityValue(dst) {
      backend.movImm(lines, dst, VALUE_NEG_INFINITY);
      return dst;
    },
    boxBoolValue(dst, src) {
      backend.shlImm(lines, dst, src, 3);
      backend.addImm(lines, dst, dst, VALUE_FALSE, nextTemp);
      return dst;
    },
    isIntValue(dstFlag, src) {
      const mask = reserveInternalTemp([dstFlag, src]);
      const tag = reserveInternalTemp([dstFlag, src, mask.reg]);
      backend.andImm(lines, mask.reg, src, VALUE_TAG_MASK, nextTemp);
      backend.movImm(lines, tag.reg, VALUE_INT_TAG);
      backend.cmp(lines, dstFlag, mask.reg, tag.reg, "strictEq");
      releaseInternalTemp(tag.reg);
      releaseReservedTemps(tag.skipped);
      releaseInternalTemp(mask.reg);
      releaseReservedTemps(mask.skipped);
      return dstFlag;
    },
    isBoolValue(dstFlag, src) {
      // Two scratch registers, not four: each comparison can land its own immediate
      // and then overwrite it with the result (every backend emits `cmp a, b` before
      // writing dst). dstFlag is written LAST so `dstFlag === src` stays safe.
      const isFalse = reserveInternalTemp([dstFlag, src]);
      const isTrue = reserveInternalTemp([dstFlag, src, isFalse.reg]);
      backend.movImm(lines, isFalse.reg, VALUE_FALSE);
      backend.cmp(lines, isFalse.reg, src, isFalse.reg, "strictEq");
      backend.movImm(lines, isTrue.reg, VALUE_TRUE);
      backend.cmp(lines, isTrue.reg, src, isTrue.reg, "strictEq");
      backend.or(lines, dstFlag, isFalse.reg, isTrue.reg);
      releaseInternalTemp(isTrue.reg);
      releaseReservedTemps(isTrue.skipped);
      releaseInternalTemp(isFalse.reg);
      releaseReservedTemps(isFalse.skipped);
      return dstFlag;
    },
    isRefValue(dstFlag, src) {
      // Two scratch registers, not four. dstFlag is written LAST so `dstFlag === src`
      // stays safe, and both comparisons reuse their own operand as destination.
      const lowBitsZero = reserveInternalTemp([dstFlag, src]);
      const srcNonZero = reserveInternalTemp([dstFlag, src, lowBitsZero.reg]);
      backend.andImm(lines, lowBitsZero.reg, src, VALUE_TAG_MASK, nextTemp);
      backend.movImm(lines, srcNonZero.reg, 0);
      backend.cmp(lines, lowBitsZero.reg, lowBitsZero.reg, srcNonZero.reg, "strictEq");
      backend.cmp(lines, srcNonZero.reg, src, srcNonZero.reg, "strictNe");
      backend.and(lines, dstFlag, lowBitsZero.reg, srcNonZero.reg);
      releaseInternalTemp(srcNonZero.reg);
      releaseReservedTemps(srcNonZero.skipped);
      releaseInternalTemp(lowBitsZero.reg);
      releaseReservedTemps(lowBitsZero.skipped);
      return dstFlag;
    },
    isNullishValue(dstFlag, src) {
      // Two scratch registers, not four (same shape as isBoolValue).
      const isNull = reserveInternalTemp([dstFlag, src]);
      const isUndef = reserveInternalTemp([dstFlag, src, isNull.reg]);
      backend.movImm(lines, isNull.reg, VALUE_NULL);
      backend.cmp(lines, isNull.reg, src, isNull.reg, "strictEq");
      backend.movImm(lines, isUndef.reg, VALUE_UNDEFINED);
      backend.cmp(lines, isUndef.reg, src, isUndef.reg, "strictEq");
      backend.or(lines, dstFlag, isNull.reg, isUndef.reg);
      releaseInternalTemp(isUndef.reg);
      releaseReservedTemps(isUndef.skipped);
      releaseInternalTemp(isNull.reg);
      releaseReservedTemps(isNull.skipped);
      return dstFlag;
    },
    isNaNValue(dstFlag, src) {
      const nanReg = reserveInternalTemp([dstFlag, src]);
      backend.movImm(lines, nanReg.reg, VALUE_NAN);
      backend.cmp(lines, dstFlag, src, nanReg.reg, "strictEq");
      releaseInternalTemp(nanReg.reg);
      releaseReservedTemps(nanReg.skipped);
      return dstFlag;
    },
    emitTruthyValueFlag(dstFlag, src) {
      const helperId = valueHelperIndex++;
      const L = (suffix: string) => `.L_value_truthy_${helperId}_${suffix}`;
      // INVARIANT: never keep a value parked in an internal scratch register across
      // a call to isNaNValue / isIntValue / isRefValue. Those helpers reserve their
      // own scratch and, before heldInternalTemps existed, would re-issue a register
      // this function still held. A `zeroReg` used to live here across all three
      // probes; isNaNValue overwrote it with VALUE_NAN and isIntValue with the tag
      // mask, so the int path compared `intRaw != tag` instead of `intRaw != 0` —
      // `if (0)` came out truthy and `if (1)` falsy. Zero is a movImm: materialize
      // it at each use site instead of carrying it. Holding only `flag` + `imm` also
      // keeps this helper inside the 4-register scratch pool of armv7 (arm64 has 8).
      const flag = reserveInternalTemp([dstFlag, src]);

      // The immediate register is dead across isIntValue/isRefValue (it is always
      // re-materialized with movImm), so it is reserved in windows rather than held
      // throughout: while a probe runs, only `flag` is ours, leaving the probe its
      // own two scratch registers inside a 4-register pool.
      const withImm = (emit: (imm: string) => void): void => {
        const imm = reserveInternalTemp([dstFlag, src, flag.reg]);
        emit(imm.reg);
        releaseInternalTemp(imm.reg);
        releaseReservedTemps(imm.skipped);
      };

      backend.movImm(lines, dstFlag, 0);
      this.isNaNValue(flag.reg, src);
      branchOnDeadFlag(flag.reg, L("done"));
      withImm((imm) => {
        backend.movImm(lines, imm, VALUE_POS_INFINITY);
        backend.cmp(lines, flag.reg, src, imm, "strictEq");
        branchOnDeadFlag(flag.reg, L("true"));
        backend.movImm(lines, imm, VALUE_NEG_INFINITY);
        backend.cmp(lines, flag.reg, src, imm, "strictEq");
        branchOnDeadFlag(flag.reg, L("true"));
      });
      this.isIntValue(flag.reg, src);
      branchOnDeadFlag(flag.reg, L("int"));
      this.isRefValue(flag.reg, src);
      branchOnDeadFlag(flag.reg, L("ref"));
      withImm((imm) => {
        backend.movImm(lines, imm, VALUE_TRUE);
        backend.cmp(lines, flag.reg, src, imm, "strictEq");
        branchOnDeadFlag(flag.reg, L("true"));
      });
      backend.jump(lines, L("done"));

      // int: truthy iff the untagged payload is non-zero. dstFlag doubles as the
      // zero operand — every backend emits `cmp a, b` before writing dst.
      backend.emitLabel(lines, L("int"));
      this.unboxIntValue(flag.reg, src);
      backend.movImm(lines, dstFlag, 0);
      backend.cmp(lines, dstFlag, flag.reg, dstFlag, "strictNe");
      backend.jump(lines, L("done"));

      // ref: strings fall through to the length test, every other heap object is truthy.
      backend.emitLabel(lines, L("ref"));
      this.loadHeapKind(flag.reg, src);
      backend.movImm(lines, dstFlag, HEAP_KIND_STRING);
      backend.cmp(lines, dstFlag, flag.reg, dstFlag, "strictEq");
      branchOnDeadFlag(dstFlag, L("string"));
      if (backend.wordSize === 8) {
        // HeapKind.Number: the boxed double. `-0` lives here (it has no integer
        // form) and is falsy like +0, so test the bit pattern with the sign
        // shifted out: `bits << 1 == 0` for both zeros, never for a finite
        // non-zero or an infinity. (NaN and +0 are immediates / integers and
        // never reach a boxed Number.)
        // flag.reg still holds the heap kind from the string test above.
        backend.movImm(lines, dstFlag, HEAP_KIND_NUMBER);
        backend.cmp(lines, dstFlag, flag.reg, dstFlag, "strictEq");
        branchOnDeadFlag(dstFlag, L("number"));
      }
      backend.movImm(lines, dstFlag, 1);
      backend.jump(lines, L("done"));

      if (backend.wordSize === 8) {
        backend.emitLabel(lines, L("number"));
        backend.loadFromReg(lines, flag.reg, src, HEAP_PAYLOAD_OFFSET, nextTemp);
        backend.shlImm(lines, flag.reg, flag.reg, 1);
        backend.movImm(lines, dstFlag, 0);
        backend.cmp(lines, dstFlag, flag.reg, dstFlag, "strictNe");
        backend.jump(lines, L("done"));
      }

      backend.emitLabel(lines, L("string"));
      this.loadHeapSize(flag.reg, src);
      backend.movImm(lines, dstFlag, 0);
      backend.cmp(lines, dstFlag, flag.reg, dstFlag, "strictNe");
      backend.jump(lines, L("done"));

      backend.emitLabel(lines, L("true"));
      backend.movImm(lines, dstFlag, 1);
      backend.emitLabel(lines, L("done"));

      releaseInternalTemp(flag.reg);
      releaseReservedTemps(flag.skipped);
      return dstFlag;
    },
    and(dst, a, b) {
      backend.and(lines, dst, a, b);
      return dst;
    },
    andImm(dst, src, value) {
      backend.andImm(lines, dst, src, value, nextTemp);
      return dst;
    },
    or(dst, a, b) {
      backend.or(lines, dst, a, b);
      return dst;
    },
    xor(dst, a, b) {
      backend.xor(lines, dst, a, b);
      return dst;
    },
    not(dst, a) {
      backend.not(lines, dst, a);
      return dst;
    },
    shl(dst, a, b) {
      backend.shl(lines, dst, a, b);
      return dst;
    },
    shlImm(dst, src, bits) {
      backend.shlImm(lines, dst, src, bits);
      return dst;
    },
    shr(dst, a, b) {
      backend.shr(lines, dst, a, b);
      return dst;
    },
    shrImm(dst, src, bits) {
      backend.shrImm(lines, dst, src, bits);
      return dst;
    },
    ushr(dst, a, b) {
      backend.ushr(lines, dst, a, b);
      return dst;
    },
    ushrImm(dst, src, bits) {
      backend.ushrImm(lines, dst, src, bits);
      return dst;
    },
    xorImm(dst, a, value) {
      backend.xorImm(lines, dst, a, value, nextTemp);
      return dst;
    },
    hasF64Lane: backend.f64Lane !== undefined,
    hasWideAddresses: target.platform === "android" || (target.platform === "linux" && arch === "arm64"),
    f64Push() {
      requireF64Lane().push(lines);
    },
    f64Pop(reg) {
      requireF64Lane().pop(lines, reg);
    },
    f64Move01() {
      requireF64Lane().move01(lines);
    },
    f64ToInt64(gpr) {
      requireF64Lane().toInt64(lines, gpr);
    },
    f64FromGpr(gpr) {
      requireF64Lane().fromGpr(lines, gpr);
    },
    f64Load(base, offset) {
      requireF64Lane().load(lines, base, offset);
    },
    f64LoadStatic(label, offset, reg) {
      requireF64Lane().loadStatic(lines, label, offset, reg);
    },
    f64Arith(op) {
      requireF64Lane().arith(lines, op);
    },
    f64Unary(op) {
      requireF64Lane().unary(lines, op);
    },
    f64MinMax(op) {
      requireF64Lane().minMax(lines, op);
    },
    f64Compare(dst, op) {
      requireF64Lane().compare(lines, dst, op);
      return dst;
    },
    cmp(dst, a, b, op) {
      backend.cmp(lines, dst, a, b, op);
      return dst;
    },
    branchCmp(a, b, op, label) {
      backend.branchCmp(lines, a, b, op, label);
    },
    enterFrame(localBytes: number): void {
      if (inVirtualFrame()) throw new Error("[ts-native-asm] enterFrame inside another frame");
      virtualIndex = FIRST_VIRTUAL;
      const prologueStart = lines.length;
      backend.enterFrame(lines, localBytes);
      varSpillFrames.push({
        localBytes,
        maxSpillSlots: 0,
        prologueStart,
        prologueEnd: lines.length,
      });
    },
    leaveFrame(): void {
      const frame = varSpillFrames.pop();
      if (!frame) {
        throw new Error("[ts-native-asm] leaveFrame without matching enterFrame");
      }
      if (pushed.length > 0) throw new Error(`[ts-native-asm] ${String(pushed.length)} push without pop`);
      if (arch === "arm64" || arch === "x86_64") foldFarBranches(lines, frame.prologueStart, arch);
      if (backend.varRegSpill && frame.maxSpillSlots > 0) {
        const prologue: string[] = [];
        const spillBytes = frame.maxSpillSlots * backend.slotSize;
        backend.enterFrame(prologue, frame.localBytes + spillBytes);
        lines.splice(
          frame.prologueStart,
          frame.prologueEnd - frame.prologueStart,
          ...prologue,
        );
      }
      if (allocation !== null) {
        const text = allocateRegisters(lines.slice(frame.prologueEnd), frame.localBytes, allocation);
        // Labels are named by `lines.length`: the function may grow, never shrink, or a name would repeat.
        const length = lines.length;
        lines.length = frame.prologueStart;
        for (const line of text) lines.push(line);
        while (lines.length < length) lines.push("");
        postPassRemovedLines = true;
      } else {
        backend.leaveFrame(lines);
      }
      if (runFramePostPass(arch, lines, frame.prologueStart)) postPassRemovedLines = true;
    },
    callHostAbi(callee: string, parameters: readonly HostAbiScalar[], indirect = false, integerVariadic = false): void {
      if (integerVariadic) {
        if (!this.supportsIntegerVariadicCalls || indirect) throw new Error("[ts-native-asm] integer variadic call requires a direct POSIX C symbol (LP64 or ARMv7)");
        // SysV AMD64 communicates the number of vector arguments in AL.
        if (arch === "x86_64") backend.movImm(lines, backend.returnReg, 0);
      }
      if (target.platform === "windows" && (indirect || !PRIVATE_RUNTIME_CALLS.has(callee))) {
        const label = `.L_host_call_${lines.length}`;
        lines.push(...emitWindowsHostCall(label, callee, parameters, indirect));
      } else if (indirect) backend.callReg(lines, callee);
      else backend.call(lines, callee);
    },
    emitHostAbiEntry(symbol: string, parameters: readonly HostAbiScalar[]): void {
      if (target.platform === "windows") lines.push(...emitWindowsHostEntry(symbol, parameters));
    },
    hostCallLines(label: string, callee: string, integers: number): readonly string[] {
      if (target.platform === "windows" && !PRIVATE_RUNTIME_CALLS.has(callee)) return emitWindowsHostCall(label, callee, Array.from({ length: integers }, () => "integer" as const));
      const out: string[] = [];
      backend.call(out, callee);
      return out;
    },
    countHostEntry(): void {
      if (useTsGcRuntime) backend.call(lines, NTSC_HOST_ENTERED);
    },
    emitPublicHostEntry(symbol: string, bodyParamCount: number): void {
      if (target.platform !== "windows" || target.artifactMode !== "shared") return;
      if (!isExportedSharedSymbolByPolicy(symbol, false)) return;
      lines.push(...emitWindowsHostEntry(symbol, Array.from({ length: bodyParamCount + 1 }, () => "integer" as const)));
    },
    emitGlobalFunction(symbol: string): void {
      backend.emitGlobalFunction(lines, symbol);
    },
    emitLines(added: readonly string[]): void {
      for (const line of added) lines.push(line);
    },
    spellSymbol(symbol: string): string {
      return target.format !== "elf" && !symbol.startsWith("_") ? `_${symbol}` : symbol;
    },
    emitRuntimeStrcat(): void {
      memoryTelemetryHelpersNeeded = true;
      memoryTelemetryHeapWrapperNeeded = true;
      memoryTelemetryRawWrapperNeeded = true;
      backend.emitRuntimeStrcat(lines);
    },
    emitRuntimeArrayIndexHelper(): void {
      backend.emitRuntimeArrayIndexHelper(lines);
    },
    emitRuntimeApplyCall(minArgCount: number): void {
      backend.emitRuntimeApplyCall(lines, {
        sizeOffset: HEAP_SIZE_OFFSET,
        dataPtrOffset: HEAP_PAYLOAD_OFFSET + SLOT,
        undefinedValue: VALUE_UNDEFINED,
        intTag: VALUE_INT_TAG,
        minArgCount,
      });
    },
    emitRuntimeStrslice(): void {
      memoryTelemetryHelpersNeeded = true;
      memoryTelemetryHeapWrapperNeeded = true;
      memoryTelemetryRawWrapperNeeded = true;
      backend.emitRuntimeStrslice(lines);
    },
    emitRuntimeNumberHelpers(): void {
      memoryTelemetryHelpersNeeded = true;
      memoryTelemetryHeapWrapperNeeded = true;
      memoryTelemetryRawWrapperNeeded = true;
      backend.emitRuntimeNumberHelpers(lines);
    },
    emitRuntimeCryptoHelpers(): void {
      backend.emitRuntimeCryptoHelpers(lines);
    },
    emitRuntimePerformanceHelpers(): void {
      backend.emitRuntimePerformanceHelpers(lines);
    },
    emitRuntimePerformanceNowHelper(): void {
      backend.emitRuntimePerformanceNowHelper(lines);
    },
    ret() {
      backend.ret(lines);
      return "";
    },
    retValue(reg) {
      backend.retValue(lines, reg);
      return "";
    },
    constantData() {
      constantDataMarked = true;
      return { start: ".L_ntsc_constant_data", strings: ".L_ntsc_constant_strings", end: ".L_ntsc_constant_data_end" };
    },
    addData(content: string): string {
      const cached = dataStringCache.get(content);
      if (cached !== undefined) return cached;
      const label = `.L.str${dataIndex++}`;
      const escaped = escapeAsmCString(content);
      // 8-aligned: the property helpers take a key as a C string OR a tagged Value
      // and tell them apart by the low bits; a literal at an address ending in
      // 001 read as a tagged int and its write was dropped (KNOWN_ISSUES §221).
      stringChunks.push(`  .p2align 3\n${label}:\n  .asciz "${escaped}"`);
      dataStringCache.set(content, label);
      return label;
    },
    dataSlotInt(value: number): string {
      const slot = backend.slotSize;
      if (backend.wordSize === 8) return `  .quad ${value}`;
      // Word target: emit `slot` bytes as little-endian 32-bit words. Values are
      // sign-extended so a negative tagged Value keeps its meaning in the high word.
      const words = slot / 4;
      const raw = BigInt(value) & ((1n << BigInt(slot * 8)) - 1n);
      const out: string[] = [];
      for (let i = 0; i < words; i++) {
        out.push(`  .word ${(raw >> BigInt(i * 32)) & 0xffffffffn}`);
      }
      return out.join("\n");
    },
    dataSlotPtr(label: string): string {
      if (backend.wordSize === 8) return `  .quad ${label}`;
      const padding = backend.slotSize / 4 - 1;
      const out = [`  .word ${label}`];
      for (let i = 0; i < padding; i++) out.push("  .word 0");
      return out.join("\n");
    },
    dataF64Bits(hexBits: string): string {
      if (backend.wordSize === 8) return `  .quad ${hexBits}`;
      const raw = BigInt(hexBits) & 0xffffffffffffffffn;
      return `  .word ${raw & 0xffffffffn}\n  .word ${raw >> 32n}`;
    },
    dataSlotAlign(): string {
      return backend.slotSize === 8 ? ".p2align 3" : ".p2align 2";
    },
    addCustomData(chunk: string): void {
      dataChunks.push(chunk);
    },
    addConstData(chunk: string): void {
      (target.platform === "windows" ? dataChunks : constChunks).push(chunk);
    },
    addUnscannedData(chunk: string): void {
      unscannedChunks.push(chunk);
    },
    writeStdout(bufLabel: string, len: number): void {
      backend.writeStdout(lines, bufLabel, len);
    },
    writeStdoutNumber(reg: string, stream: OutputStream = 1): void {
      if (
        dataChunks.length === 0 ||
        !dataChunks.some((c) => c.includes("_itoa_buf"))
      ) {
        const visibilityPrefix = shouldHideSharedSymbol("_itoa_buf") ? "" : ".globl _itoa_buf\n";
        dataChunks.unshift(
          `${visibilityPrefix}.align 8\n_itoa_buf:\n  .space 24`,
        );
      }
      backend.writeStdoutNumber(lines, reg, nextTemp, itoaIndex++, stream);
    },
    addBss(label: string, size: number): string {
      if (!shouldHideSharedSymbol(label)) {
        bssChunks.push(`.globl ${label}`);
      }
      bssChunks.push(`.p2align 4`);
      bssChunks.push(`${label}:`);
      bssChunks.push(`  .space ${size}`);
      return label;
    },
    loadMem(dst: string, label: string): void {
      backend.loadMem(lines, dst, label, nextTemp);
    },
    storeMem(label: string, src: string): void {
      backend.storeMem(lines, label, src, nextTemp);
    },
    jumpIfZero(reg: string, label: string, reach?: "conditional"): void {
      // Only sites already constrained to conditional branch range may use
      // the short form. Preserve the long jump for arbitrary labels.
      if (reach === "conditional" && backend.jumpIfZeroNear) {
        backend.jumpIfZeroNear(lines, reg, label);
        return;
      }
      const skip = `.L_jump_zero_skip_${lines.length}`;
      backend.jumpIfNonZero(lines, reg, skip);
      backend.jump(lines, label);
      backend.emitLabel(lines, skip);
    },
    jumpIfNonZero(reg: string, label: string): void {
      backend.jumpIfNonZero(lines, reg, label);
    },
    emitLabel(label: string): void {
      backend.emitLabel(lines, label);
    },
    jump(label: string): void {
      backend.jump(lines, label);
    },
    call(symbol: string): void {
      onSymbol?.(symbol);
      backend.call(lines, symbol);
    },
    writeStdoutFromPtr(ptrReg: string, stream: OutputStream = 1): void {
      backend.writeStdoutFromPtr(lines, ptrReg, nextTemp, wspIndex++, stream);
    },
    loadHostFunctionAddress(dst: string, symbol: string): void {
      if (target.platform === "windows") lines.push(`leaq ${symbol}(%rip), ${dst}`);
      else backend.loadGlobalAddress(lines, dst, symbol);
    },
    loadGlobalAddress(dst: string, label: string): void {
      onSymbol?.(label);
      backend.loadGlobalAddress(lines, dst, label);
    },
    callReg(reg: string): void {
      backend.callReg(lines, reg);
    },
    reserveOutgoingStackArgs(slotCount: number): void {
      backend.reserveOutgoingStackArgs(lines, slotCount, nextTemp);
    },
    releaseOutgoingStackArgs(slotCount: number): void {
      backend.releaseOutgoingStackArgs(lines, slotCount, nextTemp);
    },
    storeOutgoingStackArg(index: number, src: string): void {
      backend.storeOutgoingStackArg(lines, index, src, nextTemp);
    },
    storeOutgoingFloatStackArg(index: number, baseReg: string, offset: number, bits: 32 | 64): void {
      backend.storeOutgoingFloatStackArg(lines, index, baseReg, offset, bits, nextTemp);
    },
    loadIncomingStackArg(dst: string, index: number): void {
      backend.loadIncomingStackArg(lines, dst, index, nextTemp);
    },
    loadIncomingStackArgDyn(dst: string, indexReg: string): void {
      backend.loadIncomingStackArgDyn(lines, dst, indexReg, nextTemp);
    },
    reserveCallInfo(): void {
      backend.reserveCallInfo(lines);
    },
    storeCallInfo(slot: 0 | 1, src: string): void {
      backend.storeCallInfo(lines, slot, src);
    },
    bindCallInfo(outgoingSlotCount: number): void {
      backend.bindCallInfo(lines, outgoingSlotCount);
    },
    releaseCallInfo(): void {
      backend.releaseCallInfo(lines);
    },
    stashCallInfo(thisOffset: number, argcOffset: number): void {
      backend.stashCallInfo(lines, thisOffset, argcOffset, nextTemp);
    },
    storeFloatReturn(baseReg: string, offset: number, bits: 32 | 64): void {
      backend.storeFloatReturn(lines, baseReg, offset, bits, nextTemp);
    },
    loadFloatArg(index: number, baseReg: string, offset: number, bits: 32 | 64): void {
      backend.loadFloatArg(lines, index, baseReg, offset, bits, nextTemp);
    },
    storeFloatArg(index: number, baseReg: string, offset: number, bits: 32 | 64): void {
      backend.storeFloatArg(lines, index, baseReg, offset, bits, nextTemp);
    },
    moveFloatReturnFromCore(bits: 32 | 64): void {
      backend.moveFloatReturnFromCore?.(lines, bits);
    },
    promoteFloatReturnF32ToF64(): void {
      backend.promoteFloatReturnF32ToF64(lines);
    },
    loadFromReg(dst: string, baseReg: string, offset: number): void {
      backend.loadFromReg(lines, dst, baseReg, offset, nextTemp);
    },
    storeToReg(baseReg: string, offset: number, src: string): void {
      backend.storeToReg(lines, baseReg, offset, src, nextTemp);
    },
    loadFromRegSized(
      dst: string,
      baseReg: string,
      offset: number,
      bytes: 1 | 2 | 4 | 8,
      signed: boolean,
    ): void {
      backend.loadFromRegSized(lines, dst, baseReg, offset, bytes, signed, nextTemp);
    },
    storeToRegSized(
      baseReg: string,
      offset: number,
      src: string,
      bytes: 1 | 2 | 4 | 8,
    ): void {
      backend.storeToRegSized(lines, baseReg, offset, src, bytes, nextTemp);
    },
    emitCountedLoop(params): void {
      const lir = buildCountedLoopLir({
        loopLabel: params.loopLabel,
        endLabel: params.endLabel,
        start: params.start,
        end: params.end,
        step: params.step,
        exitCmpOp: inverseCmp(params.compare),
      });
      const regMap = allocateLinearScan(lir, backend.allocableRegs);
      for (const inst of lir.instructions) {
        switch (inst.kind) {
          case "label":
            backend.emitLabel(lines, inst.name);
            break;
          case "const":
            backend.movImm(lines, regMap.get(inst.dst)!, inst.value);
            break;
          case "addImm":
            backend.addImm(
              lines,
              regMap.get(inst.dst)!,
              regMap.get(inst.src)!,
              inst.value,
              nextTemp,
            );
            break;
          case "branchCmp":
            backend.branchCmp(
              lines,
              regMap.get(inst.left)!,
              regMap.get(inst.right)!,
              inst.op,
              inst.label,
            );
            break;
          case "jump":
            backend.jump(lines, inst.label);
            break;
        }
      }
    },
    allocHeap(dst, payloadBytes) {
      const allocBytes = HEAP_PAYLOAD_OFFSET + Math.max(0, payloadBytes);
      memoryTelemetryHelpersNeeded = true;
      memoryTelemetryHeapWrapperNeeded = true;
      backend.movImm(lines, backend.argRegs[0]!, allocBytes);
      backend.call(lines, NTSC_ALLOC_HEAP_SYMBOL);
      backend.mov(lines, dst, backend.returnReg);
      return dst;
    },
    initHeapHeader(base, kind, flags, shapeLabel, size) {
      const tmpR = reserveInternalTemp([base]);
      const tmp = tmpR.reg;
      const put = (offset: number, value: number): void => {
        const zero = value === 0 ? backend.zeroReg : undefined;
        if (zero === undefined) backend.movImm(lines, tmp, value);
        backend.storeToReg(lines, base, offset, zero ?? tmp, nextTemp);
      };
      put(HEAP_KIND_OFFSET, kind);
      put(HEAP_FLAGS_OFFSET, flags);
      if (shapeLabel) {
        backend.loadGlobalAddress(lines, tmp, shapeLabel);
        backend.storeToReg(lines, base, HEAP_SHAPE_OFFSET, tmp, nextTemp);
      } else put(HEAP_SHAPE_OFFSET, 0);
      put(HEAP_SIZE_OFFSET, size);
      releaseInternalTemp(tmp);
    },
    loadHeapKind(dst, base) {
      backend.loadFromReg(lines, dst, base, HEAP_KIND_OFFSET, nextTemp);
      return dst;
    },
    loadHeapFlags(dst, base) {
      backend.loadFromReg(lines, dst, base, HEAP_FLAGS_OFFSET, nextTemp);
      return dst;
    },
    loadHeapValueKind(dst, base) {
      return this.loadHeapKind(dst, base);
    },
    loadHeapShape(dst, base) {
      backend.loadFromReg(lines, dst, base, HEAP_SHAPE_OFFSET, nextTemp);
      return dst;
    },
    loadHeapSize(dst, base) {
      backend.loadFromReg(lines, dst, base, HEAP_SIZE_OFFSET, nextTemp);
      return dst;
    },
    storeHeapSize(base, src) {
      backend.storeToReg(lines, base, HEAP_SIZE_OFFSET, src, nextTemp);
    },
    loadStringLength(dst, base) {
      return this.loadHeapSlot(dst, base, 0);
    },
    loadStringDataPtr(dst, base) {
      return this.loadHeapSlot(dst, base, 1);
    },
    // Array indirect-data-pointer ops
    loadArrayCapacity(dst, base) {
      return this.loadHeapSlot(dst, base, 0);
    },
    storeArrayCapacity(base, src) {
      this.storeHeapSlot(base, 0, src);
    },
    loadArrayDataPtr(dst, base) {
      return this.loadHeapSlot(dst, base, 1);
    },
    storeArrayDataPtr(base, src) {
      this.storeHeapSlot(base, 1, src);
    },
    loadArrayElem(dst, base, index) {
      const dataPtr = reserveInternalTemp([dst, base]);
      this.loadArrayDataPtr(dataPtr.reg, base);
      backend.loadFromReg(lines, dst, dataPtr.reg, index * SLOT, nextTemp);
      releaseInternalTemp(dataPtr.reg);
      return dst;
    },
    storeArrayElem(base, index, src) {
      const dataPtr = reserveInternalTemp([base, src]);
      this.loadArrayDataPtr(dataPtr.reg, base);
      backend.storeToReg(lines, dataPtr.reg, index * SLOT, src, nextTemp);
      releaseInternalTemp(dataPtr.reg);
    },
    loadArrayElemDyn(dst, base, indexReg) {
      // Scratch interno (r0-r3/x0-x7), NAO o pool de temps do emitter: com `dst`,
      // `base` e `indexReg` vivos, tres temps do pool estouravam os 4 slots do
      // armv7 e o pool reentregava um registrador VIVO — storeArrayElemDyn gravava
      // o OFFSET no lugar do valor (`nums.push(7); nums[0]` lia lixo no P2).
      const dataPtr = reserveInternalTemp([dst, base, indexReg]);
      const offset = reserveInternalTemp([dst, base, indexReg, dataPtr.reg]);
      this.loadArrayDataPtr(dataPtr.reg, base);
      backend.movImm(lines, offset.reg, SLOT);
      backend.mul(lines, offset.reg, indexReg, offset.reg);
      backend.add(lines, dataPtr.reg, dataPtr.reg, offset.reg);
      backend.loadFromReg(lines, dst, dataPtr.reg, 0, nextTemp);
      releaseInternalTemp(offset.reg);
      releaseInternalTemp(dataPtr.reg);
      return dst;
    },
    storeArrayElemDyn(base, indexReg, src) {
      const dataPtr = reserveInternalTemp([base, indexReg, src]);
      const offset = reserveInternalTemp([base, indexReg, src, dataPtr.reg]);
      this.loadArrayDataPtr(dataPtr.reg, base);
      backend.movImm(lines, offset.reg, SLOT);
      backend.mul(lines, offset.reg, indexReg, offset.reg);
      backend.add(lines, dataPtr.reg, dataPtr.reg, offset.reg);
      backend.storeToReg(lines, dataPtr.reg, 0, src, nextTemp);
      releaseInternalTemp(offset.reg);
      releaseInternalTemp(dataPtr.reg);
    },
    allocRaw(dst, bytes) {
      const allocBytes = Math.max(0, bytes);
      memoryTelemetryHelpersNeeded = true;
      memoryTelemetryRawWrapperNeeded = true;
      backend.movImm(lines, backend.argRegs[0]!, allocBytes);
      backend.call(lines, NTSC_ALLOC_RAW_SYMBOL);
      backend.mov(lines, dst, backend.returnReg);
      return dst;
    },
    allocRawDyn(dst, bytesReg) {
      memoryTelemetryHelpersNeeded = true;
      memoryTelemetryRawWrapperNeeded = true;
      backend.mov(lines, backend.argRegs[0]!, bytesReg);
      backend.call(lines, NTSC_ALLOC_RAW_SYMBOL);
      backend.mov(lines, dst, backend.returnReg);
      return dst;
    },
    loadHeapSlot(dst, base, index) {
      backend.loadFromReg(
        lines,
        dst,
        base,
        HEAP_PAYLOAD_OFFSET + (index * SLOT),
        nextTemp,
      );
      return dst;
    },
    loadHeapSlotDyn(dst, base, indexReg) {
      // Scratch interno, nao o pool (ver loadArrayElemDyn).
      const slotOffset = reserveInternalTemp([dst, base, indexReg]);
      const payloadBase = reserveInternalTemp([dst, base, indexReg, slotOffset.reg]);
      backend.movImm(lines, slotOffset.reg, SLOT);
      backend.mul(lines, slotOffset.reg, indexReg, slotOffset.reg);
      backend.addImm(lines, payloadBase.reg, base, HEAP_PAYLOAD_OFFSET, nextTemp);
      backend.add(lines, payloadBase.reg, payloadBase.reg, slotOffset.reg);
      backend.loadFromReg(lines, dst, payloadBase.reg, 0, nextTemp);
      releaseInternalTemp(payloadBase.reg);
      releaseInternalTemp(slotOffset.reg);
      return dst;
    },
    jumpIfKind(value, kind, hit) {
      const seen = reserveInternalTemp([value]).reg, miss = `.L_not_kind_${lines.length}`;
      if (arch === "arm64") {
        lines.push(`tst ${value}, #${VALUE_TAG_MASK}`, `b.ne ${miss}`, `cbz ${value}, ${miss}`);
        lines.push(`ldr ${seen}, [${value}]`, `cmp ${seen}, #${kind}`, `b.eq ${hit}`);
      } else if (arch === "x86_64") {
        lines.push(`testq $${VALUE_TAG_MASK}, ${value}`, `jne ${miss}`, `testq ${value}, ${value}`, `je ${miss}`);
        lines.push(`cmpq $${kind}, (${value})`, `je ${hit}`);
      } else {
        this.isRefValue(seen, value);
        this.jumpIfZero(seen, miss);
        this.loadHeapKind(seen, value);
        backend.addImm(lines, seen, seen, -kind, nextTemp);
        this.jumpIfZero(seen, hit);
      }
      releaseInternalTemp(seen);
      backend.emitLabel(lines, miss);
    },
    jumpIfCompare(a, b, condition, label) { emitJumpIfCompare(lines, wordBranches(), a, b, condition, label); },
    jumpIfBits(value, bits, on, label) { emitJumpIfBits(lines, wordBranches(), value, bits, on, label); },
    jumpIfInts(a, b, both, label) {
      const seen = reserveInternalTemp([a, b]).reg;
      backend.and(lines, seen, a, b);
      emitJumpIfBits(lines, wordBranches(), seen, 1, both, label);
      releaseInternalTemp(seen);
    },
    propertySites: arch === "arm64" || (arch === "x86_64" && backend.argRegs.length >= 6),
    readAtSite(dst, object, site, miss) {
      const offset = offsetAtSite(object, [object], site, miss);
      lines.push(arch === "arm64" ? `ldr ${dst}, [${object}, ${offset}]` : `movq (${object},${offset}), ${dst}`);
      releaseInternalTemp(offset);
    },
    writeAtSite(object, src, site, miss) {
      const offset = offsetAtSite(object, [object, src], site, miss);
      lines.push(arch === "arm64" ? `str ${src}, [${object}, ${offset}]` : `movq ${src}, (${object},${offset})`);
      releaseInternalTemp(offset);
    },
    loadShapeKeyPtrDyn(dst, shapeBase, indexReg) {
      const slotOffset = reserveInternalTemp([dst, shapeBase, indexReg]);
      const entryBase = reserveInternalTemp([dst, shapeBase, indexReg, slotOffset.reg]);
      backend.movImm(lines, slotOffset.reg, SLOT * 2);
      backend.mul(lines, slotOffset.reg, indexReg, slotOffset.reg);
      backend.addImm(lines, entryBase.reg, shapeBase, SLOT, nextTemp);
      backend.add(lines, entryBase.reg, entryBase.reg, slotOffset.reg);
      backend.loadFromReg(lines, dst, entryBase.reg, 0, nextTemp);
      releaseInternalTemp(entryBase.reg);
      releaseInternalTemp(slotOffset.reg);
      return dst;
    },
    loadShapeKeyValueDyn(dst, shapeBase, indexReg) {
      const slotOffset = reserveInternalTemp([dst, shapeBase, indexReg]);
      const entryBase = reserveInternalTemp([dst, shapeBase, indexReg, slotOffset.reg]);
      backend.movImm(lines, slotOffset.reg, SLOT * 2);
      backend.mul(lines, slotOffset.reg, indexReg, slotOffset.reg);
      backend.addImm(lines, entryBase.reg, shapeBase, SLOT * 2, nextTemp);
      backend.add(lines, entryBase.reg, entryBase.reg, slotOffset.reg);
      backend.loadFromReg(lines, dst, entryBase.reg, 0, nextTemp);
      releaseInternalTemp(entryBase.reg);
      releaseInternalTemp(slotOffset.reg);
      return dst;
    },
    storeHeapSlot(base, index, src) {
      backend.storeToReg(
        lines,
        base,
        HEAP_PAYLOAD_OFFSET + (index * SLOT),
        src,
        nextTemp,
      );
    },
    storeHeapSlotDyn(base, indexReg, src) {
      const slotOffset = reserveInternalTemp([base, indexReg, src]);
      const payloadBase = reserveInternalTemp([base, indexReg, src, slotOffset.reg]);
      backend.movImm(lines, slotOffset.reg, SLOT);
      backend.mul(lines, slotOffset.reg, indexReg, slotOffset.reg);
      backend.addImm(lines, payloadBase.reg, base, HEAP_PAYLOAD_OFFSET, nextTemp);
      backend.add(lines, payloadBase.reg, payloadBase.reg, slotOffset.reg);
      backend.storeToReg(lines, payloadBase.reg, 0, src, nextTemp);
      releaseInternalTemp(payloadBase.reg);
      releaseInternalTemp(slotOffset.reg);
    },
    loadFieldSlot(dst, base, byteOffset) {
      backend.loadFromReg(lines, dst, base, byteOffset, nextTemp);
      return dst;
    },
    storeFieldSlot(base, byteOffset, src) {
      backend.storeToReg(lines, base, byteOffset, src, nextTemp);
    },
    testPresenceBit(dstFlag, base, presenceWordOffset, bitIndex) {
      const word = reserveInternalTemp([dstFlag, base]);
      const mask = reserveInternalTemp([dstFlag, base, word.reg]);
      const bits = reserveInternalTemp([dstFlag, base, word.reg, mask.reg]);
      const zero = reserveInternalTemp([dstFlag, base, word.reg, mask.reg, bits.reg]);
      backend.loadFromReg(lines, word.reg, base, presenceWordOffset, nextTemp);
      backend.movImm(lines, mask.reg, 1);
      if (bitIndex > 0) {
        backend.shlImm(lines, mask.reg, mask.reg, bitIndex);
      }
      backend.and(lines, bits.reg, word.reg, mask.reg);
      backend.movImm(lines, zero.reg, 0);
      backend.cmp(lines, dstFlag, bits.reg, zero.reg, "strictNe");
      releaseInternalTemp(zero.reg);
      releaseReservedTemps(zero.skipped);
      releaseInternalTemp(bits.reg);
      releaseReservedTemps(bits.skipped);
      releaseInternalTemp(mask.reg);
      releaseReservedTemps(mask.skipped);
      releaseInternalTemp(word.reg);
      releaseReservedTemps(word.skipped);
      return dstFlag;
    },
    setPresenceBit(base, presenceWordOffset, bitIndex) {
      const word = reserveInternalTemp([base]);
      const mask = reserveInternalTemp([base, word.reg]);
      const updated = reserveInternalTemp([base, word.reg, mask.reg]);
      backend.loadFromReg(lines, word.reg, base, presenceWordOffset, nextTemp);
      backend.movImm(lines, mask.reg, 1);
      if (bitIndex > 0) {
        backend.shlImm(lines, mask.reg, mask.reg, bitIndex);
      }
      backend.or(lines, updated.reg, word.reg, mask.reg);
      backend.storeToReg(lines, base, presenceWordOffset, updated.reg, nextTemp);
      releaseInternalTemp(updated.reg);
      releaseReservedTemps(updated.skipped);
      releaseInternalTemp(mask.reg);
      releaseReservedTemps(mask.skipped);
      releaseInternalTemp(word.reg);
      releaseReservedTemps(word.skipped);
    },
    clearPresenceBit(base, presenceWordOffset, bitIndex) {
      const word = reserveInternalTemp([base]);
      const mask = reserveInternalTemp([base, word.reg]);
      const invMask = reserveInternalTemp([base, word.reg, mask.reg]);
      const updated = reserveInternalTemp([base, word.reg, mask.reg, invMask.reg]);
      backend.loadFromReg(lines, word.reg, base, presenceWordOffset, nextTemp);
      backend.movImm(lines, mask.reg, 1);
      if (bitIndex > 0) {
        backend.shlImm(lines, mask.reg, mask.reg, bitIndex);
      }
      backend.not(lines, invMask.reg, mask.reg);
      backend.and(lines, updated.reg, word.reg, invMask.reg);
      backend.storeToReg(lines, base, presenceWordOffset, updated.reg, nextTemp);
      releaseInternalTemp(updated.reg);
      releaseReservedTemps(updated.skipped);
      releaseInternalTemp(invMask.reg);
      releaseReservedTemps(invMask.skipped);
      releaseInternalTemp(mask.reg);
      releaseReservedTemps(mask.skipped);
      releaseInternalTemp(word.reg);
      releaseReservedTemps(word.skipped);
    },
    cmpHeapShape(dstFlag, base, shapeLabel) {
      // Scratch interno, nao o pool (ver loadArrayElemDyn).
      const shapePtr = reserveInternalTemp([dstFlag, base]);
      const expected = reserveInternalTemp([dstFlag, base, shapePtr.reg]);
      backend.loadFromReg(lines, shapePtr.reg, base, HEAP_SHAPE_OFFSET, nextTemp);
      backend.loadGlobalAddress(lines, expected.reg, shapeLabel);
      backend.cmp(lines, dstFlag, shapePtr.reg, expected.reg, "strictEq");
      releaseInternalTemp(expected.reg);
      releaseInternalTemp(shapePtr.reg);
      return dstFlag;
    },
    branchOnHeapShape(value, shapeLabel, hit, miss) {
      const flag = reserveInternalTemp([value]);
      backend.andImm(lines, flag.reg, value, VALUE_TAG_MASK, nextTemp);
      backend.jumpIfNonZero(lines, flag.reg, miss);
      this.jumpIfZero(value, miss);
      this.cmpHeapShape(flag.reg, value, shapeLabel);
      branchOnDeadFlag(flag.reg, hit);
      releaseInternalTemp(flag.reg);
      releaseReservedTemps(flag.skipped);
    },
    allocStringObjectFromPtrLen(dst, ptrReg, lenReg) {
      const base = reserveInternalTemp([dst, ptrReg, lenReg]);
      if (arch === "x86_64") {
        lines.push(`pushq ${ptrReg}`);
        lines.push(`pushq ${lenReg}`);
      } else {
        lines.push(`str ${ptrReg}, [sp, #-16]!`);
        lines.push(`str ${lenReg}, [sp, #-16]!`);
      }
      this.allocHeap(dst, SLOT * 2);
      backend.mov(lines, base.reg, dst);
      this.initHeapHeader(base.reg, HEAP_KIND_STRING, 0, null, 0);
      if (arch === "x86_64") {
        lines.push(`popq ${lenReg}`);
        lines.push(`popq ${ptrReg}`);
      } else {
        lines.push(`ldr ${lenReg}, [sp], #16`);
        lines.push(`ldr ${ptrReg}, [sp], #16`);
      }
      backend.storeToReg(lines, base.reg, HEAP_SIZE_OFFSET, lenReg, nextTemp);
      const boxedLen = reserveInternalTemp([base.reg, dst, ptrReg, lenReg]);
      this.boxIntValue(boxedLen.reg, lenReg);
      this.storeHeapSlot(base.reg, 0, boxedLen.reg);
      this.storeHeapSlot(base.reg, 1, ptrReg);
      if (dst !== base.reg) {
        backend.mov(lines, dst, base.reg);
      }
      releaseInternalTemp(boxedLen.reg);
      releaseReservedTemps(boxedLen.skipped);
      releaseInternalTemp(base.reg);
      releaseReservedTemps(base.skipped);
      return dst;
    },

    emit(): string {
      if (useTsGcRuntime) {
        // The woven kernel references all 10 counter symbols (via
        // foreign.symbolAddress) and both alloc entry symbols regardless of
        // what the user program itself does, so force their definition.
        ensureMemoryTelemetryBss();
        memoryTelemetryHelpersNeeded = true;
      }
      emitMemoryTelemetryHelpers();
      emitGcCaptureRegistersShim();
      emitGcQueryStackBoundsShim();
      emitGcClockGettimeShim();
      // The page shims are pure kernel dependencies — only the woven TS GC
      // calls them, so they exist only in self-hosted images.
      if (useTsGcRuntime) {
        emitTsGcPageShims();
        emitHostEnteredShim();
      }
      const dataDirective = target.format === "macho" ? ".section __DATA,__data" : ".section .data";
      const bssDirective = target.format === "macho" ? ".section __DATA,__bss" : ".section .bss";
      const shouldEmitGcRootMarkers = usesSharedGcRuntime;
      const hasData = dataChunks.length + stringChunks.length > 0;
      // The strings come last: what is written to (the number buffer) stays before them.
      const mark = (label: string): string[] => constantDataMarked ? ["  .p2align 3", `${label}:`] : [];
      const dataSection =
        hasData
          ? [
              dataDirective,
              ...mark(".L_ntsc_constant_data"),
              ...dataChunks.map((c) => `  ${c}`),
              ...mark(".L_ntsc_constant_strings"),
              ...stringChunks.map((c) => `  ${c}`),
              ...mark(".L_ntsc_constant_data_end"),
            ].join(
              "\n",
            ) + "\n\n"
          : "";
      const bssSection =
        bssChunks.length > 0 || shouldEmitGcRootMarkers
          ? [
              bssDirective,
              // The roots are what the program can write to: a literal, a shape and a number of the data never lead to the heap, and
              // they are most of a big program (2.2 MB of the 2.7 MB read at each collection of an app).
              ...(shouldEmitGcRootMarkers
                ? [
                    "  .p2align 3",
                    `.globl ${NTSC_GC_ROOTS_START}`,
                    ...(target.platform === "android" ? [`.hidden ${NTSC_GC_ROOTS_START}`] : []),
                    `${NTSC_GC_ROOTS_START}:`,
                  ]
                : []),
              ...bssChunks,
              ...(shouldEmitGcRootMarkers
                ? [
                    `.globl ${NTSC_GC_ROOTS_END}`,
                    ...(target.platform === "android" ? [`.hidden ${NTSC_GC_ROOTS_END}`] : []),
                    `${NTSC_GC_ROOTS_END}:`,
                  ]
                : []),
            ].join("\n") + "\n\n"
          : "";
      const constDirective = target.format === "macho" ? ".section __DATA_CONST,__const" : '.section .data.rel.ro,"aw"';
      const constSection = constChunks.length > 0 ? [constDirective, ...constChunks.map((c) => `  ${c}`)].join("\n") + "\n\n" : "";
      const unscannedDirective = target.format === "macho" ? ".section __DATA,__ntsc_sites" : target.format === "elf" ? '.section .data.ntsc_sites,"aw"' : ".section .data";
      const unscannedSection = unscannedChunks.length > 0 ? [unscannedDirective, "  .p2align 4", ...unscannedChunks.map((c) => `  ${c}`)].join("\n") + "\n\n" : "";
      const preamble = backend.entryWrapper();
      const hostInitializer = target.platform === "windows" ? emitWindowsHostEntry("main", [], target.artifactMode === "shared").join("\n") : "";
      const assembly = [
        dataSection,
        bssSection,
        constSection,
        unscannedSection,
        hostInitializer,
        ...(target.platform === "windows" && target.artifactMode === "shared" ? emitWindowsRuntimeInitializer() : []),
        preamble,
        // linhas vazias: instrucoes removidas por `post/` (o comprimento de `lines` fica estavel: rotulos usam lines.length)
        ...(postPassRemovedLines ? lines.filter((l) => l !== "") : lines).map((l) => `  ${l}`),
      ].join("\n");
      return target.platform === "windows" ? finalizeWindowsAssembly(assembly)
        : arch === "x86_64" && target.format === "elf" ? finalizeX86ElfAssembly(assembly, target.artifactMode === "shared")
        : assembly;
    },
  } satisfies AssemblyBuilder;

  return api;
}
