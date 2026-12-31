/**
 * Shared emitter state and internal contracts used across modules.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { AbsentListExit } from "./absent-list.ts";
import type { Machine } from "./numeric/machine.ts";
import { numberProofEnabled } from "./f64-abi.ts";
import type {
  IRFunctionDeclaration,
  IRNode,
  TopLevelStmt,
} from "../../ir/nodes.ts";
import type { OptLevel, OptimizerHint } from "../../optimizer/types.ts";
import type { AssemblyBuilder, OutputStream } from "@meedwire/ts-native-asm";
import { isExportedSharedSymbol } from "@meedwire/ts-native-asm/exported-symbols";
import type { RuntimeCapabilityManifest } from "../../runtime/capability-types.ts";
import type {
  RuntimeArrayLiteralHint,
  RuntimeObjectShapeHint,
  RuntimeShapeDescriptor,
} from "../../runtime/core-types.ts";
import {
  NATIVE_TS_JSON_INTRINSICS,
  NATIVE_TS_MEM_INTRINSICS,
  NATIVE_TS_U32_INTRINSICS,
  NATIVE_TS_CRYPTO_INTRINSICS,
  NATIVE_TS_ERROR_INTRINSICS,
  NATIVE_TS_NUMBER_INTRINSICS,
  NATIVE_TS_PERFORMANCE_INTRINSICS,
  NATIVE_TS_TIMER_INTRINSICS,
  NATIVE_TS_STRING_INTRINSICS,
  NATIVE_TS_ARRAY_INTRINSICS,
} from "../../features/ts/catalog.ts";
import { ProgramFunctions, refuseCut } from "./program-functions.ts";
import { ScopeStack } from "./scope.ts";
import { F64_SLOT_INTRINSIC, type F64FunctionAbi, type F64WrapperOp } from "./f64-abi.ts";
import { collectParamCallers, type ParamCallers } from "./param-callers.ts";
import { collectReassigned, keepsProperty, type Reassigned } from "./reassigned.ts";

/**
 * The environment record a closure reads its captured bindings from. Its shape
 * hint is installed from the scope that CREATED the record (a captured
 * parameter's slot starts as `Identifier <param>`) and read from the closure's.
 */
export const CLOSURE_ENVIRONMENT_NAME = "_env";

/**
 * Whether the type of an environment-record hint value can be inferred from
 * another scope. Only values that mean the same everywhere qualify; an
 * identifier (or an expression over one) names a binding of the creator's
 * scope, and re-evaluating it in the closure's scope reads another binding or
 * a same-named top-level function (`a1 name` printed `[function]`).
 */
function isScopeIndependentHintValue(node: IRNode): boolean {
  switch (node.kind) {
    case "Literal":
    case "StringLiteral":
    case "BooleanLiteral":
    case "NullLiteral":
    case "UndefinedLiteral":
    case "TemplateLiteral":
    case "ObjectLiteral":
    case "ArrayLiteral":
    case "Closure":
    case "NewError":
      return true;
    default:
      return false;
  }
}

export const ANSI = {
  yellow: "\x1b[33m",
  reset: "\x1b[0m",
  clear: "\x1b[2J\x1b[H",
} as const;

export const CONSOLE_METHODS = [
  "log",
  "info",
  "warn",
  "error",
  "debug",
  "trace",
  "exception",
  "dir",
  "dirxml",
  "table",
  "count",
  "countReset",
  "group",
  "groupCollapsed",
  "time",
  "timeLog",
  "timeEnd",
  "timeStamp",
  "assert",
  "profile",
  "profileEnd",
  "clear",
] as const;

const FRACTIONAL_CALL_NAMES = new Set<string>([
  NATIVE_TS_PERFORMANCE_INTRINSICS.nowNative,
  NATIVE_TS_PERFORMANCE_INTRINSICS.timeOriginNative,
  NATIVE_TS_PERFORMANCE_INTRINSICS.nowValue,
  NATIVE_TS_PERFORMANCE_INTRINSICS.findMark,
  NATIVE_TS_PERFORMANCE_INTRINSICS.apiNow,
  NATIVE_TS_NUMBER_INTRINSICS.addNative,
  NATIVE_TS_NUMBER_INTRINSICS.subNative,
  NATIVE_TS_NUMBER_INTRINSICS.mulNative,
  NATIVE_TS_NUMBER_INTRINSICS.divNative,
  NATIVE_TS_NUMBER_INTRINSICS.normalizeIntNative,
  F64_SLOT_INTRINSIC,
]);

const BOOLEAN_CALL_NAMES = new Set<string>([
  NATIVE_TS_NUMBER_INTRINSICS.geNative,
  NATIVE_TS_NUMBER_INTRINSICS.leNative,
  NATIVE_TS_NUMBER_INTRINSICS.gtNative,
  NATIVE_TS_NUMBER_INTRINSICS.ltNative,
  NATIVE_TS_NUMBER_INTRINSICS.strictEqNative,
  NATIVE_TS_NUMBER_INTRINSICS.strictNeNative,
  NATIVE_TS_TIMER_INTRINSICS.armNative,
  NATIVE_TS_TIMER_INTRINSICS.cancelNative,
  NATIVE_TS_TIMER_INTRINSICS.refreshNative,
]);

const CALL_RETURN_TYPE_OVERRIDES = new Map<string, VarType>([
  [NATIVE_TS_ERROR_INTRINSICS.withMessage, "error"],
  [NATIVE_TS_ARRAY_INTRINSICS.spliceNative, "array"],
  [NATIVE_TS_STRING_INTRINSICS.lengthNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.byteLengthNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.byteAtNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.hashBytesNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.fromCodeUnitNative, "string"],
  [NATIVE_TS_STRING_INTRINSICS.sliceNative, "string"],
  [NATIVE_TS_STRING_INTRINSICS.fromBytesNative, "string"],
  [NATIVE_TS_STRING_INTRINSICS.sealNative, "string"],
  [NATIVE_TS_STRING_INTRINSICS.outNative, "string"],
  [NATIVE_TS_STRING_INTRINSICS.dataAddressNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.indexOfNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.lastIndexOfNative, "number"],
  [NATIVE_TS_STRING_INTRINSICS.lengthApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.charCodeAtApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.byteLengthApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.byteAtApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.byteSliceApi, "string"],
  [NATIVE_TS_STRING_INTRINSICS.byteIndexOfApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.byteLastIndexOfApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.charAtApi, "string"],
  [NATIVE_TS_STRING_INTRINSICS.sliceApi, "string"],
  [NATIVE_TS_STRING_INTRINSICS.substringApi, "string"],
  [NATIVE_TS_STRING_INTRINSICS.indexOfApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.lastIndexOfApi, "number"],
  [NATIVE_TS_STRING_INTRINSICS.startsWithApi, "boolean"],
  [NATIVE_TS_STRING_INTRINSICS.endsWithApi, "boolean"],
  [NATIVE_TS_STRING_INTRINSICS.includesApi, "boolean"],
  [NATIVE_TS_TIMER_INTRINSICS.reserveNative, "number"],
  [NATIVE_TS_TIMER_INTRINSICS.popReadyNative, "number"],
  [NATIVE_TS_TIMER_INTRINSICS.waitReadyOrEmptyNative, "number"],
  [NATIVE_TS_TIMER_INTRINSICS.activeCountNative, "number"],
  [NATIVE_TS_TIMER_INTRINSICS.clockNative, "number"],
  [NATIVE_TS_TIMER_INTRINSICS.shutdownNative, "undefined"],
  // native:mem integer reads yield integer Values — mark them "number" so
  // arithmetic on them (e.g. sec * 1_000_000_000 for ns timestamps ~1.75e18)
  // takes the exact 64-bit integer lane instead of the lossy double runtime path.
  [NATIVE_TS_MEM_INTRINSICS.readU8Native, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readI8Native, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readU16Native, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readI16Native, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readU32Native, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readI32Native, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readUsizeNative, "number"],
  [NATIVE_TS_MEM_INTRINSICS.readF64Native, "fractional-number"],
  [NATIVE_TS_MEM_INTRINSICS.addrNative, "number"],
  [NATIVE_TS_MEM_INTRINSICS.wordBytesNative, "number"],
  [NATIVE_TS_MEM_INTRINSICS.valueAddressNative, "number"],
  [NATIVE_TS_U32_INTRINSICS.from, "number"],
  [NATIVE_TS_U32_INTRINSICS.to, "number"],
  [NATIVE_TS_U32_INTRINSICS.add, "number"],
  [NATIVE_TS_U32_INTRINSICS.sub, "number"],
  [NATIVE_TS_U32_INTRINSICS.mul, "number"],
  [NATIVE_TS_U32_INTRINSICS.and, "number"],
  [NATIVE_TS_U32_INTRINSICS.or, "number"],
  [NATIVE_TS_U32_INTRINSICS.xor, "number"],
  [NATIVE_TS_U32_INTRINSICS.shl, "number"],
  [NATIVE_TS_U32_INTRINSICS.ushr, "number"],
  [NATIVE_TS_U32_INTRINSICS.eq, "boolean"],
  [NATIVE_TS_U32_INTRINSICS.lt, "boolean"],
  [NATIVE_TS_U32_INTRINSICS.le, "boolean"],
  [NATIVE_TS_U32_INTRINSICS.gt, "boolean"],
  [NATIVE_TS_U32_INTRINSICS.ge, "boolean"],
  [NATIVE_TS_CRYPTO_INTRINSICS.hasAes, "boolean"],
  [NATIVE_TS_CRYPTO_INTRINSICS.hasSha256, "boolean"],
  [NATIVE_TS_CRYPTO_INTRINSICS.aes128ExpandKey, "undefined"],
  [NATIVE_TS_CRYPTO_INTRINSICS.aes128EncryptBlock, "undefined"],
  [NATIVE_TS_CRYPTO_INTRINSICS.aes128Ctr, "undefined"],
  [NATIVE_TS_CRYPTO_INTRINSICS.ghash, "undefined"],
  [NATIVE_TS_CRYPTO_INTRINSICS.sha256Blocks, "undefined"],
]);

export type Symtab = {
  get(name: string): string | undefined;
  set?(name: string, slot: string): void;
};

export type ExprEmitter = (n: IRNode, symtab: Symtab) => string;
export type StatementEmitter = (stmt: TopLevelStmt) => void;

export type VarType =
  | "number"
  | "fractional-number"
  | "boolean"
  | "null"
  | "undefined"
  | "string"
  | "unknown"
  | "exception"
  | "object"
  | "array"
  | "function"
  | "error";

/** Saida de escopo de um try/catch/finally. Vive enquanto try e catch sao
 *  emitidos. Return, break e continue removem cada frame antes de emitir seu
 *  finally, preservando os frames externos para um controle abrupto aninhado.
 *  O catch reutiliza seu registro de excecao para conduzir throws ao finally. */
/**
 * Parametros do `function` declarado `name` (0 se nao ha). Fonte unica da aridade que o
 * emissor (expr.ts, chamada direta) reserva em slots de frame e que o planejador de frame
 * (frame-planner.ts) conta: os dois lados tem de concordar, senao o orcamento estoura.
 */
export function declaredFunctionParamCount(
  functionDecls: readonly IRFunctionDeclaration[],
  name: string,
): number {
  return arityOf(functionDecls).byName.get(name) ?? 0;
}

interface Arity { readonly count: number; readonly byName: ReadonlyMap<string, number>; readonly largest: number }
/** The list is read once per program: every call asks, and the list grows with the program. A body may be replaced in it, a signature is not. */
const arities = new WeakMap<readonly IRFunctionDeclaration[], Arity>();
function arityOf(functionDecls: readonly IRFunctionDeclaration[]): Arity {
  const known = arities.get(functionDecls);
  if (known !== undefined && known.count === functionDecls.length) return known;
  const byName = new Map<string, number>();
  let largest = 0;
  for (const { name, params } of functionDecls) {
    if (!byName.has(name)) byName.set(name, params.length);
    largest = Math.max(largest, params.length);
  }
  const arity = { count: functionDecls.length, byName, largest };
  arities.set(functionDecls, arity);
  return arity;
}
/** The most parameters any declared function has: what a call with an unknown target has to fill. */
export function largestParamCount(functionDecls: readonly IRFunctionDeclaration[]): number {
  return arityOf(functionDecls).largest;
}

export interface ScopeExitTarget {
  oldJmpBufLabel: string;
  finallyBody: TopLevelStmt[] | undefined;
}

export interface ExceptionHandlerTarget {
  catchLabel: string;
  hasCatch: boolean;
  finallyLabel: string;
  /** Label do jmp_buf de fora, para restaurar ao SAIR do try por qualquer via. */
  oldJmpBufLabel: string;
  /** Corpo do finally. Um `return` dentro do try tem que EXECUTA-LO antes de ir
   *  para o epilogo — o fallthrough nao e o unico jeito de sair de um try. */
  finallyBody: TopLevelStmt[] | undefined;
}

export interface EmitterContext {
  asm: AssemblyBuilder;
  nativeConsoleNames: Set<string>;
  nativeObjectsGetObjectName: string | null;
  nativePerformanceEnabled: boolean;
  nativePerformanceObserverEnabled: boolean;
  nativePerformanceObjectNames: Set<string>;
  runtimeCapabilities: RuntimeCapabilityManifest;
  optLevel: OptLevel;
  optimizationHints: Map<string, OptimizerHint>;
  sourceFile: string | null;
  disableExpectToBeFallback: boolean;
  mainExitCodeVarName: string | null;

  scope: ScopeStack;
  symtab: Symtab;

  functionDecls: IRFunctionDeclaration[];
  /**
   * Assembly symbol of an IR function. A user function is namespaced
   * (`__ntsc_fn_<name>`): emitted raw, `function main()` collided with the entry
   * point and `function close()` took over the libc `close` the program's own FFI
   * calls in the same image. ABI exports, FFI wrappers, JNI entries, registered
   * host prefixes and runtime names (`ntsc_`, `__ntsc_`) keep their names.
   */
  functionSymbol(name: string): string;
  /** Functions whose symbol is the entry of the numeric lane. */
  readonly numericEntries: Set<string>;
  /** Symbol of the version of a function that takes any Value. */
  generalSymbol(name: string): string;
  /**
   * The function reads the call's `this` or argument count (`bindsThis`, rest
   * parameter): every call to it passes the call-info block.
   */
  functionReadsCallInfo(name: string): boolean;
  /**
   * Symbol for a call or a function value of the program. The name of a function
   * with `@abi("value")` is the entry for assembly, which has no environment
   * before its arguments: the program calls another symbol, emitted when asked.
   */
  programSymbol(name: string): string;
  /** Functions with `@abi("value")` that the program itself calls. */
  readonly valueAbiCalls: Set<string>;
  /** Some function reads call info, so a call through a value must pass it. */
  callInfoUsed: boolean;
  /** A call with a run-time argument list needs the `ntsc_apply_call` helper. */
  runtimeApplyCallUsed: boolean;
  /** A runtime called __ntsc_json_object_keys_api / __ntsc_json_value_kind_api directly. */
  runtimeJsonObjectKeysUsed: boolean;
  /** Global cell holding the single function object of each top-level function used as a value. */
  functionValueCells: Map<string, string>;
  runtimeJsonValueKindUsed: boolean;
  /** An index read with a key that may be a double needs `ntsc_value_to_array_index`. */
  runtimeArrayIndexHelperUsed: boolean;
  mainStmts: TopLevelStmt[];
  functionNames: ReadonlySet<string>;
  rawAbiFunctionNames: Set<string>;
  functionReturnTypes: Map<string, VarType>;
  functionParamShapeHints: Map<string, Map<number, RuntimeObjectShapeHint>>;
  functionParamShapeHintConflicts: Map<string, Set<number>>;
  paramCallers: ParamCallers;
  functionParamValueTypeHints: Map<string, Map<number, VarType>>;
  functionEnvShapeHints: Map<string, RuntimeObjectShapeHint>;

  countLabels: Map<string, string>;
  varBssIndex: number;
  labelCounter: number;
  ifLabelCounter: number;
  varTypes: Map<string, VarType>;
  reassigned: Reassigned;
  functionValueReturnTypesBySlot: Map<string, VarType>;
  varStringKnownLength: Map<string, number>;
  shapeHintBySlot: Map<string, RuntimeObjectShapeHint>;
  dynamicShapeSlots: Set<string>;
  arrayLiteralHintBySlot: Map<string, RuntimeArrayLiteralHint>;
  emittedShapeDescriptors: Map<string, RuntimeShapeDescriptor>;
  staticStringObjects: Map<string, { objectLabel: string; dataLabel: string; len: number; byteLen: number }>;
  /**
   * Literal fracionario -> label do objeto `HeapKind.Number` ESTATICO em `.data`,
   * chaveado pelo padrao de bits do f64. Espelha `staticStringObjects`: sem isso
   * cada AVALIACAO de `x * 0.5` chamava `ntsc_number_from_f64` e alocava 40 bytes
   * para reconstruir a mesma constante.
   */
  staticNumberObjects: Map<string, string>;
  /**
   * Label da tabela de 256 slots com as strings de 1 byte internadas
   * (codigos 1..127 apontam para objetos String estaticos; 0 e 128..255 sao
   * slots nulos e caem no caminho de alocacao). Criada sob demanda pelo
   * emitNativeStringFromCodeUnit — charAt/fromCharCode de ASCII deixa de alocar.
   */
  staticSingleByteTableLabel?: string;
  nativeJsonTypedSchemaBlobs: Map<string, string>;
  varStringFromPtrBySlot: Set<string>;
  varErrorStructBySlot: Set<string>;
  runtimeStrcatUsed: boolean;
  runtimeTextJoinUsed: boolean;
  runtimeStrsliceUsed: boolean;
  runtimeNumberHelpersUsed: boolean;
  /** A native:crypto kernel was called: the backend appends its helpers. */
  runtimeCryptoHelpersUsed: boolean;
  /**
   * Raw lane: module-level integer constants, by slot. A top-level `decl` with an
   * integer literal whose name no statement ever mutates or redeclares is read
   * as an immediate by raw-lane code instead of a load from its global.
   */
  rawConstantCandidates: Set<TopLevelStmt>;
  rawConstantBySlot: Map<string, number>;
  /** Emitted fallback calls, distinct from pre-lowering capability estimates. */
  runtimePropertyFallbackCallEmitted: boolean;
  /** Some read or write remembers the shape it saw (`reservePropertySite`): the helpers that teach it are emitted. */
  runtimePropertySiteUsed: boolean;
  /** Some shape has a key that the lists of keys pass over (a private name, the setter of a literal). */
  runtimeHiddenKeysUsed: boolean;
  /** Some call binds a class method at run time: the helper that makes its record is emitted. */
  runtimeMethodEnvironmentUsed: boolean;
  runtimeMethodObjectUsed: boolean;
  runtimeArrayGrowUsed: boolean;
  runtimeStringAppendUsed: boolean;
  /** Class members whose environment parameter is the receiver (`receiver-members.ts`). */
  receiverMembers: ReadonlySet<string>;
  /** The classes that are not at the top of a module (`local-classes.ts`). */
  localClasses: ReadonlyMap<string, IRObjectLiteral>;
  /** Constructors that only give their arguments to `super`, with how many they take (`null` for any). */
  passingConstructors: ReadonlyMap<string, number | null>;
  runtimePropertyPresenceCallEmitted: boolean;
  runtimePerformanceHelpersUsed: boolean;
  runtimePerformanceNowHelperUsed: boolean;
  runtimePerformanceTimeOriginHelperUsed: boolean;

  FRAME_PREFIX: string;
  activeFrame: {
    paramOffsets: Map<string, number>;
    nextLocal: number;
    localBudget: number;
    slotKey: string;
  } | null;
  /** The frame of `main` while the statements of the modules are emitted. */
  moduleFrame: { statement: number; nextLocal: number; readonly localBudget: number } | null;

  breakTargets: Array<{ label?: string; endLabel: string; handlerDepth: number }>;
  continueTargets: Array<{ label?: string; continueLabel: string; handlerDepth: number }>;
  exceptionHandlerStack: ExceptionHandlerTarget[];
  scopeExitStack: ScopeExitTarget[];
  // Profundidade do scopeExitStack na ENTRADA do corpo da funcao atual: um
  // `return` so processa (restore de jmp_buf + finally) os frames acima disso.
  // Os de baixo pertencem a funcao de fora quando a emissao esta aninhada.
  functionScopeExitBaseDepth: number;
  exceptionValueBssAdded: boolean;
  currentJmpBufBssAdded: boolean;
  errorStructBssAdded: boolean;
  performanceNowTimevalBssAdded: boolean;
  currentFunctionName: string | null;
  // Lane RAW ativo: a função sendo emitida pertence a um módulo `"use raw"`. Quando
  // true, `number` é palavra crua (ver IRFunctionDeclaration.rawLane). Só e lido
  // quando o lane esta habilitado pelo backend (rawLaneEnabled); fora disso e inerte.
  rawLaneActive: boolean;
  // Raiz da expressao-instrucao sendo emitida, cujo valor ninguem le (`a[i] = v;`, `a[i] += v;`, update de
  // `for`). A lane de double (number-lane.ts) so dispensa o box do valor da atribuicao a elemento de array
  // tipado quando o no e esta raiz; qualquer outra posicao produz o valor.
  discardedExpr: IRNode | null;
  // Interruptor global do lane raw. `NTSC_RAW_LANE=0` desliga — com ele desligado a
  // emissao e byte-identica a de antes do lane existir (gate: scripts/compiler/asm-baseline.ts).
  rawLaneEnabled: boolean;
  /** Functions of raw modules keep their words in registers (`numeric/words.ts`) instead of the frame. */
  rawMachine: Machine | null;

  emitExpr: ExprEmitter;
  /**
   * Convencao FP interna (f64-abi.ts): funcoes privadas cujo argumento/retorno `number` viaja em d{k}/d0.
   * Vazio com a chave desligada, no armv7 e fora do alvo de 64 bits: a emissao fica byte-identica.
   */
  f64Abi: ReadonlyMap<string, F64FunctionAbi>;
  /** Funcoes que so repassam dois argumentos a um intrinseco aritmetico de `native:number`. */
  f64Wrappers: ReadonlyMap<string, F64WrapperOp>;
  /** Id de slot FP (parametro/local cru da funcao em emissao) -> deslocamento a partir do registrador de frame. */
  f64SlotOffsets: Map<number, number>;
  /** Where the function being emitted throws for a list that is not there (absent-list.ts); null outside a function. */
  absentList: AbsentListExit | null;
  /** Emite a chamada direta a uma funcao FP e deixa o retorno em d0 (nao boxa). */
  emitF64Call: (node: Extract<IRNode, { kind: "Call" }>, symtab: Symtab) => void;
  /** Endereco de um acesso `native:mem` (base + deslocamento literal), para a lane de double ler `mem.readF64/F32` direto. */
  emitMemAddress: (args: readonly IRNode[], symtab: Symtab) => { addrReg: string; constOff: number };
  /** Raw lane: branch to `falseLabel` unless the comparison holds; false if not a comparison. */
  /** Goes to `target` when the truth of `node` is `when` (`conditions.ts`). */
  emitBranch: (node: IRNode, symtab: Symtab, target: string, when: boolean) => void;
  emitRawBranchUnless: (condition: IRNode, symtab: Symtab, falseLabel: string) => boolean;
  emitStatement: StatementEmitter;
  emitPerformanceTick: () => void;
  emitConsoleCall: (n: Extract<IRNode, { kind: "Call" }>, symtab: Symtab) => void;

  wrapYellow(s: string): string;
  writeStdoutSafe(label: string, stream?: OutputStream): void;
  isConsoleCall(node: IRNode): node is Extract<IRNode, { kind: "Call" }>;
  isConsoleLog(node: IRNode): boolean;
  getExpectToBeArgs(
    node: Extract<IRNode, { kind: "Call" }>,
  ): { actual: IRNode; expected: IRNode } | null;
  getCountBssLabel(label: string): string;
  tryConstantFold(node: IRNode): number | boolean | null;
  inferVarType(node: IRNode): VarType;
  ensureExceptionRuntimeSlots(): void;
}

export function createEmitterContext(params: {
  asm: AssemblyBuilder;
  statements: TopLevelStmt[];
  cut?: ReadonlySet<string>;
  nativeConsoleNames: Set<string>;
  nativeObjectsGetObjectName: string | null;
  nativePerformanceEnabled: boolean;
  nativePerformanceObserverEnabled: boolean;
  nativePerformanceObjectNames: Set<string>;
  runtimeCapabilities: RuntimeCapabilityManifest;
  optLevel: OptLevel;
  optimizationHints: Map<string, OptimizerHint>;
  sourceFile: string | null;
  disableExpectToBeFallback: boolean;
  mainExitCodeVarName: string | null;
  receiverMembers: ReadonlySet<string>;
  localClasses: ReadonlyMap<string, IRObjectLiteral>;
  passingConstructors: ReadonlyMap<string, number | null>;
}): EmitterContext {
  function collectNativeJsonTypedSchemaBlobs(
    statements: readonly TopLevelStmt[],
  ): Map<string, string> {
    const out = new Map<string, string>();

    const visitNode = (node: IRNode): void => {
      switch (node.kind) {
        case "Call":
          if (
            node.callee.kind === "Identifier" &&
            node.callee.name === NATIVE_TS_JSON_INTRINSICS.parseTypedNative
          ) {
            const blobArg = node.args[1];
            if (blobArg?.kind === "StringLiteral") {
              const match = /^JTP1\|([^|]+)\|/.exec(blobArg.value);
              if (match) {
                out.set(match[1], blobArg.value);
              }
            }
          }
          visitNode(node.callee);
          if (node.thisArg) visitNode(node.thisArg);
          for (const arg of node.args) visitNode(arg);
          return;
        case "Binary":
        case "NullishCoalescing":
          visitNode(node.left);
          visitNode(node.right);
          return;
        case "Unary":
          visitNode(node.operand);
          return;
        case "Conditional":
          visitNode(node.condition);
          visitNode(node.consequent);
          visitNode(node.alternate);
          return;
        case "TemplateLiteral":
        case "TaggedTemplate":
          if (node.kind === "TaggedTemplate") visitNode(node.tag);
          for (const expr of node.expressions) visitNode(expr);
          return;
        case "ObjectLiteral":
          for (const property of node.properties) visitNode(property.value);
          return;
        case "ArrayLiteral":
          for (const element of node.elements) visitNode(element);
          return;
        case "Closure":
          visitNode(node.environment);
          return;
        case "Assignment":
          visitNode(node.target);
          visitNode(node.value);
          return;
        case "MemberAccess":
          visitNode(node.object);
          if (typeof node.property !== "string") visitNode(node.property);
          return;
        case "LoadField":
        case "CheckPresence":
        case "SetPresence":
        case "ClearPresence":
          visitNode(node.object);
          return;
        case "StoreField":
          visitNode(node.object);
          visitNode(node.value);
          return;
        case "AwaitExpression":
          visitNode(node.operand);
          return;
        case "PrefixIncDec":
        case "PostfixIncDec":
          visitNode(node.target);
          return;
        default:
          return;
      }
    };

    const visitStmt = (stmt: TopLevelStmt): void => {
      switch (stmt.kind) {
        case "decl":
          visitNode(stmt.initializer);
          return;
        case "expr":
          visitNode(stmt.ir);
          return;
        case "return":
          if (stmt.value) visitNode(stmt.value);
          return;
        case "if":
          visitNode(stmt.condition);
          for (const child of stmt.then) visitStmt(child);
          for (const child of stmt.else ?? []) visitStmt(child);
          return;
        case "for":
          for (const child of stmt.init) visitStmt(child);
          visitNode(stmt.condition);
          if (stmt.update) visitNode(stmt.update);
          for (const child of stmt.body) visitStmt(child);
          return;
        case "forIn":
          visitNode(stmt.object);
          for (const child of stmt.body) visitStmt(child);
          return;
        case "forOf":
          visitNode(stmt.iterable);
          for (const child of stmt.body) visitStmt(child);
          return;
        case "while":
        case "doWhile":
          visitNode(stmt.condition);
          for (const child of stmt.body) visitStmt(child);
          return;
        case "switch":
          visitNode(stmt.discriminant);
          for (const clause of stmt.clauses) {
            if (clause.type === "case") visitNode(clause.value);
            for (const child of clause.body) visitStmt(child);
          }
          return;
        case "try":
          for (const child of stmt.tryBody) visitStmt(child);
          for (const child of stmt.catchClause?.body ?? []) visitStmt(child);
          for (const child of stmt.finallyBlock ?? []) visitStmt(child);
          return;
        case "throw":
          visitNode(stmt.expression);
          return;
        case "function":
          for (const child of stmt.body) visitStmt(child);
          return;
        case "break":
        case "continue":
          return;
      }
    };

    for (const stmt of statements) visitStmt(stmt);
    return out;
  }

  function isRawJniEntryFunction(fn: IRFunctionDeclaration): boolean {
    if (fn.ffi) return false;
    return (
      fn.rawAbi === "jni" ||
      fn.rawAbi === "c" ||
      fn.rawJniParamAbiKinds !== undefined ||
      fn.rawJniReturnAbiKind !== undefined ||
      fn.rawJniReturnKind !== undefined
    );
  }

  const functionDecls = params.statements.filter(
    (s): s is IRFunctionDeclaration => s.kind === "function",
  );
  const mainStmts = params.statements.filter((s) => s.kind !== "function");
  const functionNames = new ProgramFunctions(functionDecls.map((f) => f.name), refuseCut(params.cut));
  const rawAbiFunctionNames = new Set(
    functionDecls.filter(isRawJniEntryFunction).map((fn) => fn.name),
  );
  const nativeJsonTypedSchemaBlobs = collectNativeJsonTypedSchemaBlobs(params.statements);
  const functionReturnTypes = new Map<string, VarType>();
  for (const fn of functionDecls) {
    const inferred = inferFunctionReturnType(fn);
    if (inferred) {
      functionReturnTypes.set(fn.name, inferred);
    }
  }
  for (const fn of functionDecls) {
    const inferred = inferFunctionReturnType(fn, functionReturnTypes);
    if (inferred) {
      functionReturnTypes.set(fn.name, inferred);
    }
  }
  const functionSymbols = new Map<string, string>();
  const numericEntries = new Set<string>();
  const valueAbi = new Set<string>(), valueAbiCalls = new Set<string>();
  for (const fn of functionDecls) {
    const publicName = fn.ffi !== undefined || fn.rawAbi !== undefined || isRawJniEntryFunction(fn) ||
      fn.name.startsWith("__ntsc_") || fn.name.startsWith("ntsc_") || isExportedSharedSymbol(fn.name, true);
    if (!publicName) functionSymbols.set(fn.name, `__ntsc_fn_${fn.name}`);
    if (fn.rawAbi === "value") valueAbi.add(fn.name);
  }
  const inferringHintProperties = new Set<string>();
  const callInfoReaders = new Set<string>();
  for (const fn of functionDecls) {
    if (fn.bindsThis === true || fn.restIndex !== undefined) callInfoReaders.add(fn.name);
  }
  const scope = new ScopeStack();

  const ctx: EmitterContext = {
    functionSymbol: (name: string): string => functionSymbols.get(name) ?? name,
    numericEntries,
    generalSymbol: (name: string): string => (functionSymbols.get(name) ?? name) + (numericEntries.has(name) ? "__value" : ""),
    functionReadsCallInfo: (name: string): boolean => callInfoReaders.has(name),
    programSymbol: (name: string): string => {
      if (!valueAbi.has(name)) return functionSymbols.get(name) ?? name;
      valueAbiCalls.add(name);
      return `__ntsc_fn_${name}`;
    },
    valueAbiCalls,
    callInfoUsed: callInfoReaders.size > 0,
    runtimeApplyCallUsed: false,
    runtimeJsonObjectKeysUsed: false,
    functionValueCells: new Map(),
    runtimeJsonValueKindUsed: false,
    runtimeArrayIndexHelperUsed: false,
    asm: params.asm,
    nativeConsoleNames: params.nativeConsoleNames,
    nativeObjectsGetObjectName: params.nativeObjectsGetObjectName,
    nativePerformanceEnabled: params.nativePerformanceEnabled,
    nativePerformanceObserverEnabled: params.nativePerformanceObserverEnabled,
    nativePerformanceObjectNames: params.nativePerformanceObjectNames,
    runtimeCapabilities: params.runtimeCapabilities,
    optLevel: params.optLevel,
    optimizationHints: params.optimizationHints,
    sourceFile: params.sourceFile,
    disableExpectToBeFallback: params.disableExpectToBeFallback,
    mainExitCodeVarName: params.mainExitCodeVarName,
    scope,
    symtab: scope,
    functionDecls,
    mainStmts,
    functionNames,
    rawAbiFunctionNames,
    functionReturnTypes,
    functionParamShapeHints: new Map(),
    functionParamShapeHintConflicts: new Map(),
    paramCallers: collectParamCallers(mainStmts, functionDecls),
    functionParamValueTypeHints: new Map(),
    functionEnvShapeHints: new Map(),
    countLabels: new Map(),
    varBssIndex: 0,
    labelCounter: 0,
    ifLabelCounter: 0,
    varTypes: new Map(),
    reassigned: collectReassigned(mainStmts, functionDecls),
    functionValueReturnTypesBySlot: new Map(),
    varStringKnownLength: new Map(),
    shapeHintBySlot: new Map(),
    dynamicShapeSlots: new Set(),
    arrayLiteralHintBySlot: new Map(),
    emittedShapeDescriptors: new Map(),
    staticStringObjects: new Map(),
    staticNumberObjects: new Map(),
    nativeJsonTypedSchemaBlobs,
    varStringFromPtrBySlot: new Set(),
    varErrorStructBySlot: new Set(),
    runtimeStrcatUsed: false,
    runtimeTextJoinUsed: false,
    runtimeStrsliceUsed: false,
    runtimeNumberHelpersUsed: false,
    runtimeCryptoHelpersUsed: false,
    rawConstantCandidates: new Set(),
    rawConstantBySlot: new Map(),
    runtimePropertyFallbackCallEmitted: false,
    runtimePropertySiteUsed: false,
    runtimeHiddenKeysUsed: false,
    runtimeMethodEnvironmentUsed: false,
    runtimeMethodObjectUsed: false,
    runtimeArrayGrowUsed: false,
    runtimeStringAppendUsed: false,
    receiverMembers: params.receiverMembers,
    localClasses: params.localClasses,
    passingConstructors: params.passingConstructors,
    runtimePropertyPresenceCallEmitted: false,
    runtimePerformanceHelpersUsed: false,
    runtimePerformanceNowHelperUsed: false,
    runtimePerformanceTimeOriginHelperUsed: false,
    FRAME_PREFIX: "frame:",
    activeFrame: null,
    moduleFrame: null,
    breakTargets: [],
    continueTargets: [],
    exceptionHandlerStack: [],
    scopeExitStack: [],
    functionScopeExitBaseDepth: 0,
    exceptionValueBssAdded: false,
    currentJmpBufBssAdded: false,
    errorStructBssAdded: false,
    performanceNowTimevalBssAdded: false,
    currentFunctionName: null,
    rawLaneActive: false,
    discardedExpr: null,
    // Truthiness, nao definedness: `NTSC_RAW_LANE=` (vazio) NAO desliga (mesma armadilha
    // documentada nos knobs NTSC_ASM_DEADSCAN_* do asm builder).
    rawLaneEnabled: process.env.NTSC_RAW_LANE !== "0",
    rawMachine: null,
    emitExpr: () => {
      throw new Error("emitExpr is not initialized");
    },
    f64Abi: new Map(),
    f64Wrappers: new Map(),
    f64SlotOffsets: new Map(),
    absentList: null,
    emitF64Call: () => {
      throw new Error("emitF64Call is not initialized");
    },
    emitMemAddress: () => {
      throw new Error("emitMemAddress is not initialized");
    },
    emitBranch: () => { throw new Error("[emit] emitBranch before the expression emitter"); },
    emitRawBranchUnless: () => false,
    emitStatement: () => {
      throw new Error("emitStatement is not initialized");
    },
    emitPerformanceTick: () => {},
    emitConsoleCall: () => {
      throw new Error("emitConsoleCall is not initialized");
    },
    wrapYellow(s: string): string {
      return ANSI.yellow + s + ANSI.reset;
    },
    writeStdoutSafe(label: string, stream?: OutputStream): void {
      const reg = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(reg, label);
      ctx.asm.writeStdoutFromPtr(reg, stream);
      ctx.asm.releaseTemp(reg);
    },
    isConsoleCall(node: IRNode): node is Extract<IRNode, { kind: "Call" }> {
      if (node.kind !== "Call" || ctx.nativeConsoleNames.size === 0) return false;
      const { callee } = node;
      if (
        callee.kind !== "MemberAccess" ||
        !CONSOLE_METHODS.includes(callee.property as (typeof CONSOLE_METHODS)[number])
      ) {
        return false;
      }
      if (
        callee.object.kind !== "Identifier" ||
        !ctx.nativeConsoleNames.has(callee.object.name)
      ) {
        return false;
      }
      return true;
    },
    isConsoleLog(node: IRNode): boolean {
      return ctx.isConsoleCall(node);
    },
    getExpectToBeArgs(
      node: Extract<IRNode, { kind: "Call" }>,
    ): { actual: IRNode; expected: IRNode } | null {
      if (
        node.callee.kind !== "MemberAccess" ||
        node.callee.computed ||
        node.callee.property !== "toBe"
      ) {
        return null;
      }
      if (node.args.length !== 1) return null;
      const receiver = node.callee.object;
      if (
        receiver.kind !== "Call" ||
        receiver.args.length !== 1 ||
        receiver.callee.kind !== "Identifier" ||
        receiver.callee.name !== "expect"
      ) {
        return null;
      }
      return {
        actual: receiver.args[0]!,
        expected: node.args[0]!,
      };
    },
    getCountBssLabel(label: string): string {
      const safe = label.replace(/[^a-zA-Z0-9_]/g, "_");
      let bss = ctx.countLabels.get(label);
      if (!bss) {
        bss = `_console_count_${safe}`;
        ctx.asm.addBss(bss, 8);
        ctx.countLabels.set(label, bss);
      }
      return bss;
    },
    tryConstantFold(node: IRNode): number | boolean | null {
      switch (node.kind) {
        case "Literal":
          return node.value;
        case "BooleanLiteral":
          return node.value;
        case "NullLiteral":
          return null;
        case "UndefinedLiteral":
          return undefined as unknown as null;
        case "Binary": {
          const l = ctx.tryConstantFold(node.left);
          const r = ctx.tryConstantFold(node.right);
          if (l === null || r === null) return null;
          const lv = typeof l === "number" ? l : l ? 1 : 0;
          const rv = typeof r === "number" ? r : r ? 1 : 0;
          switch (node.op) {
            case "add":
              return lv + rv;
            case "sub":
              return lv - rv;
            case "mul":
              return lv * rv;
            case "div":
              return rv !== 0 ? lv / rv : 0;
            case "strictEq":
              return lv === rv;
            case "eq":
              return lv == rv;
            case "strictNe":
              return lv !== rv;
            case "ne":
              return lv != rv;
            case "lt":
              return lv < rv;
            case "le":
              return lv <= rv;
            case "gt":
              return lv > rv;
            case "ge":
              return lv >= rv;
            default:
              return null;
          }
        }
        default:
          return null;
      }
    },
    inferVarType(ir: IRNode): VarType {
      switch (ir.kind) {
        case "Literal":
          return Number.isInteger(ir.value) && !Object.is(ir.value, -0) ? "number" : "fractional-number";
        case "BooleanLiteral":
          return "boolean";
        case "NullLiteral":
          return "null";
        case "UndefinedLiteral":
          return "undefined";
        case "Identifier": {
          if (ir.name === "undefined") return "undefined";
          const slot = ctx.scope.get(ir.name);
          if (!slot && (ir.name === "NaN" || ir.name === "Infinity")) return "fractional-number";
          if (!slot) return ctx.functionNames.has(ir.name) ? "function" : "unknown";
          return ctx.varTypes.get(slot) ?? "unknown";
        }
        case "StringLiteral":
        case "TemplateLiteral":
          return "string";
        case "TaggedTemplate":
          if (ir.tag.kind === "Identifier" && !ctx.scope.get(ir.tag.name) && ctx.functionReturnTypes.has(ir.tag.name)) {
            return ctx.functionReturnTypes.get(ir.tag.name)!;
          }
          return "unknown";
        case "Binary":
          if (ir.op === "and" || ir.op === "or") {
            // `a && b` / `a || b` evaluate to one of the operands, never to an
            // arithmetic result: `name || "default"` is a string.
            const leftType = ctx.inferVarType(ir.left);
            const rightType = ctx.inferVarType(ir.right);
            if (leftType === rightType) return leftType;
            const numeric = (type: VarType): boolean => type === "number" || type === "fractional-number";
            return numeric(leftType) && numeric(rightType) ? "fractional-number" : "unknown";
          }
          if (
            [
              "eq",
              "strictEq",
              "ne",
              "strictNe",
              "lt",
              "le",
              "gt",
              "ge",
              "instanceOf",
              "in",
            ].includes(ir.op)
          ) {
            return "boolean";
          }
          if (ir.op === "div") return "fractional-number";
          {
            // Each operand once: a second visit would double at every level of a chain of additions.
            const leftType = ctx.inferVarType(ir.left);
            const rightType = ctx.inferVarType(ir.right);
            if (ir.op === "add") {
              if (leftType === "string" || rightType === "string") return "string";
              // `+` is numeric only when both sides are: a property, call or any
              // operand of unknown type may be a string at run time, and
              // `obj.label + 1 + "x"` must concatenate, not add.
              const numericOperand = (type: VarType): boolean =>
                type === "number" || type === "fractional-number" || type === "boolean" || type === "null";
              if (leftType === "undefined" || rightType === "undefined") return "fractional-number";
              if (!numericOperand(leftType) || !numericOperand(rightType)) return "unknown";
            }
            if (leftType === "fractional-number" || rightType === "fractional-number") return "fractional-number";
          }
          return "number";
        case "Conditional": {
          const consequentType = ctx.inferVarType(ir.consequent);
          const alternateType = ctx.inferVarType(ir.alternate);
          return consequentType === alternateType ? consequentType : "unknown";
        }
        case "NullishCoalescing": {
          const leftType = ctx.inferVarType(ir.left);
          const rightType = ctx.inferVarType(ir.right);
          return leftType === rightType ? leftType : "unknown";
        }
        case "Call":
          if (
            ir.callee.kind === "Identifier" &&
            CALL_RETURN_TYPE_OVERRIDES.has(ir.callee.name)
          ) {
            return CALL_RETURN_TYPE_OVERRIDES.get(ir.callee.name)!;
          }
          if (
            ir.callee.kind === "MemberAccess" &&
            ir.callee.object.kind === "Identifier" &&
            typeof ir.callee.property === "string" &&
            ctx.nativePerformanceObjectNames.has(ir.callee.object.name) &&
            ir.callee.property === "now"
          ) {
            return "fractional-number";
          }
          if (
            ir.callee.kind === "MemberAccess" &&
            ir.callee.object.kind === "Identifier"
          ) {
            const slot = ctx.scope.get(ir.callee.object.name);
            const shapeHint = slot ? ctx.shapeHintBySlot.get(slot) : null;
            if (shapeHint) {
              let key: string | null = null;
              if (typeof ir.callee.property === "string") key = ir.callee.property;
              else if (ir.callee.property.kind === "Literal") {
                key = String(Math.trunc(ir.callee.property.value));
              } else if (ir.callee.property.kind === "StringLiteral") {
                key = ir.callee.property.value;
              }
              if (key != null && keepsProperty(ctx.reassigned, key)) {
                const prop = shapeHint.properties.find((entry) => entry.key === key);
                if (
                  prop?.value.kind === "Identifier" &&
                  ir.callee.object.name !== CLOSURE_ENVIRONMENT_NAME &&
                  ctx.functionReturnTypes.has(prop.value.name)
                ) {
                  return ctx.functionReturnTypes.get(prop.value.name)!;
                }
                if (prop?.value.kind === "Closure" && ctx.functionReturnTypes.has(prop.value.functionName)) {
                  return ctx.functionReturnTypes.get(prop.value.functionName)!;
                }
              }
            }
          }
          if (ir.callee.kind === "Identifier") {
            const calleeSlot = ctx.scope.get(ir.callee.name);
            if (calleeSlot) {
              const returnType = ctx.functionValueReturnTypesBySlot.get(calleeSlot);
              if (returnType) {
                if (returnType === "number" && ir.args.some((arg) => ctx.inferVarType(arg) === "fractional-number")) {
                  return "fractional-number";
                }
                return returnType;
              }
            }
            if (FRACTIONAL_CALL_NAMES.has(ir.callee.name)) return "fractional-number";
            if (BOOLEAN_CALL_NAMES.has(ir.callee.name)) return "boolean";
            if (ir.callee.name === NATIVE_TS_NUMBER_INTRINSICS.toStringNative) return "string";
          }
          // A binding in scope shadows the declaration of the same name.
          if (
            ir.callee.kind === "Identifier" &&
            !ctx.scope.get(ir.callee.name) &&
            ctx.functionReturnTypes.has(ir.callee.name)
          ) {
            const returnType = ctx.functionReturnTypes.get(ir.callee.name)!;
            if (returnType === "number" && ir.args.some((arg) => ctx.inferVarType(arg) === "fractional-number")) {
              return "fractional-number";
            }
            return returnType;
          }
          return "unknown";
        case "MemberAccess": {
          if (ir.numberField === true && numberProofEnabled(ctx.asm.wordSize)) return "number";
          if (ir.object.kind !== "Identifier") return "unknown";
          const slot = ctx.scope.get(ir.object.name);
          if (!slot) return "unknown";
          const objectType = ctx.varTypes.get(slot);
          if (
            objectType === "error" &&
            typeof ir.property === "string" &&
            ir.property === "message"
          ) {
            return "string";
          }
          const shapeHint = ctx.shapeHintBySlot.get(slot);
          if (!shapeHint) return "unknown";
          let key: string | null = null;
          if (typeof ir.property === "string") key = ir.property;
          else if (ir.property.kind === "Literal") key = String(Math.trunc(ir.property.value));
          else if (ir.property.kind === "StringLiteral") key = ir.property.value;
          if (key == null || !keepsProperty(ctx.reassigned, key)) return "unknown";
          const prop = shapeHint.properties.find((p) => p.key === key);
          if (!prop) return "unknown";
          if (ir.object.name === CLOSURE_ENVIRONMENT_NAME && !isScopeIndependentHintValue(prop.value)) return "unknown";
          // `r = { 0: r[0], outer: r.outer }` registers a hint whose values read
          // `r` itself: following it again would never end.
          const token = slot + "\u0000" + key;
          if (inferringHintProperties.has(token)) return "unknown";
          inferringHintProperties.add(token);
          try {
            return ctx.inferVarType(prop.value);
          } finally {
            inferringHintProperties.delete(token);
          }
        }
        case "LoadField":
          return ir.numberField === true && numberProofEnabled(ctx.asm.wordSize) ? "number" : "unknown";
        case "StoreField":
          return ctx.inferVarType(ir.value);
        case "CheckPresence":
        case "SetPresence":
        case "ClearPresence":
          return "boolean";
        case "Unary":
          if (ir.op === "typeof") return "string";
          if (ir.op === "not") return "boolean";
          return ctx.inferVarType(ir.operand) === "fractional-number"
            ? "fractional-number"
            : "number";
        case "ObjectLiteral":
          return "object";
        case "ArrayLiteral":
          return "array";
        case "Closure":
          return "function";
        case "NewError":
          return "error";
        default:
          return "unknown";
      }
    },
    ensureExceptionRuntimeSlots(): void {
      if (!ctx.exceptionValueBssAdded) {
        ctx.asm.addBss("_ntsc_exception_value", 8);
        ctx.exceptionValueBssAdded = true;
      }
      if (!ctx.currentJmpBufBssAdded) {
        ctx.asm.addBss("_ntsc_current_jmp_buf", 8);
        ctx.asm.addBss("_ntsc_uncaught_exception_exit_code", 8);
        ctx.currentJmpBufBssAdded = true;
      }
    },
  };

  return ctx;
}

function inferNodeType(
  node: IRNode,
  knownFunctionReturnTypes?: ReadonlyMap<string, VarType>,
  knownLocalTypes?: ReadonlyMap<string, VarType>,
): VarType | null {
  switch (node.kind) {
    case "Identifier":
      if (node.name === "undefined") return "undefined";
      if (!knownLocalTypes?.has(node.name) && (node.name === "NaN" || node.name === "Infinity")) return "fractional-number";
      return knownLocalTypes?.get(node.name) ?? null;
    case "Literal":
      return Number.isInteger(node.value) && !Object.is(node.value, -0) ? "number" : "fractional-number";
    case "BooleanLiteral":
      return "boolean";
    case "StringLiteral":
    case "TemplateLiteral":
      return "string";
    case "ObjectLiteral":
      return "object";
    case "ArrayLiteral":
      return "array";
    case "Closure":
      return "function";
    case "NewError":
      return "error";
    case "TaggedTemplate":
      return null;
    case "LoadField":
      return null;
    case "StoreField":
      return inferNodeType(node.value, knownFunctionReturnTypes, knownLocalTypes);
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return "boolean";
    case "NullLiteral":
      return "null";
    case "UndefinedLiteral":
      return "undefined";
    case "Unary":
      if (node.op === "typeof") return "string";
      if (node.op === "not") return "boolean";
      if (inferNodeType(node.operand, knownFunctionReturnTypes, knownLocalTypes) === "fractional-number") {
        return "fractional-number";
      }
      return "number";
    case "Binary":
      if (
        [
          "eq",
          "strictEq",
          "ne",
          "strictNe",
          "lt",
          "le",
          "gt",
          "ge",
          "instanceOf",
        ].includes(node.op)
      ) {
        return "boolean";
      }
      if (node.op === "div") return "fractional-number";
      {
        // Each operand once: a second visit would double at every level of a chain of additions.
        const leftType = inferNodeType(node.left, knownFunctionReturnTypes, knownLocalTypes);
        const rightType = inferNodeType(node.right, knownFunctionReturnTypes, knownLocalTypes);
        if (node.op === "add" && (leftType === "string" || rightType === "string")) return "string";
        if (leftType === "fractional-number" || rightType === "fractional-number") return "fractional-number";
      }
      return "number";
    case "Call":
      if (node.callee.kind !== "Identifier") return null;
      if (CALL_RETURN_TYPE_OVERRIDES.has(node.callee.name)) {
        return CALL_RETURN_TYPE_OVERRIDES.get(node.callee.name)!;
      }
      if (FRACTIONAL_CALL_NAMES.has(node.callee.name)) return "fractional-number";
      if (BOOLEAN_CALL_NAMES.has(node.callee.name)) return "boolean";
      if (node.callee.name === NATIVE_TS_NUMBER_INTRINSICS.toStringNative) return "string";
      if (knownFunctionReturnTypes?.has(node.callee.name)) {
        const returnType = knownFunctionReturnTypes.get(node.callee.name)!;
        if (
          returnType === "number" &&
          node.args.some((arg) => inferNodeType(arg, knownFunctionReturnTypes, knownLocalTypes) === "fractional-number")
        ) {
          return "fractional-number";
        }
        return returnType;
      }
      return null;
    default:
      return null;
  }
}

function collectLocalValueTypes(
  statements: TopLevelStmt[],
  out: Map<string, VarType>,
  knownFunctionReturnTypes?: ReadonlyMap<string, VarType>,
): void {
  for (const stmt of statements) {
    if (stmt.kind === "decl") {
      const inferred = inferNodeType(stmt.initializer, knownFunctionReturnTypes, out);
      if (inferred) out.set(stmt.name, inferred);
      continue;
    }

    if (
      stmt.kind === "expr" &&
      stmt.ir.kind === "Assignment" &&
      stmt.ir.target.kind === "Identifier"
    ) {
      const inferred = inferNodeType(stmt.ir.value, knownFunctionReturnTypes, out);
      if (inferred) out.set(stmt.ir.target.name, inferred);
      continue;
    }

    if (stmt.kind === "if") {
      collectLocalValueTypes(stmt.then, out, knownFunctionReturnTypes);
      if (stmt.else?.length) collectLocalValueTypes(stmt.else, out, knownFunctionReturnTypes);
      continue;
    }

    if (stmt.kind === "for" || stmt.kind === "while" || stmt.kind === "doWhile") {
      collectLocalValueTypes(stmt.body, out, knownFunctionReturnTypes);
      continue;
    }

    if (stmt.kind === "forIn" || stmt.kind === "forOf") {
      collectLocalValueTypes(stmt.body, out, knownFunctionReturnTypes);
      continue;
    }

    if (stmt.kind === "switch") {
      for (const clause of stmt.clauses) {
        collectLocalValueTypes(clause.body, out, knownFunctionReturnTypes);
      }
      continue;
    }

    if (stmt.kind === "try") {
      collectLocalValueTypes(stmt.tryBody, out, knownFunctionReturnTypes);
      if (stmt.catchClause) collectLocalValueTypes(stmt.catchClause.body, out, knownFunctionReturnTypes);
      if (stmt.finallyBlock?.length) collectLocalValueTypes(stmt.finallyBlock, out, knownFunctionReturnTypes);
    }
  }
}

function collectReturnValueTypes(
  statements: TopLevelStmt[],
  out: Set<VarType>,
  knownFunctionReturnTypes?: ReadonlyMap<string, VarType>,
  knownLocalTypes?: ReadonlyMap<string, VarType>,
): void {
  for (const stmt of statements) {
    if (stmt.kind === "return") {
      if (!stmt.value) {
        out.add("undefined");
        continue;
      }
      const inferred = inferNodeType(stmt.value, knownFunctionReturnTypes, knownLocalTypes);
      if (inferred) {
        out.add(inferred);
      } else {
        out.add("unknown");
      }
      continue;
    }

    if (stmt.kind === "if") {
      collectReturnValueTypes(stmt.then, out, knownFunctionReturnTypes, knownLocalTypes);
      if (stmt.else?.length) collectReturnValueTypes(stmt.else, out, knownFunctionReturnTypes, knownLocalTypes);
      continue;
    }

    if (stmt.kind === "for" || stmt.kind === "while" || stmt.kind === "doWhile") {
      collectReturnValueTypes(stmt.body, out, knownFunctionReturnTypes, knownLocalTypes);
      continue;
    }

    if (stmt.kind === "forIn" || stmt.kind === "forOf") {
      collectReturnValueTypes(stmt.body, out, knownFunctionReturnTypes, knownLocalTypes);
      continue;
    }

    if (stmt.kind === "switch") {
      for (const clause of stmt.clauses) {
        collectReturnValueTypes(clause.body, out, knownFunctionReturnTypes, knownLocalTypes);
      }
      continue;
    }

    if (stmt.kind === "try") {
      collectReturnValueTypes(stmt.tryBody, out, knownFunctionReturnTypes, knownLocalTypes);
      if (stmt.catchClause) collectReturnValueTypes(stmt.catchClause.body, out, knownFunctionReturnTypes, knownLocalTypes);
      if (stmt.finallyBlock?.length) collectReturnValueTypes(stmt.finallyBlock, out, knownFunctionReturnTypes, knownLocalTypes);
      continue;
    }
  }
}

function inferFunctionReturnType(
  fn: IRFunctionDeclaration,
  knownFunctionReturnTypes?: ReadonlyMap<string, VarType>,
): VarType | null {
  // Source inference survives field lowering: a LoadField alone cannot tell us
  // whether its Value is a string, number or optional union.
  if (!fn.ffi && fn.returnTypeSource === "checker" && fn.returnType !== "number") {
    return fn.returnType ?? "unknown";
  }
  if (
    fn.returnType === "undefined" ||
    fn.returnType === "string" ||
    fn.returnType === "boolean" ||
    fn.returnType === "function"
  ) {
    return fn.returnType;
  }
  if (fn.ffi) {
    switch (fn.ffi.returnType.kind) {
      case "void":
        return "undefined";
      case "bool":
        return "boolean";
      case "integer":
        return "number";
      case "utf8":
        return "string";
      default:
        return null;
    }
  }
  const localTypes = new Map<string, VarType>();
  collectLocalValueTypes(fn.body, localTypes, knownFunctionReturnTypes);
  collectLocalValueTypes(fn.body, localTypes, knownFunctionReturnTypes);
  const types = new Set<VarType>();
  collectReturnValueTypes(fn.body, types, knownFunctionReturnTypes, localTypes);
  if (types.size === 0) {
    return "undefined";
  }
  if (types.size === 1) {
    const inferred = [...types][0]!;
    return fn.returnTypeSource === "checker" && fn.returnType === "number" && inferred !== "fractional-number"
      ? "number"
      : inferred;
  }
  if (fn.returnTypeSource === "checker" && fn.returnType === "number") return "number";
  return null;
}

/** What is known of the value of a slot, for one that may get a value that this program does not write. */
export function forgetSlot(ctx: EmitterContext, slot: string): void {
  for (const facts of [ctx.varTypes, ctx.shapeHintBySlot, ctx.arrayLiteralHintBySlot, ctx.functionValueReturnTypesBySlot, ctx.varStringKnownLength,
    ctx.varStringFromPtrBySlot, ctx.varErrorStructBySlot, ctx.rawConstantBySlot]) facts.delete(slot);
}
