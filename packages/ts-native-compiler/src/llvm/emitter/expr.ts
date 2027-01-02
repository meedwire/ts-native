/**
 * Expression emitter.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { writtenKey } from "../../ir/private-key.ts";
import { ENV_LOCAL as ASYNC_ENV_LOCAL } from "../../optimizer/lower-async-pass.ts";
import type { AssignOp, IRBinary, IRIdentifier, IRNode, IRObjectLiteral, SourceLoc } from "../../ir/nodes.ts";
import { CLOSURE_ENVIRONMENT_NAME, declaredFunctionParamCount, largestParamCount, type EmitterContext, type ExprEmitter, type Symtab, type VarType } from "./context.ts";
import { emitBoxD0, emitExprToD0, emitFrameF64Load, emitFrameF64Store, emitLaneStore, emitLaneValue, planLaneValue, staticNumberLabel, tryEmitNumberLane, tryEmitTypedElementWrite } from "./number-lane.ts";
import { operationNode } from "../../ir/operation.ts";
import { tryEmitTypedElement } from "./typed-element.ts";
import { emitLogicalMember } from "./logical-member.ts";
import { F64_SET_INTRINSIC, F64_SLOT_INTRINSIC } from "./f64-abi.ts";
import { allocFrameSlot, CALL_INFO_ARGC_SLOT, CALL_INFO_THIS_SLOT, frameSlotOffset, loadSlot, storeSlot } from "./slots.ts";
import { hasNoFields } from "./param-callers.ts";
import { orderShows } from "./write-order.ts";
import { createConditionEmitter, isDecision } from "./conditions.ts";
import { emitNullishFlag, emitTruthyFlag, inferStaticNullish } from "./value-tags.ts";
import {
  CLASS_METHOD_HOME_SLOT,
  FUNCTION_SLOTS,
  FunctionHeapFlags,
  HeapKind,
  RUNTIME_CORE_SYMBOLS,
  type RuntimeObjectShapeHint,
} from "../../runtime/core-types.ts";
import { emitStaticStringInto, emitStaticStringValue, getOrCreateStaticStringObject } from "../../runtime/string-core.ts";
import {
  VALUE_NAN,
  VALUE_NEG_INFINITY,
  VALUE_NULL,
  VALUE_POS_INFINITY,
  VALUE_UNDEFINED,
} from "../../runtime/value-core.ts";
import {
  NATIVE_TS_ASYNC_INTRINSICS,
  NATIVE_TS_ARRAY_INTRINSICS,
  builtinErrorBaseClass,
  builtinErrorIndex,
  NATIVE_CALL_THIS_INTRINSIC,
  NATIVE_LAYOUT_IS_INTRINSIC,
  NATIVE_CALL_ARGC_INTRINSIC,
  NATIVE_CALL_STACK_ARG_INTRINSIC,
  NATIVE_SEQUENCE_INTRINSIC,
  NATIVE_TS_CRYPTO_INTRINSICS,
  NATIVE_TS_ERROR_INTRINSICS,
  NATIVE_TS_FOREIGN_INTRINSICS,
  NATIVE_TS_JSON_INTRINSICS,
  NATIVE_TS_MEM_INTRINSICS,
  NATIVE_TS_NUMBER_INTRINSICS,
  NATIVE_TS_TIMER_INTRINSICS,
  NATIVE_TS_U32_INTRINSICS, NATIVE_LOGICAL_MEMBER_INTRINSIC } from "../../features/ts/catalog.ts";
import {
  emitArrayAlloc,
  emitAsyncAllocFrame,
  emitAsyncFrameLoad,
  emitAsyncFrameStore,
  emitBoundClosureValue,
  emitErrorAlloc,
  emitErrorAllocWithMessageSlot,
  emitFallbackPropertyRead,
  emitFunctionAlloc,
  emitOperandsAcrossCalls,
  operandReg,
  emitNativeArrayPop,
  emitNativeArrayAt,
  emitNativeArraySet,
  emitNativeArrayPush,
  emitNativeArraySplice,
  emitObjectAlloc,
  emitObjectAllocFromRegs,
  emitUndefinedObject,
  emitUnfilledObject,
  emitPropertyRead,
  ERROR_BUILTIN_SLOT,
  emitPropertyWrite,
  emitTypedLayoutBranch,
  emitTypedLayoutShapeMatch,
  getShapeHintForNode,
  registerFunctionEnvShapeHint,
} from "./runtime-core.ts";
import { emitBoxForeignPointerValue, emitForeignPointerToRaw } from "./ffi.ts";
import { joinsTexts, piecesOfOneCall, piecesOfSum, piecesOfTemplate } from "./text-join.ts";
import {
  emitExactTaggedIntGuard,
  emitGuardedIntFastPath,
  emitTaggedIntArith,
  inlineNumberFastPathEnabled,
} from "./number-fastpath.ts";


/** Shared helper for calls whose argument list is an array (`f(...xs)`, `fn.apply`). */
/**
 * Nos que chamam helper/funcao ou encadeiam desvios: o valor deles deixa o pool de temporarios esgotado (4 no x86_64), entao
 * qualquer temporario lido DEPOIS (o lado esquerdo de `x += f()`) reaproveita o registrador do valor ja calculado.
 */
const POOL_EXHAUSTING_KINDS: ReadonlySet<string> = new Set([
  "Call", "AwaitExpression", "Assignment", "PostfixIncDec", "PrefixIncDec", "NullishCoalescing", "Conditional",
]);

function exhaustsTempPool(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(exhaustsTempPool);
  if (typeof value !== "object" || value === null) return false;
  if ("kind" in value && typeof value.kind === "string") {
    // Uma funcao aninhada so e criada aqui, o corpo roda em outro frame.
    if (value.kind === "Closure") return false;
    if (POOL_EXHAUSTING_KINDS.has(value.kind)) return true;
  }
  for (const [key, child] of Object.entries(value)) if (key !== "loc" && exhaustsTempPool(child)) return true;
  return false;
}

/** How many arguments each function of the clock reads, for those with optional ones. */
const NATIVE_PERFORMANCE_ARITY: Readonly<Record<string, number>> = {
  __ntsc_perf_api_measure: 3,
  __ntsc_perf_api_clear_marks: 1,
  __ntsc_perf_api_clear_measures: 1,
  __ntsc_perf_api_get_entries_by_name: 2,
};
const RUNTIME_APPLY_CALL_SYMBOL = "ntsc_apply_call";
/** Number::toString of doubles (features/globals/runtime/number-format.ts), woven into executables. */
const NUMBER_FORMAT_RUNTIME = "ntsc_number_format_runtime";
/** ToPrimitive + ToString of an object (features/globals/runtime/value-text.ts), when woven. */
const VALUE_TEXT_RUNTIME = "ntsc_value_to_string_runtime";

/** Fixed slots of a class object (emitClassObjectAlloc's key order). */
const CLASS_OBJECT_EXTENDS_SLOT = 2;
const CLASS_OBJECT_CONSTRUCTOR_SLOT = 3;

/**
 * The callee as the source writes it, for the "x.f is not a function" message
 * (Node's wording). Anything that is not a plain name/member chain is
 * "(intermediate value)", like V8.
 */
function describeCallee(node: IRNode): string {
  switch (node.kind) {
    case "Identifier":
      return node.name;
    case "LoadField":
      return `${describeCallee(node.object)}.${node.field}`;
    case "MemberAccess":
      return typeof node.property === "string" && !node.computed
        ? `${describeCallee(node.object)}.${writtenKey(node.property)}`
        : `${describeCallee(node.object)}[...]`;
    case "Call":
      return `${describeCallee(node.callee)}(...)`;
    default:
      return "(intermediate value)";
  }
}

/** What `x++` and `x--` store: a subtraction, which never concatenates and takes fractions as well as integers. */
function steppedIdentifier(node: Extract<IRNode, { kind: "PrefixIncDec" | "PostfixIncDec" }>): IRNode {
  return { kind: "Binary", op: "sub", left: node.target, right: { kind: "Literal", value: node.op === "inc" ? -1 : 1, loc: node.loc }, loc: node.loc };
}

export function createExprEmitter(ctx: EmitterContext): ExprEmitter {
  // Lane inteira inline (ver ./number-fastpath.ts). Lido uma vez: o interruptor
  // e de ambiente e nao muda no meio de uma compilacao.
  const numberFastPathOn = inlineNumberFastPathEnabled();
  const NATIVE_STRING_STRING_CALLS = new Set([
    "__ntsc_string_char_at_api",
    "__ntsc_string_slice_api",
    "__ntsc_string_substring_api",
    "__ntsc_string_from_code_unit_native",
    "__ntsc_string_slice_native",
    "__ntsc_string_from_bytes_native",
    "__ntsc_string_seal_native",
    "__ntsc_string_out_native",
  ]);
  const NATIVE_STRING_NUMBER_CALLS = new Set([
    "__ntsc_string_length_api",
    "__ntsc_string_char_code_at_api",
    "__ntsc_string_byte_length_api",
    "__ntsc_string_byte_at_api",
    "__ntsc_string_index_of_api",
    "__ntsc_string_last_index_of_api",
    "__ntsc_string_length_native",
    "__ntsc_string_byte_length_native",
    "__ntsc_string_byte_at_native",
    "__ntsc_string_hash_bytes_native",
    "__ntsc_string_index_of_native",
    "__ntsc_string_last_index_of_native",
    "__ntsc_string_data_address_native",
  ]);
  const NATIVE_STRING_BOOLEAN_CALLS = new Set([
    "__ntsc_string_starts_with_api",
    "__ntsc_string_ends_with_api",
    "__ntsc_string_includes_api",
  ]);

  function registerFunctionParamShapeHint(
    functionName: string,
    index: number,
    hint: RuntimeObjectShapeHint,
  ): void {
    let conflicts = ctx.functionParamShapeHintConflicts.get(functionName);
    if (conflicts?.has(index)) return;

    const paramHints = ctx.functionParamShapeHints.get(functionName) ??
      new Map<number, RuntimeObjectShapeHint>();
    const existing = paramHints.get(index);
    if (existing && existing.descriptor.id !== hint.descriptor.id) {
      paramHints.delete(index);
      if (!conflicts) {
        conflicts = new Set<number>();
        ctx.functionParamShapeHintConflicts.set(functionName, conflicts);
      }
      conflicts.add(index);
      ctx.functionParamShapeHints.set(functionName, paramHints);
      return;
    }

    paramHints.set(index, hint);
    ctx.functionParamShapeHints.set(functionName, paramHints);
  }

  function inferComparableKind(
    node: IRNode,
    symtab: Symtab,
  ): "string" | "nonString" | "unknown" {
    if (node.kind === "StringLiteral" || node.kind === "TemplateLiteral") {
      return "string";
    }
    if (node.kind === "Unary" && node.op === "typeof") {
      return "string";
    }
    if (
      node.kind === "Literal" ||
      node.kind === "BooleanLiteral" ||
      node.kind === "NullLiteral" ||
      node.kind === "UndefinedLiteral" ||
      node.kind === "ObjectLiteral" ||
      node.kind === "ArrayLiteral" ||
      node.kind === "Closure" ||
      node.kind === "NewError"
    ) {
      return "nonString";
    }

    if (node.kind === "Identifier") {
      if (node.name === "undefined") return "nonString";
      const slot = symtab.get(node.name);
      if (!slot) return "unknown";
      const type = ctx.varTypes.get(slot);
      if (!type || type === "unknown") return "unknown";
      return type === "string" ? "string" : "nonString";
    }

    if (node.kind === "Call" && node.callee.kind === "Identifier") {
      if (NATIVE_STRING_STRING_CALLS.has(node.callee.name)) {
        return "string";
      }
      if (
        NATIVE_STRING_NUMBER_CALLS.has(node.callee.name) ||
        NATIVE_STRING_BOOLEAN_CALLS.has(node.callee.name)
      ) {
        return "nonString";
      }
      // A binding in scope shadows the declaration: the type is the one known
      // for the function value in that slot, not the declaration's.
      const calleeSlot = symtab.get(node.callee.name);
      const type = calleeSlot != null
        ? ctx.functionValueReturnTypesBySlot.get(calleeSlot)
        : ctx.functionReturnTypes.get(node.callee.name);
      if (!type || type === "unknown") return "unknown";
      return type === "string" ? "string" : "nonString";
    }

    if (
      node.kind === "Binary" &&
      node.op === "add" &&
      (node.left.kind === "StringLiteral" || node.right.kind === "StringLiteral")
    ) {
      return "string";
    }

    return "unknown";
  }

  function isStringLike(node: IRNode, symtab: Symtab): boolean {
    if (node.kind === "StringLiteral" || node.kind === "TemplateLiteral") {
      return true;
    }
    if (node.kind === "Unary" && node.op === "typeof") {
      return true;
    }
    if (node.kind === "Identifier") {
      const slot = symtab.get(node.name);
      if (!slot) return false;
      return ctx.varTypes.get(slot) === "string";
    }
    if (node.kind === "Binary" && node.op === "add") {
      return isStringLike(node.left, symtab) || isStringLike(node.right, symtab);
    }
    if (node.kind === "Conditional") {
      return isStringLike(node.consequent, symtab) ||
        isStringLike(node.alternate, symtab);
    }
    if (node.kind === "NullishCoalescing") {
      return isStringLike(node.left, symtab) || isStringLike(node.right, symtab);
    }
    if (node.kind === "Call" && node.callee.kind === "Identifier") {
      if (NATIVE_STRING_STRING_CALLS.has(node.callee.name)) return true;
      const calleeSlot = symtab.get(node.callee.name);
      if (calleeSlot != null) return ctx.functionValueReturnTypesBySlot.get(calleeSlot) === "string";
      return ctx.functionReturnTypes.get(node.callee.name) === "string";
    }
    return false;
  }

  function emitNumberToString(valueReg: string): string {
    ctx.runtimeNumberHelpersUsed = true;
    if (ctx.functionNames.has(NUMBER_FORMAT_RUNTIME)) {
      // Executables: a double goes to Number::toString of the globals runtime
      // (shortest round-trip digits); a tagged integer keeps the core's conversion.
      // The core prints with "%.15g": exact for integers below 10^15 only.
      const id = ctx.ifLabelCounter++;
      const coreLabel = `.L_number_to_string_core_${id}`;
      const formatLabel = `.L_number_to_string_format_${id}`;
      const doneLabel = `.L_number_to_string_done_${id}`;
      const flag = ctx.asm.arg(1);
      const unboxed = ctx.asm.arg(2);
      const bound = ctx.asm.arg(3);
      ctx.asm.mov(ctx.asm.arg(0), valueReg);
      ctx.asm.isIntValue(flag, ctx.asm.arg(0));
      ctx.asm.jumpIfZero(flag, formatLabel);
      if (ctx.asm.wordSize === 4) {
        ctx.asm.jump(coreLabel);
      } else {
        ctx.asm.unboxIntValue(unboxed, ctx.asm.arg(0));
        ctx.asm.movImm(bound, 999999999999999);
        ctx.asm.cmp(flag, unboxed, bound, "gt");
        ctx.asm.jumpIfNonZero(flag, formatLabel);
        ctx.asm.movImm(bound, -999999999999999);
        ctx.asm.cmp(flag, unboxed, bound, "lt");
        ctx.asm.jumpIfZero(flag, coreLabel);
      }
      ctx.asm.emitLabel(formatLabel);
      ctx.asm.call(NUMBER_FORMAT_RUNTIME);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(coreLabel);
      ctx.asm.call("ntsc_number_to_string_runtime");
      ctx.asm.emitLabel(doneLabel);
    } else {
      ctx.asm.mov(ctx.asm.arg(0), valueReg);
      ctx.asm.call("ntsc_number_to_string_runtime");
    }
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  /** The text of an object, array, error or function by its valueOf/toString (value-text.ts). */
  function emitValueText(valueReg: string): string {
    ctx.asm.mov(ctx.asm.arg(0), valueReg);
    ctx.asm.call(VALUE_TEXT_RUNTIME);
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function emitBooleanToString(valueReg: string): string {
    const boolId = ctx.ifLabelCounter++;
    const doneLabel = `.L_bool_to_str_done_${boolId}`;
    const out = ctx.asm.allocVarReg();
    // The flag is taken before `out` is written (it may share the input's
    // register, see emitToStringReg) and the literals load straight into `out`.
    const isTruthy = allocTempReg([valueReg, out]);
    ctx.asm.emitTruthyValueFlag(isTruthy.reg, valueReg);
    emitStaticStringInto(ctx, out, "true");
    ctx.asm.jumpIfNonZero(isTruthy.reg, doneLabel);
    emitStaticStringInto(ctx, out, "false");
    ctx.asm.emitLabel(doneLabel);
    ctx.asm.releaseTemp(isTruthy.reg);
    releaseSkippedTemps(isTruthy.extras);
    return out;
  }

  function emitConstString(s: string): string {
    return emitStaticStringValue(ctx, s);
  }

  function inferStaticTypeofResult(node: IRNode, symtab: Symtab): string | null {
    switch (node.kind) {
      case "Literal":
        return "number";
      case "BooleanLiteral":
        return "boolean";
      case "StringLiteral":
        return "string";
      case "NullLiteral":
        return "object";
      case "UndefinedLiteral":
        return "undefined";
      case "Closure":
        return "function";
      case "NewError":
        return "object";
      case "Identifier": {
        if (node.name === "undefined") return "undefined";
        const slot = symtab.get(node.name);
        if (!slot && (node.name === "NaN" || node.name === "Infinity")) return "number";
        if (!slot) return ctx.functionNames.has(node.name) ? "function" : "undefined";
        // A variable's slot type is the last assignment EMITTED, not the one that
        // ran: a branch, a loop or another function may have stored something
        // else (`let f; if (c) f = g; typeof f`). Its typeof is read at run time.
        return null;
      }
      default:
        return null;
    }
  }

  function emitTypeOfValue(valueReg: string): string {
    const out = ctx.asm.allocVarReg();
    const typeofId = ctx.ifLabelCounter++;
    const L = (suffix: string) => `.L_typeof_${typeofId}_${suffix}`;
    const skipped: string[] = [];
    const reserveDistinctTemp = (avoid: readonly string[]): string => {
      const next = allocTempReg(avoid);
      skipped.push(...next.extras);
      return next.reg;
    };
    const baseAvoid = [valueReg, out];
    const flag = reserveDistinctTemp(baseAvoid);
    const scratch = reserveDistinctTemp([...baseAvoid, flag]);

    const setOutToLiteral = (text: string, label: string): void => {
      ctx.asm.emitLabel(label);
      const literal = emitConstString(text);
      if (out !== literal) ctx.asm.mov(out, literal);
      ctx.asm.releaseTemp(literal);
      ctx.asm.jump(L("done"));
    };

    ctx.asm.isIntValue(flag, valueReg);
    ctx.asm.jumpIfNonZero(flag, L("number"));

    ctx.asm.isBoolValue(flag, valueReg);
    ctx.asm.jumpIfNonZero(flag, L("boolean"));

    ctx.asm.isNullishValue(flag, valueReg);
    ctx.asm.jumpIfNonZero(flag, L("nullish"));

    ctx.asm.movImm(scratch, VALUE_NAN);
    ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("number"));
    ctx.asm.movImm(scratch, VALUE_POS_INFINITY);
    ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("number"));
    ctx.asm.movImm(scratch, VALUE_NEG_INFINITY);
    ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("number"));

    ctx.asm.isRefValue(flag, valueReg);
    ctx.asm.jumpIfNonZero(flag, L("ref"));
    ctx.asm.jump(L("undefined"));

    ctx.asm.emitLabel(L("nullish"));
    ctx.asm.movImm(scratch, VALUE_NULL);
    ctx.asm.cmp(flag, valueReg, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("object"));
    ctx.asm.jump(L("undefined"));

    ctx.asm.emitLabel(L("ref"));
    ctx.asm.loadHeapKind(scratch, valueReg);
    // Sem um 4o temp (armv7 tem 4): flag serve de imediato e de destino do cmp.
    const cmpKind = (kind: number, label: string): void => {
      ctx.asm.movImm(flag, kind);
      ctx.asm.cmp(flag, scratch, flag, "strictEq");
      ctx.asm.jumpIfNonZero(flag, label);
    };
    cmpKind(HeapKind.String, L("string"));
    cmpKind(HeapKind.Number, L("number"));
    cmpKind(HeapKind.Function, L("function"));
    // A class is an object whose shape starts with `__classKind` (the class
    // object of emitClassObjectAlloc); in JavaScript its typeof is "function".
    // Shape keys are interned data, so comparing the key pointer is enough.
    ctx.asm.movImm(flag, HeapKind.Object);
    ctx.asm.cmp(flag, scratch, flag, "strictEq");
    ctx.asm.jumpIfZero(flag, L("object"));
    ctx.asm.loadHeapShape(scratch, valueReg);
    ctx.asm.jumpIfZero(scratch, L("object"));
    ctx.asm.loadFromReg(flag, scratch, 0);
    ctx.asm.jumpIfZero(flag, L("object"));
    ctx.asm.loadFromReg(scratch, scratch, ctx.asm.wordSize);
    ctx.asm.loadGlobalAddress(flag, ctx.asm.addData("__classKind"));
    ctx.asm.cmp(flag, scratch, flag, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("function"));
    // A symbol of the globals runtime: its shape starts with `__ntsc_symbol` (KNOWN_ISSUES §226).
    ctx.asm.loadGlobalAddress(flag, ctx.asm.addData("__ntsc_symbol"));
    ctx.asm.cmp(flag, scratch, flag, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("symbol"));
    ctx.asm.jump(L("object"));

    setOutToLiteral("symbol", L("symbol"));
    setOutToLiteral("number", L("number"));
    setOutToLiteral("boolean", L("boolean"));
    setOutToLiteral("undefined", L("undefined"));
    setOutToLiteral("string", L("string"));
    setOutToLiteral("function", L("function"));
    setOutToLiteral("object", L("object"));

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(scratch);
    ctx.asm.releaseTemp(flag);
    releaseSkippedTemps(skipped);
    return out;
  }

  function emitBoxedIntImmediate(value: number): string {
    const out = ctx.asm.temp();
    ctx.asm.movImm(out, Math.trunc(value));
    ctx.asm.boxIntValue(out, out);
    return out;
  }

  function emitBoxedFloatImmediate(value: number): string {
    if (Number.isNaN(value)) return emitNaNImmediate();
    if (value === Number.POSITIVE_INFINITY) {
      const out = ctx.asm.temp();
      ctx.asm.emitPositiveInfinityValue(out);
      return out;
    }
    if (value === Number.NEGATIVE_INFINITY) {
      const out = ctx.asm.temp();
      ctx.asm.emitNegativeInfinityValue(out);
      return out;
    }
    // Literal fracionario vira um objeto `HeapKind.Number` ESTATICO em `.data`,
    // exatamente como um literal de string vira um objeto `String` estatico
    // (runtime/string-core.ts, getOrCreateStaticStringObject).
    //
    // Antes, cada OCORRENCIA emitia seu proprio dado f64 e, pior, cada
    // AVALIACAO chamava `ntsc_number_from_f64` — que aloca 40 bytes justamente
    // no caso fracionario. `x * 0.5` dentro de um laco fabricava uma caixa nova
    // para a MESMA constante a cada volta. Agora o literal e um ponteiro
    // constante: uma instrucao, zero alocacao, e ocorrencias iguais compartilham
    // o dado.
    //
    // Seguro para o GC (conservador): o objeto nao esta no registro de alocacao,
    // entao `allocation_lookup` falha, ele nunca e marcado nem varrido — o mesmo
    // regime das strings estaticas, que ja provam o padrao em producao.
    const label = staticNumberLabel(ctx, value);
    const out = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(out, label);
    return out;
  }

  function emitBoxedBooleanLiteral(value: boolean): string {
    const out = ctx.asm.temp();
    ctx.asm.movImm(out, value ? 1 : 0);
    ctx.asm.boxBoolValue(out, out);
    return out;
  }

  function emitNaNImmediate(): string {
    const out = ctx.asm.temp();
    ctx.asm.movImm(out, VALUE_NAN);
    return out;
  }

  function emitUnboxedWord(valueReg: string): string {
    const out = allocTempReg([valueReg]);
    ctx.asm.unboxWordValue(out.reg, valueReg);
    releaseSkippedTemps(out.extras);
    return out.reg;
  }

  /** Explicit u32 lane: Value at its boundary, raw machine word for the operation. */
  function emitU32Intrinsic(name: string, args: readonly IRNode[], symtab: Symtab): string {
    if (ctx.asm.wordSize !== 8) throw new Error("native:u32 currently requires a 64-bit target");
    if (name === NATIVE_TS_U32_INTRINSICS.to) return emitExpr(args[0]!, symtab);
    if (name === NATIVE_TS_U32_INTRINSICS.from) {
      const value = emitExpr(args[0]!, symtab);
      // Numeric addition by zero normalizes boxed integral Numbers and maps
      // IEEE -0 to +0. The only runtime Number call is at this checked boundary;
      // all operations on U32 below remain inline.
      ctx.runtimeNumberHelpersUsed = true;
      const zero = ctx.asm.temp();
      ctx.asm.movImm(zero, 1);
      const normalizedResult = emitRuntimeValueCall("ntsc_number_add_runtime", [value, zero]);
      const normalized = ctx.asm.allocVarReg();
      ctx.asm.mov(normalized, normalizedResult);
      ctx.asm.releaseTemp(normalizedResult);
      ctx.asm.releaseTemp(zero);
      ctx.asm.releaseTemp(value);
      const tag = ctx.asm.temp();
      const tagMask = ctx.asm.temp();
      const intTag = ctx.asm.temp();
      const validTag = ctx.asm.temp();
      ctx.asm.movImm(tagMask, 7);
      ctx.asm.movImm(intTag, 1);
      ctx.asm.and(tag, normalized, tagMask);
      ctx.asm.cmp(validTag, tag, intTag, "eq");
      const id = ctx.ifLabelCounter++;
      const validLabel = `.L_u32_valid_${id}`;
      const invalidLabel = `.L_u32_invalid_${id}`;
      ctx.asm.jumpIfZero(validTag, invalidLabel);
      const raw = emitUnboxedWord(normalized);
      const max = ctx.asm.temp();
      const inRange = ctx.asm.temp();
      ctx.asm.movImm(max, 0xffffffff);
      ctx.asm.cmp(inRange, raw, max, "ule");
      ctx.asm.jumpIfZero(inRange, invalidLabel);
      ctx.asm.jump(validLabel);
      ctx.asm.emitLabel(invalidLabel);
      ctx.runtimeCapabilities.dynamic.errorObject = true;
      ctx.emitStatement({ kind: "throw", expression: { kind: "NewError", message: "NATIVE_U32_RANGE" } });
      ctx.asm.emitLabel(validLabel);
      ctx.asm.releaseTemp(inRange);
      ctx.asm.releaseTemp(max);
      ctx.asm.releaseTemp(raw);
      ctx.asm.releaseTemp(validTag);
      ctx.asm.releaseTemp(intTag);
      ctx.asm.releaseTemp(tagMask);
      ctx.asm.releaseTemp(tag);
      return normalized;
    }

    const leftValue = emitExpr(args[0]!, symtab);
    ctx.asm.push(leftValue);
    ctx.asm.releaseTemp(leftValue);
    const rightValue = emitExpr(args[1]!, symtab);
    const rightStable = ctx.asm.allocVarReg();
    ctx.asm.mov(rightStable, rightValue);
    ctx.asm.releaseTemp(rightValue);
    const leftStable = ctx.asm.allocVarReg();
    ctx.asm.pop(leftStable);
    const leftRaw = emitUnboxedWord(leftStable);
    const rightRaw = emitUnboxedWord(rightStable);
    ctx.asm.toUint32(leftRaw, leftRaw);
    ctx.asm.toUint32(rightRaw, rightRaw);
    const result = ctx.asm.temp();
    let comparison = false;
    switch (name) {
      case NATIVE_TS_U32_INTRINSICS.add: ctx.asm.add(result, leftRaw, rightRaw); break;
      case NATIVE_TS_U32_INTRINSICS.sub: ctx.asm.sub(result, leftRaw, rightRaw); break;
      case NATIVE_TS_U32_INTRINSICS.mul: ctx.asm.mul(result, leftRaw, rightRaw); break;
      case NATIVE_TS_U32_INTRINSICS.and: ctx.asm.and(result, leftRaw, rightRaw); break;
      case NATIVE_TS_U32_INTRINSICS.or: ctx.asm.or(result, leftRaw, rightRaw); break;
      case NATIVE_TS_U32_INTRINSICS.xor: ctx.asm.xor(result, leftRaw, rightRaw); break;
      case NATIVE_TS_U32_INTRINSICS.shl:
      case NATIVE_TS_U32_INTRINSICS.ushr: {
        const count = ctx.asm.temp();
        ctx.asm.movImm(count, 31);
        ctx.asm.and(rightRaw, rightRaw, count);
        ctx.asm.releaseTemp(count);
        if (name === NATIVE_TS_U32_INTRINSICS.shl) ctx.asm.shl(result, leftRaw, rightRaw);
        else ctx.asm.ushr(result, leftRaw, rightRaw);
        break;
      }
      case NATIVE_TS_U32_INTRINSICS.eq: ctx.asm.cmp(result, leftRaw, rightRaw, "eq"); comparison = true; break;
      case NATIVE_TS_U32_INTRINSICS.lt: ctx.asm.cmp(result, leftRaw, rightRaw, "ult"); comparison = true; break;
      case NATIVE_TS_U32_INTRINSICS.le: ctx.asm.cmp(result, leftRaw, rightRaw, "ule"); comparison = true; break;
      case NATIVE_TS_U32_INTRINSICS.gt: ctx.asm.cmp(result, leftRaw, rightRaw, "ugt"); comparison = true; break;
      case NATIVE_TS_U32_INTRINSICS.ge: ctx.asm.cmp(result, leftRaw, rightRaw, "uge"); comparison = true; break;
      default: throw new Error("Unknown native:u32 intrinsic: " + name);
    }
    if (comparison) ctx.asm.boxBoolValue(result, result);
    else {
      ctx.asm.toUint32(result, result);
      ctx.asm.boxWordValue(result, result);
    }
    ctx.asm.releaseTemp(rightRaw);
    ctx.asm.releaseTemp(leftRaw);
    ctx.asm.releaseTemp(leftStable);
    ctx.asm.releaseTemp(rightStable);
    return result;
  }

  /**
   * Quais intrinsicos de `native:number` tem lane inteira inline. `mul` fica de
   * fora (o teste de transbordo de multiplicacao precisa da palavra alta) e
   * `div` e fracionario por definicao — os dois somam menos de 2% das operacoes
   * do quadro medido.
   */
  function numberIntrinsicFastKind(
    calleeName: string,
  ): "add" | "sub" | "lt" | "le" | "gt" | "ge" | "strictEq" | "strictNe" | null {
    switch (calleeName) {
      case NATIVE_TS_NUMBER_INTRINSICS.addNative: return "add";
      case NATIVE_TS_NUMBER_INTRINSICS.subNative: return "sub";
      case NATIVE_TS_NUMBER_INTRINSICS.ltNative: return "lt";
      case NATIVE_TS_NUMBER_INTRINSICS.leNative: return "le";
      case NATIVE_TS_NUMBER_INTRINSICS.gtNative: return "gt";
      case NATIVE_TS_NUMBER_INTRINSICS.geNative: return "ge";
      case NATIVE_TS_NUMBER_INTRINSICS.strictEqNative: return "strictEq";
      case NATIVE_TS_NUMBER_INTRINSICS.strictNeNative: return "strictNe";
      default: return null;
    }
  }

  /**
   * Verdadeiro quando o no e um literal inteiro que o emitter emite como inteiro
   * TAGGEADO (ver `case "Literal"`: fora do payload do alvo ele vira caixa f64).
   * Serve para dispensar metade do teste de guarda da lane inteira inline.
   */
  function isTaggedIntLiteral(node: IRNode): boolean {
    if (node.kind !== "Literal" || !Number.isInteger(node.value) || Object.is(node.value, -0)) return false;
    const payloadBits = ctx.asm.wordSize * 8 - 3;
    // `2 ** 60 - 1` nao e um double: o limite superior e exclusivo (`< 2 ** 60`), senao 2^60 passava por inteiro.
    const limit = 2 ** (payloadBits - 1);
    return node.value < limit && node.value >= -limit;
  }

  /**
   * Aritmetica de inteiro taggeado INLINE com fallback para o helper de runtime.
   * Os temps de rascunho sao alocados DENTRO do caminho rapido: o caminho lento
   * precisa do pool inteiro para montar a chamada (no armv7 sobram 5 slots).
   */
  function emitBinaryIntFastPath(
    op: "add" | "sub",
    left: string,
    right: string,
    dest: string,
    emitSlow: () => void,
    known: { leftIsTaggedInt: boolean; rightIsTaggedInt: boolean },
  ): void {
    emitGuardedIntFastPath(ctx, {
      left,
      right,
      dest,
      leftIsTaggedInt: known.leftIsTaggedInt,
      rightIsTaggedInt: known.rightIsTaggedInt,
      labelPrefix: `num_${op}`,
      emitSlow,
      emitFast: (slowLabel) => {
        emitTaggedIntArith(ctx, {
          op,
          left,
          right,
          dest,
          slowLabel,
          leftInRange: known.leftIsTaggedInt,
          rightInRange: known.rightIsTaggedInt,
        });
      },
    });
  }

  /**
   * Comparacao de inteiro taggeado INLINE. Nao precisa destaggear: `(n << 3) | 1`
   * preserva a ordem, entao comparar as PALAVRAS taggeadas da o mesmo resultado
   * (e a lane estatica de inteiro ja fazia exatamente isso).
   */
  function emitCompareIntFastPath(
    op: string,
    left: string,
    right: string,
    dest: string,
    emitSlow: () => void,
    known: { leftIsTaggedInt: boolean; rightIsTaggedInt: boolean },
  ): void {
    emitGuardedIntFastPath(ctx, {
      left,
      right,
      dest,
      leftIsTaggedInt: known.leftIsTaggedInt,
      rightIsTaggedInt: known.rightIsTaggedInt,
      labelPrefix: `num_cmp_${op}`,
      emitSlow,
      emitFast: () => {
        ctx.asm.cmp(dest, left, right, op);
        ctx.asm.boxBoolValue(dest, dest);
      },
    });
  }

  function emitUnboxedInt(valueReg: string, avoid: readonly string[] = []): string {
    const baseAvoid = [valueReg, ...avoid];
    const out = allocTempReg(baseAvoid);
    ctx.asm.unboxIntValue(out.reg, valueReg);
    releaseSkippedTemps(out.extras);
    return out.reg;
  }

  // native:mem raw load/store lane. Each intrinsic marshals its Value args to raw
  // registers, does a sized load/store (or memcpy/memset), and boxes the result.
  // Integer reads box to tagged-int Values (allocation-free; 61-bit range covers
  // pointers, sizes and monotonic-ns timestamps). See NATIVE_TS_MEM_INTRINSICS.
  type MemOp =
    | { readonly op: "read-int"; readonly bytes: 1 | 2 | 4 | 8; readonly signed: boolean }
    | { readonly op: "read-f64" }
    | { readonly op: "read-f32" }
    | { readonly op: "write-int"; readonly bytes: 1 | 2 | 4 | 8 }
    | { readonly op: "read-ptr" }
    | { readonly op: "write-ptr" }
    | { readonly op: "write-f64" }
    | { readonly op: "write-f32" }
    | { readonly op: "copy" }
    | { readonly op: "fill" };

  const MEM_INTRINSICS = new Map<string, MemOp>([
    [NATIVE_TS_MEM_INTRINSICS.readU8Native, { op: "read-int", bytes: 1, signed: false }],
    [NATIVE_TS_MEM_INTRINSICS.readI8Native, { op: "read-int", bytes: 1, signed: true }],
    [NATIVE_TS_MEM_INTRINSICS.readU16Native, { op: "read-int", bytes: 2, signed: false }],
    [NATIVE_TS_MEM_INTRINSICS.readI16Native, { op: "read-int", bytes: 2, signed: true }],
    [NATIVE_TS_MEM_INTRINSICS.readU32Native, { op: "read-int", bytes: 4, signed: false }],
    [NATIVE_TS_MEM_INTRINSICS.readI32Native, { op: "read-int", bytes: 4, signed: true }],
    [NATIVE_TS_MEM_INTRINSICS.readUsizeNative, { op: "read-int", bytes: 8, signed: false }],
    [NATIVE_TS_MEM_INTRINSICS.readF64Native, { op: "read-f64" }],
    [NATIVE_TS_MEM_INTRINSICS.readF32Native, { op: "read-f32" }],
    [NATIVE_TS_MEM_INTRINSICS.writeU8Native, { op: "write-int", bytes: 1 }],
    [NATIVE_TS_MEM_INTRINSICS.writeI8Native, { op: "write-int", bytes: 1 }],
    [NATIVE_TS_MEM_INTRINSICS.writeU16Native, { op: "write-int", bytes: 2 }],
    [NATIVE_TS_MEM_INTRINSICS.writeI16Native, { op: "write-int", bytes: 2 }],
    [NATIVE_TS_MEM_INTRINSICS.writeU32Native, { op: "write-int", bytes: 4 }],
    [NATIVE_TS_MEM_INTRINSICS.writeI32Native, { op: "write-int", bytes: 4 }],
    [NATIVE_TS_MEM_INTRINSICS.writeUsizeNative, { op: "write-int", bytes: 8 }],
    [NATIVE_TS_MEM_INTRINSICS.readPtrNative, { op: "read-ptr" }],
    [NATIVE_TS_MEM_INTRINSICS.writePtrNative, { op: "write-ptr" }],
    [NATIVE_TS_MEM_INTRINSICS.writeF64Native, { op: "write-f64" }],
    [NATIVE_TS_MEM_INTRINSICS.writeF32Native, { op: "write-f32" }],
    [NATIVE_TS_MEM_INTRINSICS.copyNative, { op: "copy" }],
    [NATIVE_TS_MEM_INTRINSICS.fillNative, { op: "fill" }],
  ]);

  // Compute the effective address of a native:mem access. A literal offset is
  // folded into the sized instruction's displacement; a dynamic offset is added
  // into a fresh temp. Returns the base/address register and the const offset.
  function emitMemAddress(
    args: readonly IRNode[],
    symtab: Symtab,
    emit: (n: IRNode, symtab: Symtab) => string,
  ): { addrReg: string; constOff: number } {
    const baseVal = emit(args[0]!, symtab);
    // Lane raw: a base JA e a palavra crua do endereco — sem maquina de estados de
    // tag (emitForeignPointerToRaw), sem unbox do offset. E o que faz `mem.*` ser
    // correto para enderecos acima de 2^28 numa palavra de 32 bits.
    const baseRaw = ctx.rawLaneActive ? baseVal : emitForeignPointerToRaw(ctx, baseVal);
    if (!ctx.rawLaneActive) ctx.asm.releaseTemp(baseVal);
    const offNode = args[1];
    if (offNode && offNode.kind === "Literal" && Number.isInteger(offNode.value)) {
      return { addrReg: baseRaw, constOff: offNode.value };
    }
    if (!offNode) return { addrReg: baseRaw, constOff: 0 };
    if (ctx.rawLaneActive) {
      // Raw lane, leaf offset: nothing is evaluated between the base and the
      // add, so the base needs no frame slot; the offset temp is released LIFO.
      const leaf = rawLeafOperand(offNode, symtab);
      if (leaf?.kind === "imm") return { addrReg: baseRaw, constOff: leaf.value };
      if (leaf?.kind === "slot" || isRawSimple(offNode, symtab)) {
        const offset = emit(offNode, symtab);
        ctx.asm.add(baseRaw, baseRaw, offset);
        ctx.asm.releaseTemp(offset);
        return { addrReg: baseRaw, constOff: 0 };
      }
    }
    // Nested offsets can exhaust/recycle variable registers. A frame slot
    // preserves the base across their entire evaluation, including calls.
    const baseSlot = allocFrameSlot(ctx);
    storeSlot(ctx, baseSlot, baseRaw);
    ctx.asm.releaseTemp(baseRaw);
    const offVal = emit(offNode, symtab);
    const offRaw = ctx.rawLaneActive ? offVal : ctx.asm.wordSize === 8 ? emitValueToWord32Reg("word", offVal, []) : emitUnboxedInt(offVal);
    if (!ctx.rawLaneActive) ctx.asm.releaseTemp(offVal);
    const baseStable = ctx.asm.temp();
    loadSlot(ctx, baseStable, baseSlot);
    const addr = ctx.asm.temp();
    ctx.asm.add(addr, baseStable, offRaw);
    ctx.asm.releaseTemp(offRaw);
    ctx.asm.releaseTemp(baseStable);
    return { addrReg: addr, constOff: 0 };
  }

  function emitMemIntrinsic(
    memOp: MemOp,
    args: readonly IRNode[],
    symtab: Symtab,
    emit: (n: IRNode, symtab: Symtab) => string,
  ): string {
    if (memOp.op === "copy" || memOp.op === "fill") {
      // dst/ptr in arg0, src-ptr/byte in arg1, len in arg2 → memcpy/memset.
      // Operand evaluation can recycle callee-saved variable registers. Keep
      // each raw in a slot until all operands, including nested calls, are ready.
      // Lane raw: todos os operandos ja sao palavras cruas.
      const toRawPtr = (v: string): string => {
        if (ctx.rawLaneActive) return v;
        const r = emitForeignPointerToRaw(ctx, v);
        ctx.asm.releaseTemp(v);
        return r;
      };
      const toRawInt = (v: string): string => {
        if (ctx.rawLaneActive) return v;
        const r = ctx.asm.wordSize === 8 ? emitValueToWord32Reg("word", v, []) : emitUnboxedInt(v);
        ctx.asm.releaseTemp(v);
        return r;
      };
      const aSlot = allocFrameSlot(ctx);
      const aRaw = toRawPtr(emit(args[0]!, symtab));
      storeSlot(ctx, aSlot, aRaw);
      ctx.asm.releaseTemp(aRaw);
      const bSlot = allocFrameSlot(ctx);
      const bVal = emit(args[1]!, symtab);
      const bRaw = memOp.op === "copy" ? toRawPtr(bVal) : toRawInt(bVal);
      storeSlot(ctx, bSlot, bRaw);
      ctx.asm.releaseTemp(bRaw);
      const lenSlot = allocFrameSlot(ctx);
      const lenRaw = toRawInt(emit(args[2]!, symtab));
      storeSlot(ctx, lenSlot, lenRaw);
      ctx.asm.releaseTemp(lenRaw);
      loadSlot(ctx, ctx.asm.arg(0), aSlot);
      loadSlot(ctx, ctx.asm.arg(1), bSlot);
      loadSlot(ctx, ctx.asm.arg(2), lenSlot);
      ctx.asm.call(memOp.op === "copy" ? "memcpy" : "memset");
      const out = ctx.asm.temp();
      if (ctx.rawLaneActive) ctx.asm.movImm(out, 0);
      else ctx.asm.emitUndefinedValue(out);
      return out;
    }

    const { addrReg, constOff } = emitMemAddress(args, symtab, emit);

    if (memOp.op === "read-ptr") {
      const word = ctx.asm.temp();
      ctx.asm.loadFromRegSized(word, addrReg, constOff, ctx.asm.wordSize === 4 ? 4 : 8, false);
      ctx.asm.releaseTemp(addrReg);
      if (ctx.rawLaneActive) return word;
      const handle = emitBoxForeignPointerValue(ctx, word);
      ctx.asm.releaseTemp(word);
      return handle;
    }

    if (memOp.op === "write-ptr") {
      const addrSlot = allocFrameSlot(ctx);
      storeSlot(ctx, addrSlot, addrReg);
      ctx.asm.releaseTemp(addrReg);
      const value = emit(args[2]!, symtab);
      const word = ctx.rawLaneActive ? value : emitForeignPointerToRaw(ctx, value);
      if (!ctx.rawLaneActive) ctx.asm.releaseTemp(value);
      const addrStable = ctx.asm.temp();
      loadSlot(ctx, addrStable, addrSlot);
      ctx.asm.storeToRegSized(addrStable, constOff, word, ctx.asm.wordSize === 4 ? 4 : 8);
      ctx.asm.releaseTemp(addrStable);
      ctx.asm.releaseTemp(word);
      const out = ctx.asm.temp();
      if (ctx.rawLaneActive) ctx.asm.movImm(out, 0);
      else ctx.asm.emitUndefinedValue(out);
      return out;
    }

    if (memOp.op === "read-int") {
      const out = ctx.asm.temp();
      // Lane raw em alvo de 32 bits: `readUsize` declara 8 bytes, mas a palavra e 4 —
      // le a palavra BAIXA (little-endian), que e o valor. A alta e padding do
      // layout compat (slotSize 8). Sem isso o load de 8 bytes num registrador de 32
      // e indefinido.
      const bytes =
        ctx.rawLaneActive && memOp.bytes === 8 && ctx.asm.wordSize === 4 ? 4 : memOp.bytes;
      ctx.asm.loadFromRegSized(out, addrReg, constOff, bytes, memOp.signed);
      ctx.asm.releaseTemp(addrReg);
      if (!ctx.rawLaneActive) {
        // Leituras de palavra (u32/usize/i32) podem nao caber em 29 bits (endereco,
        // cor RGBA, contagem grande): boxWordValue decide int-taggeado vs NUMBER.
        if (bytes >= 4) ctx.asm.boxWordValue(out, out);
        else ctx.asm.boxIntValue(out, out);
      }
      return out;
    }

    if (memOp.op === "read-f64" || memOp.op === "read-f32") {
      if (ctx.rawLaneActive) {
        throw new Error(
          `[emit] lane raw: mem.${memOp.op} nao e suportado em modulo "use raw" (nao ha lane f64 crua)`,
        );
      }
      // f32: load into the 32-bit float lane of arg reg 0 (same physical reg as
      // the float return on arm64/x86_64), widen to double, then box.
      ctx.asm.loadFloatArg(0, addrReg, constOff, memOp.op === "read-f32" ? 32 : 64);
      ctx.asm.releaseTemp(addrReg);
      if (memOp.op === "read-f32") ctx.asm.promoteFloatReturnF32ToF64();
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.call("ntsc_number_from_f64");
      const out = ctx.asm.temp();
      ctx.asm.mov(out, ctx.asm.returnReg);
      return out;
    }

    if (memOp.op === "write-int" && ctx.rawLaneActive && isRawSimple(args[2]!, symtab)) {
      // A simple raw value cannot recycle the address register (see isRawSimple).
      const valRaw = emit(args[2]!, symtab);
      ctx.asm.storeToRegSized(addrReg, constOff, valRaw, memOp.bytes);
      ctx.asm.releaseTemp(valRaw);
      ctx.asm.releaseTemp(addrReg);
      const out = ctx.asm.temp();
      ctx.asm.movImm(out, 0);
      return out;
    }

    if (memOp.op === "write-int") {
      // A nested value may recycle even a callee-saved variable register.
      // Keep the address in a frame slot until the value has been evaluated.
      const addrSlot = allocFrameSlot(ctx);
      storeSlot(ctx, addrSlot, addrReg);
      ctx.asm.releaseTemp(addrReg);
      const valVal = emit(args[2]!, symtab);
      // Escritas de palavra (>= 4 bytes) podem receber NUMBER em 32 bits (endereco,
      // RGBA): unboxWordValue e o inverso de boxWordValue do read-int. Em 64 bits e
      // o asr #3 de sempre (byte-identico).
      const valRaw = ctx.rawLaneActive
        ? valVal
        // A fraction and -0 are numbers in the heap: they are cut like the operators on bits do.
        : ctx.asm.wordSize === 8 && memOp.bytes <= 4
          ? emitValueToWord32Reg("word", valVal, [])
          : memOp.bytes >= 4
            ? emitUnboxedWord(valVal)
            : emitUnboxedInt(valVal);
      if (!ctx.rawLaneActive) ctx.asm.releaseTemp(valVal);
      // Ver read-int: em raw + palavra de 32, `writeUsize` grava a palavra baixa e
      // o backend zera a alta (storeToRegSized bytes=8 do armv7 ja faz isso).
      const addrStable = ctx.asm.temp();
      loadSlot(ctx, addrStable, addrSlot);
      ctx.asm.storeToRegSized(addrStable, constOff, valRaw, memOp.bytes);
      ctx.asm.releaseTemp(valRaw);
      ctx.asm.releaseTemp(addrStable);
      const out = ctx.asm.temp();
      if (ctx.rawLaneActive) ctx.asm.movImm(out, 0);
      else ctx.asm.emitUndefinedValue(out);
      return out;
    }

    // write-f64/write-f32: convert the value to a double first, then store (the
    // 32-bit store narrows via fcvt in the backend). Nested value expressions
    // can recycle a variable register, so retain the address in the frame.
    if (ctx.rawLaneActive) {
      throw new Error(
        `[emit] lane raw: mem.${memOp.op} nao e suportado em modulo "use raw" (nao ha lane f64 crua)`,
      );
    }
    const addrSlot = allocFrameSlot(ctx);
    storeSlot(ctx, addrSlot, addrReg);
    ctx.asm.releaseTemp(addrReg);
    // Lane de double: o valor vai para d0 sem virar Value (sem box do resultado) e e gravado direto.
    const lanePlan = constOff >= -256 && constOff <= 255 ? planLaneValue(ctx, args[2]!, symtab) : null;
    if (lanePlan !== null) {
      emitLaneValue(ctx, lanePlan, symtab);
      const laneAddr = ctx.asm.arg(2);
      loadSlot(ctx, laneAddr, addrSlot);
      emitLaneStore(ctx, laneAddr, constOff, memOp.op === "write-f32" ? 32 : 64);
      const laneOut = ctx.asm.temp();
      ctx.asm.emitUndefinedValue(laneOut);
      return laneOut;
    }
    const valVal = emit(args[2]!, symtab);
    ctx.asm.mov(ctx.asm.arg(0), valVal);
    ctx.asm.releaseTemp(valVal);
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.call("ntsc_value_to_double");
    const addrStable = ctx.asm.temp();
    loadSlot(ctx, addrStable, addrSlot);
    ctx.asm.storeFloatReturn(addrStable, constOff, memOp.op === "write-f32" ? 32 : 64);
    ctx.asm.releaseTemp(addrStable);
    const out = ctx.asm.temp();
    ctx.asm.emitUndefinedValue(out);
    return out;
  }

  /** native:crypto: raw-pointer/length operands into a local assembly helper. */
  const CRYPTO_INTRINSICS = new Map<string, {
    readonly symbol: string;
    readonly operands: readonly ("ptr" | "len")[];
    readonly result: "bool" | "void";
  }>([
    [NATIVE_TS_CRYPTO_INTRINSICS.hasAes, { symbol: "ntsc_crypto_has_aes", operands: [], result: "bool" }],
    [NATIVE_TS_CRYPTO_INTRINSICS.hasSha256, { symbol: "ntsc_crypto_has_sha256", operands: [], result: "bool" }],
    [NATIVE_TS_CRYPTO_INTRINSICS.aes128ExpandKey,
      { symbol: "ntsc_crypto_aes128_expand_key", operands: ["ptr", "ptr"], result: "void" }],
    [NATIVE_TS_CRYPTO_INTRINSICS.aes128EncryptBlock,
      { symbol: "ntsc_crypto_aes128_encrypt", operands: ["ptr", "ptr", "ptr"], result: "void" }],
    [NATIVE_TS_CRYPTO_INTRINSICS.aes128Ctr,
      { symbol: "ntsc_crypto_aes128_ctr", operands: ["ptr", "ptr", "ptr", "len"], result: "void" }],
    [NATIVE_TS_CRYPTO_INTRINSICS.ghash,
      { symbol: "ntsc_crypto_ghash", operands: ["ptr", "ptr", "ptr", "len"], result: "void" }],
    [NATIVE_TS_CRYPTO_INTRINSICS.sha256Blocks,
      { symbol: "ntsc_crypto_sha256_blocks", operands: ["ptr", "ptr", "len"], result: "void" }],
  ]);

  function emitCryptoIntrinsic(name: string, args: readonly IRNode[], symtab: Symtab): string {
    const spec = CRYPTO_INTRINSICS.get(name)!;
    if (args.length !== spec.operands.length) {
      throw new Error(`[emit] native:crypto: ${name} takes ${spec.operands.length} arguments`);
    }
    ctx.runtimeCryptoHelpersUsed = true;
    // As in mem.copy: every raw operand waits in a frame slot, because
    // evaluating a later operand (calls included) may recycle any register.
    const slots: string[] = [];
    for (let index = 0; index < args.length; index++) {
      const value = emitExpr(args[index]!, symtab);
      let raw = value;
      if (!ctx.rawLaneActive) {
        raw = spec.operands[index] === "ptr" ? emitForeignPointerToRaw(ctx, value) : emitUnboxedInt(value);
        ctx.asm.releaseTemp(value);
      }
      const slot = allocFrameSlot(ctx);
      storeSlot(ctx, slot, raw);
      ctx.asm.releaseTemp(raw);
      slots.push(slot);
    }
    for (let index = 0; index < slots.length; index++) loadSlot(ctx, ctx.asm.arg(index), slots[index]!);
    ctx.asm.call(spec.symbol);
    const out = ctx.asm.temp();
    if (spec.result === "bool") {
      ctx.asm.mov(out, ctx.asm.returnReg);
      if (!ctx.rawLaneActive) ctx.asm.boxBoolValue(out, out);
    } else if (ctx.rawLaneActive) ctx.asm.movImm(out, 0);
    else ctx.asm.emitUndefinedValue(out);
    return out;
  }

  function emitToStringReg(
    node: IRNode,
    symtab: Symtab,
    valueReg: string,
    avoidRegs: readonly string[] = [],
  ): { reg: string; owned: boolean } {
    if (node.kind === "StringLiteral" || node.kind === "TemplateLiteral") {
      return { reg: valueReg, owned: false };
    }
    if (node.kind === "NullLiteral") {
      return { reg: emitConstString("null"), owned: true };
    }
    if (node.kind === "UndefinedLiteral") {
      return { reg: emitConstString("undefined"), owned: true };
    }
    if (node.kind === "BooleanLiteral") {
      return { reg: emitConstString(node.value ? "true" : "false"), owned: true };
    }
    if (node.kind === "Literal") {
      return { reg: emitConstString(Number.isInteger(node.value) ? String(Math.trunc(node.value)) : String(node.value)), owned: true };
    }
    if (node.kind === "Call" && node.callee.kind === "Identifier") {
      if (NATIVE_STRING_STRING_CALLS.has(node.callee.name)) {
        return { reg: valueReg, owned: false };
      }
    }
    const inferred = ctx.inferVarType(node);
    if (inferred === "string") return { reg: valueReg, owned: false };
    if (inferred === "number" || inferred === "fractional-number") {
      return { reg: emitNumberToString(valueReg), owned: true };
    }
    if (inferred === "boolean") return { reg: emitBooleanToString(valueReg), owned: true };
    // Trocar a expressao pela string "undefined"/"null" em tempo de compilacao so
    // e valido a partir do LITERAL (tratado nos node.kind acima), nunca a partir
    // da inferencia. Uma variavel capturada por closure vira acesso a campo do
    // ambiente, e a dica de forma desse ambiente guarda o valor INICIAL da caixa
    // (undefined) — entao `"x=" + capturada` emitia a string "undefined" e o
    // valor real nunca era lido, enquanto `capturada + 0` dava o valor certo.
    // Silencioso e generico: atinge qualquer rotulo montado por concatenacao.
    // A coercao em runtime logo abaixo resolve os dois casos corretamente.
    const valueText = ctx.functionNames.has(VALUE_TEXT_RUNTIME);
    if (valueText && (inferred === "object" || inferred === "array" || inferred === "function" || inferred === "error" ||
      inferred === "exception" || node.kind === "ObjectLiteral" || node.kind === "ArrayLiteral" || node.kind === "Closure" ||
      node.kind === "NewError")) {
      return { reg: emitValueText(valueReg), owned: true };
    }
    if (inferred === "object") return { reg: emitConstString("[object Object]"), owned: true };
    if (inferred === "array") return { reg: emitConstString("[object Array]"), owned: true };
    if (inferred === "function") return { reg: emitConstString("[function]"), owned: true };
    if (inferred === "error") return { reg: emitConstString("[Error]"), owned: true };
    if (inferred === "exception") return { reg: emitConstString("[Error]"), owned: true };

    if (node.kind === "ObjectLiteral") {
      return { reg: emitConstString("[object Object]"), owned: true };
    }
    if (node.kind === "ArrayLiteral") {
      return { reg: emitConstString("[object Array]"), owned: true };
    }
    if (node.kind === "Closure") {
      return { reg: emitConstString("[function]"), owned: true };
    }
    if (node.kind === "NewError") {
      return { reg: emitConstString("[Error]"), owned: true };
    }

    const out = ctx.asm.allocVarReg();
    const coercionId = ctx.ifLabelCounter++;
    const L = (suffix: string) => `.L_value_to_string_${coercionId}_${suffix}`;
    const skipped: string[] = [];
    const reserveDistinctTemp = (avoid: readonly string[]): string => {
      const next = allocTempReg(avoid);
      skipped.push(...next.extras);
      return next.reg;
    };
    // Past the last physical var reg the allocation reuses the OLDEST owner's
    // register (spilled, restored when `out` is released). When that owner is
    // the input itself, read the input from a pool temp: the "[unknown]" default
    // written into `out` below would otherwise overwrite it.
    const input = out === valueReg ? reserveDistinctTemp([out, ...avoidRegs]) : valueReg;
    if (input !== valueReg) ctx.asm.mov(input, valueReg);
    const baseAvoid = [input, out, ...avoidRegs];
    const flag = reserveDistinctTemp(baseAvoid);
    const scratch = reserveDistinctTemp([...baseAvoid, flag]);
    // Sem `aux`: um temp a mais reciclava a entrada (o literal "[unknown]" caia
    // em cima do valor e TODO template com objeto imprimia "[unknown]" no P2).
    // Cada comparacao de kind usa `flag` como imediato e destino (cmp le antes
    // de escrever).
    const cmpKind = (kind: number, label: string): void => {
      ctx.asm.movImm(flag, kind);
      ctx.asm.cmp(flag, scratch, flag, "strictEq");
      ctx.asm.jumpIfNonZero(flag, label);
    };

    // The label comes first: the literal's address must be materialized on the
    // path that jumps here, not before the label (after the previous branch).
    // Literals load straight into `out`: a pool temp for them could be handed
    // the input itself once the caller's operands fill the pool.
    const setOutToLiteral = (text: string, label: string): void => {
      ctx.asm.emitLabel(label);
      emitStaticStringInto(ctx, out, text);
      ctx.asm.jump(L("done"));
    };

    emitStaticStringInto(ctx, out, "[unknown]");

    ctx.asm.isNullishValue(flag, input);
    ctx.asm.jumpIfNonZero(flag, L("nullish"));

    ctx.asm.isBoolValue(flag, input);
    ctx.asm.jumpIfNonZero(flag, L("bool"));

    ctx.asm.isIntValue(flag, input);
    ctx.asm.jumpIfNonZero(flag, L("int"));

    ctx.asm.isRefValue(flag, input);
    ctx.asm.jumpIfNonZero(flag, L("ref"));
    // NaN and the infinities are immediates.
    ctx.asm.movImm(scratch, VALUE_NAN);
    ctx.asm.cmp(flag, input, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("nan"));
    ctx.asm.movImm(scratch, VALUE_POS_INFINITY);
    ctx.asm.cmp(flag, input, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("pos_inf"));
    ctx.asm.movImm(scratch, VALUE_NEG_INFINITY);
    ctx.asm.cmp(flag, input, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("neg_inf"));
    ctx.asm.jump(L("done"));
    setOutToLiteral("NaN", L("nan"));
    setOutToLiteral("Infinity", L("pos_inf"));
    setOutToLiteral("-Infinity", L("neg_inf"));

    ctx.asm.emitLabel(L("nullish"));
    ctx.asm.movImm(scratch, 0x0a);
    ctx.asm.cmp(flag, input, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("null"));
    setOutToLiteral("undefined", L("undefined"));
    setOutToLiteral("null", L("null"));

    ctx.asm.emitLabel(L("bool"));
    ctx.asm.movImm(scratch, 0x1a);
    ctx.asm.cmp(flag, input, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, L("true"));
    setOutToLiteral("false", L("false"));
    setOutToLiteral("true", L("true"));

    ctx.asm.emitLabel(L("int"));
    const intOut = emitNumberToString(input);
    if (out !== intOut) ctx.asm.mov(out, intOut);
    ctx.asm.releaseTemp(intOut);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("ref"));
    ctx.asm.loadHeapKind(scratch, input);
    cmpKind(HeapKind.String, L("string"));
    cmpKind(HeapKind.Number, L("number"));
    cmpKind(HeapKind.Error, L("error"));
    cmpKind(HeapKind.Object, L("object"));
    cmpKind(HeapKind.Array, L("array"));
    cmpKind(HeapKind.Function, L("function"));
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("string"));
    if (out !== input) ctx.asm.mov(out, input);
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("number"));
    const numberOut = emitNumberToString(input);
    if (out !== numberOut) ctx.asm.mov(out, numberOut);
    ctx.asm.releaseTemp(numberOut);
    ctx.asm.jump(L("done"));
    if (valueText) {
      // Objects, arrays, errors and functions: their valueOf/toString (value-text.ts).
      for (const kind of ["error", "object", "array", "function"]) ctx.asm.emitLabel(L(kind));
      const text = emitValueText(input);
      if (out !== text) ctx.asm.mov(out, text);
      ctx.asm.releaseTemp(text);
      ctx.asm.jump(L("done"));
    } else {
      setOutToLiteral("[Error]", L("error"));
      setOutToLiteral("[object Object]", L("object"));
      setOutToLiteral("[object Array]", L("array"));
      setOutToLiteral("[function]", L("function"));
    }

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(scratch);
    ctx.asm.releaseTemp(flag);
    if (input !== valueReg) ctx.asm.releaseTemp(input);
    releaseSkippedTemps(skipped);
    return { reg: out, owned: true };
  }

  function emitConcatPointers(leftPtr: string, rightPtr: string): string {
    const out = ctx.asm.temp();
    // Preserve argument order even when the source registers alias x0/x1.
    ctx.asm.push(leftPtr);
    ctx.asm.push(rightPtr);
    emitStrcatFromStack(out);
    return out;
  }

  // Pops the right string, then the left one, into the argument registers and
  // concatenates them into `out`.
  function emitStrcatFromStack(out: string, append = false): void {
    ctx.runtimeStrcatUsed = true;
    if (append) ctx.runtimeStringAppendUsed = true;
    ctx.asm.pop(ctx.asm.arg(1));
    ctx.asm.pop(ctx.asm.arg(0));
    ctx.asm.call(append ? RUNTIME_CORE_SYMBOLS.stringAppend : "ntsc_strcat");
    ctx.asm.mov(out, ctx.asm.returnReg);
  }

  // Branches to `stringLabel` when `valueReg` holds a heap String; falls through
  // otherwise. Deliberately branch-only: both callers used the flag solely to jump,
  // and holding that flag live across the SECOND probe is what pushed the dynamic
  // `+` path to 6 simultaneous pool temps. XOR-against-the-kind replaces the cmp so
  // one scratch is enough (armv7 has 4 temps; see documentation/history/armv7-port.md).
  function emitBranchIfValueIsString(
    valueReg: string,
    stringLabel: string,
    avoidRegs: readonly string[] = [],
  ): void {
    const alloc = allocTempReg([valueReg, ...avoidRegs]);
    const scratch = alloc.reg;
    const id = ctx.ifLabelCounter++;
    const refLabel = `.L_value_is_string_${id}_ref`;
    const notLabel = `.L_value_is_string_${id}_no`;

    ctx.asm.isRefValue(scratch, valueReg);
    ctx.asm.jumpIfNonZero(scratch, refLabel);
    ctx.asm.jump(notLabel);
    ctx.asm.emitLabel(refLabel);
    ctx.asm.loadHeapKind(scratch, valueReg);
    ctx.asm.xorImm(scratch, scratch, HeapKind.String);
    ctx.asm.jumpIfNonZero(scratch, notLabel);
    ctx.asm.jump(stringLabel);
    ctx.asm.emitLabel(notLabel);

    ctx.asm.releaseTemp(scratch);
    releaseSkippedTemps(alloc.extras);
  }

  function emitStringConcatValues(
    dest: string,
    leftNode: IRNode,
    rightNode: IRNode,
    symtab: Symtab,
    leftValue: string,
    rightValue: string,
    append = false,
  ): void {
    // The right operand, then the left string, must survive the conversions'
    // runtime calls, so they wait on the machine stack: [right, leftStr, rightStr].
    // Var regs cannot hold them. ARMv7 has three, and a var reg allocated past the
    // third spills the OLDEST owner, which is sound only for strictly nested
    // lifetimes; four values alive at once put the right conversion's result on
    // the right operand itself, so `obj.s += "x"` read back "[unknown]".
    ctx.asm.push(rightValue);
    const leftStr = emitToStringReg(leftNode, symtab, leftValue);
    ctx.asm.push(leftStr.reg);
    if (leftStr.owned) ctx.asm.releaseTemp(leftStr.reg);
    const right = ctx.asm.temp();
    ctx.asm.peekStack(right, 1);
    const rightStr = emitToStringReg(rightNode, symtab, right);
    ctx.asm.push(rightStr.reg);
    if (rightStr.owned) ctx.asm.releaseTemp(rightStr.reg);
    ctx.asm.releaseTemp(right);
    emitStrcatFromStack(dest, append);
    // Drop the right operand; argument registers are never temps.
    ctx.asm.pop(ctx.asm.arg(1));
  }

  function allocTempReg(avoid: readonly string[]): { reg: string; extras: string[] } {
    const avoidSet = new Set(avoid.filter((v): v is string => Boolean(v)));
    const extras: string[] = [];
    let attempts = 0;
    while (attempts < 32) {
      const candidate = ctx.asm.temp();
      if (!avoidSet.has(candidate)) {
        return { reg: candidate, extras };
      }
      extras.push(candidate);
      attempts++;
    }
    throw new Error(
      `[emit] temp allocation exhausted while reserving register (avoid=${[...avoidSet].join(",")})`,
    );
  }

  function releaseSkippedTemps(extras: readonly string[]): void {
    for (const extra of extras) {
      ctx.asm.releaseTemp(extra);
    }
  }

  // ---------------------------------------------------------------------------
  // LANE RAW — `Binary` numa função de módulo `"use raw"`.
  //
  // Semantica: os dois operandos sao palavras de maquina CRUAS (sem tag) e o resultado
  // tambem. Nada de box/unbox, nada de helper de runtime (`ntsc_number_*` faz tagcheck
  // e, em armv7, cai em `udf` para operando nao-taggeado). Comparacoes devolvem a flag
  // 0/1 crua — e o que `if`/`while` consomem atraves de emitRawLaneTruthy.
  //
  // FECHADO: o que nao esta aqui e erro de compilacao, nao fallback para o lane de
  // Value. Um fallback silencioso taggearia um endereco e corromperia memoria mais
  // adiante — exatamente o bug que este lane existe para eliminar.
  //
  // Aritmetica e em largura de palavra do alvo (32 em armv7), com `div`/`mod` com
  // sinal: e o que o kernel do GC precisa (ntsc_u64_div e o unico divisor e opera
  // sobre contagens pequenas).
  function rawLaneLoc(loc: SourceLoc | undefined): string {
    return loc ? `${loc.file ?? "?"}:${loc.line}:${loc.column + 1}` : "?:?";
  }

  function emitRawLaneBinary(
    n: IRBinary,
    symtab: Symtab,
    emit: (n: IRNode, symtab: Symtab) => string,
  ): string {
    const op = n.op;
    if (op === "and" || op === "or") {
      // Curto-circuito sobre flags/palavras cruas: o VALOR resultante e o operando
      // (semantica JS), e truthiness e `!== 0`.
      const left = emit(n.left, symtab);
      const out = ctx.asm.temp();
      const id = ctx.ifLabelCounter++;
      const doneLabel = `.L_raw_logic_done_${id}`;
      const rightLabel = `.L_raw_logic_right_${id}`;
      ctx.asm.mov(out, left);
      ctx.asm.releaseTemp(left);
      if (op === "and") {
        // and: se out == 0 fica 0, senao avalia a direita
        ctx.asm.jumpIfNonZero(out, rightLabel);
        ctx.asm.jump(doneLabel);
      } else {
        // or: se out != 0 fica out, senao avalia a direita
        ctx.asm.jumpIfNonZero(out, doneLabel);
        ctx.asm.jump(rightLabel);
      }
      ctx.asm.emitLabel(rightLabel);
      const right = emit(n.right, symtab);
      ctx.asm.mov(out, right);
      ctx.asm.releaseTemp(right);
      ctx.asm.emitLabel(doneLabel);
      return out;
    }
    if (op === "instanceOf" || op === "pow") {
      throw new Error(
        `[emit] lane raw: operador '${op}' nao e suportado em modulo "use raw" (${rawLaneLoc(n.loc)})`,
      );
    }
    const operands = emitRawLaneOperands(n, symtab, emit);
    if (!operands.immediateDone) emitRawLaneOp(n, operands.dest, operands.a, operands.r);
    operands.release();
    return operands.dest;
  }

  type RawLeaf = { readonly kind: "imm"; readonly value: number } | { readonly kind: "slot"; readonly slot: string };

  /** A right operand that needs no evaluation: it cannot recycle a register. */
  function rawLeafOperand(node: IRNode, symtab: Symtab): RawLeaf | null {
    if (node.kind === "Literal") return Number.isInteger(node.value) ? { kind: "imm", value: node.value } : null;
    if (node.kind === "BooleanLiteral") return { kind: "imm", value: node.value ? 1 : 0 };
    if (node.kind === "Identifier" && node.name !== "undefined") {
      const slot = symtab.get(node.name);
      if (slot == null) return null;
      const constant = ctx.rawConstantBySlot.get(slot);
      return constant !== undefined ? { kind: "imm", value: constant } : { kind: "slot", slot };
    }
    return null;
  }

  const RAW_SIMPLE_OPS = new Set(["add", "sub", "mul", "band", "bor", "bxor", "shl", "shr", "ushr"]);

  /**
   * A raw expression whose evaluation takes at most two temps, allocated and
   * released LIFO, and nothing else (no call, stack, var reg or division): leaves
   * and left-deep arithmetic with a leaf on the right (`i * 2`, `length + 2`).
   * A register held across it is never recycled, even in ARMv7's pool of four.
   */
  function isRawSimple(node: IRNode, symtab: Symtab): boolean {
    if (rawLeafOperand(node, symtab) !== null) return true;
    return node.kind === "Binary" && RAW_SIMPLE_OPS.has(node.op) && rawLeafOperand(node.right, symtab) !== null &&
      isRawSimple(node.left, symtab);
  }

  /**
   * Both operands of a raw binary in registers (`a` op `r`, result in `dest`;
   * `release` frees everything but `dest`). With a leaf on the right, the left
   * side is evaluated into a temp that is also `dest`, and the leaf is loaded into
   * the next one: nothing is live across an evaluation, and the two temps are
   * released LIFO. A shift (or a multiply by a power of two) by a constant is
   * applied in place (`immediateDone`).
   *
   * Otherwise the pool discipline of 4 registers applies: the left side goes to
   * the stack, the right one is evaluated and STABILIZED in a var reg
   * (callee-saved, outside the pool) before asking for any temp — or `dest`/`a`
   * could receive a register that a child of `right` released out of order and
   * still uses. That is what the detector caught in the GC kernel itself (nested
   * `mem.readUsize(cb, OFF) + i * 8` expressions).
   */
  function emitRawLaneOperands(
    n: IRBinary,
    symtab: Symtab,
    emit: (n: IRNode, symtab: Symtab) => string,
  ): { dest: string; a: string; r: string; immediateDone: boolean; release(): void } {
    const op = n.op;
    // div/mod stay on the var-reg path: x86_64 divides through %rax/%rdx, and
    // the pool hands out %rax.
    const leaf = op === "div" || op === "mod" ? null : rawLeafOperand(n.right, symtab);
    if (leaf !== null) {
      const left = emit(n.left, symtab);
      if (leaf.kind === "imm") {
        const bits = ctx.asm.wordSize * 8;
        const value = leaf.value;
        // Only counts below the word width: there the immediate and the
        // register forms agree on every backend (ARMv7 register shifts do not wrap).
        if ((op === "shl" || op === "shr" || op === "ushr") && value >= 0 && value < bits) {
          if (value > 0) {
            if (op === "shl") ctx.asm.shlImm(left, left, value);
            else if (op === "shr") ctx.asm.shrImm(left, left, value);
            else ctx.asm.ushrImm(left, left, value);
          }
          return { dest: left, a: left, r: left, immediateDone: true, release() {} };
        }
        const power = value > 1 ? Math.log2(value) : 0;
        if (op === "mul" && Number.isInteger(power) && power >= 1 && power < bits) {
          ctx.asm.shlImm(left, left, power);
          return { dest: left, a: left, r: left, immediateDone: true, release() {} };
        }
      }
      const right = ctx.asm.temp();
      if (leaf.kind === "imm") ctx.asm.movImm(right, leaf.value);
      else loadSlot(ctx, right, leaf.slot);
      return { dest: left, a: left, r: right, immediateDone: false, release() { ctx.asm.releaseTemp(right); } };
    }
    if (op !== "div" && op !== "mod" && isRawSimple(n.right, symtab)) {
      const left = emit(n.left, symtab);
      const right = emit(n.right, symtab);
      return { dest: left, a: left, r: right, immediateDone: false, release() { ctx.asm.releaseTemp(right); } };
    }
    const l = emit(n.left, symtab);
    ctx.asm.push(l);
    ctx.asm.releaseTemp(l);
    const rTmp = emit(n.right, symtab);
    const r = ctx.asm.allocVarReg();
    ctx.asm.mov(r, rTmp);
    ctx.asm.releaseTemp(rTmp);
    const dest = ctx.asm.temp();
    const a = dest === r ? ctx.asm.temp() : dest;
    ctx.asm.pop(a);
    return {
      dest, a, r, immediateDone: false,
      release() {
        if (a !== dest) ctx.asm.releaseTemp(a);
        ctx.asm.releaseTemp(r);
      },
    };
  }

  function emitRawLaneOp(n: IRBinary, dest: string, a: string, r: string): void {
    const op = n.op;
    switch (op) {
      case "add": ctx.asm.add(dest, a, r); break;
      case "sub": ctx.asm.sub(dest, a, r); break;
      case "mul": ctx.asm.mul(dest, a, r); break;
      case "div": ctx.asm.div(dest, a, r); break;
      case "mod": ctx.asm.mod(dest, a, r); break;
      case "band": ctx.asm.and(dest, a, r); break;
      case "bor": ctx.asm.or(dest, a, r); break;
      case "bxor": ctx.asm.xor(dest, a, r); break;
      case "shl": ctx.asm.shl(dest, a, r); break;
      case "shr": ctx.asm.shr(dest, a, r); break;
      case "ushr": ctx.asm.ushr(dest, a, r); break;
      case "eq":
      case "strictEq":
      case "ne":
      case "strictNe":
        ctx.asm.cmp(dest, a, r, op);
        break;
      case "lt":
      case "le":
      case "gt":
      case "ge":
        ctx.asm.cmp(dest, a, r, rawCompare(n));
        break;
      default:
        throw new Error(
          `[emit] lane raw: operador '${String(op)}' nao e suportado em modulo "use raw" (${rawLaneLoc(n.loc)})`,
        );
    }
  }

  // `i32`/`isize` provados pelo lowering usam ordem com sinal, inclusive
  // depois de decrementar 0 para -1. Palavras raw legadas e ponteiros
  // continuam unsigned: enderecos ARM32 acima de 2^31 nao sao negativos.
  function rawCompare(n: IRBinary): keyof typeof RAW_BRANCH_INVERSE {
    switch (n.op) {
      case "lt": return n.rawCompareSigned ? "lt" : "ult";
      case "le": return n.rawCompareSigned ? "le" : "ule";
      case "gt": return n.rawCompareSigned ? "gt" : "ugt";
      case "ge": return n.rawCompareSigned ? "ge" : "uge";
      case "eq": case "strictEq": return "eq";
      case "ne": case "strictNe": return "ne";
      default: throw new Error(`[emit] lane raw: '${n.op}' nao e comparacao`);
    }
  }

  const RAW_BRANCH_INVERSE = {
    eq: "ne", ne: "eq", lt: "ge", ge: "lt", le: "gt", gt: "le", ult: "uge", uge: "ult", ule: "ugt", ugt: "ule",
  };

  /**
   * A raw-lane comparison used as a condition compares and branches when false,
   * instead of materializing a flag and testing it. False when `condition` is
   * not a comparison, so the caller takes the generic path.
   */
  function emitRawBranchUnless(condition: IRNode, symtab: Symtab, falseLabel: string): boolean {
    if (!ctx.rawLaneActive || condition.kind !== "Binary") return false;
    if (!["eq", "strictEq", "ne", "strictNe", "lt", "le", "gt", "ge"].includes(condition.op)) return false;
    const comparison = rawCompare(condition);
    if (comparison === "eq" || comparison === "ne") {
      const right = rawLeafOperand(condition.right, symtab);
      if (right?.kind === "imm" && right.value === 0) {
        const value = emitExpr(condition.left, symtab);
        if (comparison === "eq") ctx.asm.jumpIfNonZero(value, falseLabel);
        else ctx.asm.jumpIfZero(value, falseLabel, "conditional");
        ctx.asm.releaseTemp(value);
        return true;
      }
    }
    const operands = emitRawLaneOperands(condition, symtab, emitExpr);
    ctx.asm.branchCmp(operands.a, operands.r, RAW_BRANCH_INVERSE[comparison], falseLabel);
    operands.release();
    ctx.asm.releaseTemp(operands.dest);
    return true;
  }

  function emitRuntimeValueCall(symbol: string, args: readonly string[]): string {
    const volatileTemps = ctx.asm.callerSavedTempRegs();
    for (const reg of volatileTemps) {
      ctx.asm.push(reg);
    }
    for (const arg of args) {
      ctx.asm.push(arg);
    }
    for (let i = args.length - 1; i >= 0; i--) {
      if (i < ctx.asm.argRegCount) {
        ctx.asm.pop(ctx.asm.arg(i));
      } else {
        const discard = ctx.asm.temp();
        ctx.asm.pop(discard);
        ctx.asm.releaseTemp(discard);
      }
    }
    ctx.asm.call(symbol);
    for (let i = volatileTemps.length - 1; i >= 0; i--) {
      ctx.asm.pop(volatileTemps[i]!);
    }
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function emitRuntimeNumberMathCall(symbol: string, args: readonly string[]): string {
    const result = emitRuntimeValueCall(symbol, args);
    // Onde os helpers ja normalizam (armv7), a segunda chamada e passthrough puro:
    // pula-la evita segurar `result` e `normalized` ao mesmo tempo, que num pool de
    // 4 temps custava um registrador vivo entregue duas vezes.
    if (ctx.asm.numberHelpersNormalizeInPlace) return result;
    const normalized = emitRuntimeValueCall("ntsc_number_normalize_int_runtime", [result]);
    ctx.asm.releaseTemp(result);
    return normalized;
  }

  function emitDirectHelperFunctionCall(symbol: string, args: readonly string[]): string {
    const argSlots = prepareCallArgumentRegSlots(args);
    emitPreparedTsCall(argSlots, () => ctx.asm.emitNullValue(ctx.asm.arg(0)), () => ctx.asm.call(symbol));
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function knownFunctionParamCount(functionName: string): number {
    return declaredFunctionParamCount(ctx.functionDecls, functionName);
  }

  function prepareCallArgumentRegSlots(args: readonly string[]): string[] {
    const slots: string[] = [];
    for (const arg of args) {
      const slot = allocFrameSlot(ctx);
      storeSlot(ctx, slot, arg);
      slots.push(slot);
    }
    return slots;
  }

  function prepareCallArgumentSlots(
    args: readonly IRNode[],
    symtab: Symtab,
    minimumArgCount: number,
  ): string[] {
    const count = Math.max(args.length, minimumArgCount);
    const slots: string[] = [];
    for (let index = 0; index < count; index++) {
      const slot = allocFrameSlot(ctx);
      const valueReg = index < args.length
        ? ctx.emitExpr(args[index]!, symtab)
        : ctx.asm.temp();
      if (index >= args.length) {
        ctx.asm.emitUndefinedValue(valueReg);
      }
      storeSlot(ctx, slot, valueReg);
      ctx.asm.releaseTemp(valueReg);
      slots.push(slot);
    }
    return slots;
  }

  /**
   * `value instanceof C`. A built-in error constructor matches a native error
   * created by it (header flags) or an instance of a class extending it; `Array`,
   * `Function` and `Object` test the heap kind; any other right side is a class:
   * the instance's `__class`, then each `__extends`, until it is `C`.
   */
  function emitInstanceOf(left: IRNode, right: IRNode, symtab: Symtab): string {
    const id = ctx.ifLabelCounter++;
    const L = (suffix: string): string => `.L_instanceof_${id}_${suffix}`;
    const valueSlot = allocFrameSlot(ctx);
    const resultSlot = allocFrameSlot(ctx);
    const valueReg = emitExpr(left, symtab);
    storeSlot(ctx, valueSlot, valueReg);
    ctx.asm.releaseTemp(valueReg);
    const builtin = right.kind === "Identifier" && !symtab.get(right.name) ? right.name : null;
    let kindChecks = 0;
    const storeResult = (truth: 0 | 1): void => {
      const reg = ctx.asm.temp();
      ctx.asm.movImm(reg, truth);
      ctx.asm.boxBoolValue(reg, reg);
      storeSlot(ctx, resultSlot, reg);
      ctx.asm.releaseTemp(reg);
    };
    // Jumps to `target` unless the value is a heap reference of one of `kinds`.
    const requireKind = (kinds: readonly HeapKind[], target: string): void => {
      const value = ctx.asm.temp();
      loadSlot(ctx, value, valueSlot);
      const flag = ctx.asm.temp();
      ctx.asm.isRefValue(flag, value);
      ctx.asm.jumpIfZero(flag, target);
      const kindReg = ctx.asm.temp();
      ctx.asm.loadHeapKind(kindReg, value);
      const expected = ctx.asm.temp();
      const matched = L(`kind_ok_${kindChecks++}`);
      for (const kind of kinds) {
        ctx.asm.movImm(expected, kind);
        ctx.asm.cmp(flag, kindReg, expected, "strictEq");
        ctx.asm.jumpIfNonZero(flag, matched);
      }
      ctx.asm.jump(target);
      ctx.asm.emitLabel(matched);
      ctx.asm.releaseTemp(expected);
      ctx.asm.releaseTemp(kindReg);
      ctx.asm.releaseTemp(flag);
      ctx.asm.releaseTemp(value);
    };
    const readSlotProperty = (slot: string, key: string): string => {
      const object = ctx.asm.temp();
      loadSlot(ctx, object, slot);
      const read = emitPropertyRead(ctx, null, { kind: "Identifier", name: "__ntsc_instanceof_object" }, key, symtab, { objectReg: object });
      ctx.asm.releaseTemp(object);
      return read;
    };
    // The class chain of a class instance, against the class object in `klassSlot`.
    const emitClassChain = (klassSlot: string): void => {
      requireKind([HeapKind.Object, HeapKind.Error], L("false"));
      const currentSlot = allocFrameSlot(ctx);
      const first = readSlotProperty(valueSlot, "__class");
      storeSlot(ctx, currentSlot, first);
      ctx.asm.releaseTemp(first);
      ctx.asm.emitLabel(L("chain"));
      const current = ctx.asm.temp();
      loadSlot(ctx, current, currentSlot);
      const klass = ctx.asm.temp();
      loadSlot(ctx, klass, klassSlot);
      const same = ctx.asm.temp();
      ctx.asm.cmp(same, current, klass, "strictEq");
      ctx.asm.jumpIfNonZero(same, L("true"));
      ctx.asm.isRefValue(same, current);
      ctx.asm.jumpIfZero(same, L("false"));
      ctx.asm.releaseTemp(same);
      ctx.asm.releaseTemp(klass);
      ctx.asm.releaseTemp(current);
      const next = readSlotProperty(currentSlot, "__extends");
      storeSlot(ctx, currentSlot, next);
      ctx.asm.releaseTemp(next);
      ctx.asm.jump(L("chain"));
    };
    storeResult(0);
    if (builtin !== null && builtinErrorIndex(builtin) >= 0) {
      const base = builtinErrorBaseClass(builtin);
      const baseSlot = symtab.get(base);
      requireKind([HeapKind.Error], baseSlot ? L("prelude") : L("false"));
      if (builtin !== "Error") {
        const value = ctx.asm.temp();
        loadSlot(ctx, value, valueSlot);
        const flags = ctx.asm.temp();
        ctx.asm.loadHeapSlot(flags, value, ERROR_BUILTIN_SLOT);
        const expected = ctx.asm.temp();
        ctx.asm.movImm(expected, builtinErrorIndex(builtin));
        ctx.asm.boxIntValue(expected, expected);
        ctx.asm.cmp(flags, flags, expected, "strictEq");
        ctx.asm.jumpIfNonZero(flags, L("true"));
        ctx.asm.releaseTemp(expected);
        ctx.asm.releaseTemp(flags);
        ctx.asm.releaseTemp(value);
        ctx.asm.jump(baseSlot ? L("prelude") : L("false"));
      } else {
        ctx.asm.jump(L("true"));
      }
      ctx.asm.emitLabel(L("prelude"));
      if (baseSlot) {
        // A class extending the built-in derives from its prelude base class.
        const klassSlot = allocFrameSlot(ctx);
        const klass = emitExpr({ kind: "Identifier", name: base }, symtab);
        storeSlot(ctx, klassSlot, klass);
        ctx.asm.releaseTemp(klass);
        emitClassChain(klassSlot);
      }
    } else if (builtin === "Array") {
      requireKind([HeapKind.Array], L("false"));
      ctx.asm.jump(L("true"));
    } else if (builtin === "Function") {
      requireKind([HeapKind.Function], L("false"));
      ctx.asm.jump(L("true"));
    } else if (builtin === "Object") {
      requireKind([HeapKind.Object, HeapKind.Array, HeapKind.Function, HeapKind.Error, HeapKind.AsyncFrame], L("false"));
      ctx.asm.jump(L("true"));
    } else {
      const klassSlot = allocFrameSlot(ctx);
      const klass = emitExpr(right, symtab);
      storeSlot(ctx, klassSlot, klass);
      ctx.asm.releaseTemp(klass);
      emitClassChain(klassSlot);
    }
    ctx.asm.jump(L("false"));
    ctx.asm.emitLabel(L("true"));
    storeResult(1);
    ctx.asm.emitLabel(L("false"));
    const out = ctx.asm.temp();
    loadSlot(ctx, out, resultSlot);
    return out;
  }

  /** Evaluates the explicit `this` of `fn.call(t, ...)` (`args[0]`) into a frame slot (null when absent). */
  function emitCallThisValue(n: Extract<IRNode, { kind: "Call" }>, symtab: Symtab): string | null {
    if (!n.explicitThis) return null;
    const value = emitExpr(n.args[0]!, symtab);
    const slot = allocFrameSlot(ctx);
    storeSlot(ctx, slot, value);
    ctx.asm.releaseTemp(value);
    return slot;
  }

  /** `__ntsc_call_this()`: the `this` the prologue kept (only in a `bindsThis` function). */
  function emitCallThisIntrinsic(): string {
    const offset = ctx.activeFrame?.paramOffsets.get(CALL_INFO_THIS_SLOT);
    if (offset === undefined) throw new Error("[emit] __ntsc_call_this fora de uma função que guarda o this");
    const out = ctx.asm.temp();
    ctx.asm.loadFromReg(out, ctx.asm.frameReg, -offset);
    return out;
  }

  /** `__ntsc_call_argc()`: the argument count of the call (rest prologue only). */
  function emitCallArgcIntrinsic(): string {
    const offset = ctx.activeFrame?.paramOffsets.get(CALL_INFO_ARGC_SLOT);
    if (offset === undefined) throw new Error("[emit] __ntsc_call_argc fora de uma função com parâmetro rest");
    const out = ctx.asm.temp();
    ctx.asm.loadFromReg(out, ctx.asm.frameReg, -offset);
    return out;
  }

  /** `__ntsc_call_stack_arg(i)`: incoming stack argument `i` (an integer Value). */
  function emitCallStackArgIntrinsic(indexNode: IRNode, symtab: Symtab): string {
    const indexValue = emitExpr(indexNode, symtab);
    const out = emitUnboxedInt(indexValue, []);
    ctx.asm.loadIncomingStackArgDyn(out, out);
    ctx.asm.releaseTemp(indexValue);
    return out;
  }

  /**
   * `this` and argument count for a callee that reads them: `thisSlot` holds the
   * receiver (undefined when null) and `argc` is the number of arguments written.
   */
  interface CallInfo {
    thisSlot: string | null;
    argc: number;
  }

  /** Reserve and fill the call-info block; sp is still at it, before the outgoing arguments. */
  function emitCallInfoBlock(info: CallInfo): void {
    ctx.asm.reserveCallInfo();
    const word = ctx.asm.temp();
    if (info.thisSlot !== null) loadSlot(ctx, word, info.thisSlot);
    else ctx.asm.emitUndefinedValue(word);
    ctx.asm.storeCallInfo(0, word);
    ctx.asm.movImm(word, info.argc);
    ctx.asm.boxIntValue(word, word);
    ctx.asm.storeCallInfo(1, word);
    ctx.asm.releaseTemp(word);
  }

  function emitPreparedTsCall(
    argSlots: readonly (string | null)[],
    emitEnv: () => void,
    emitCall: () => void,
    unknownCalleeArity = false,
    callInfo?: CallInfo,
    fpArgCount = 0,
  ): void {
    // Convencao FP (f64-abi.ts): o j-esimo argumento FP esta empilhado em 16 * (fpArgCount - 1 - j) bytes de `sp`
    // e vai em d{j}. So registradores FP: nada abaixo mexe neles ate o `call`.
    for (let j = 0; j < fpArgCount; j++) {
      ctx.asm.loadFloatArg(j, ctx.asm.stackReg, 16 * (fpArgCount - 1 - j), 64);
    }
    if (callInfo) emitCallInfoBlock(callInfo);
    const regLimit = ctx.asm.argRegCount - 1;
    // A closure can refer to any declared TS function. Its arity is not known
    // at this call site, so omitted arguments must be materialized through the
    // largest declared parameter index, including positions passed on the stack.
    const minimumArgCount = unknownCalleeArity
      ? largestParamCount(ctx.functionDecls)
      : 0;
    const stackSlotCount = Math.max(0, Math.max(argSlots.length, minimumArgCount) - regLimit);
    ctx.asm.reserveOutgoingStackArgs(stackSlotCount);
    for (let index = 0; index < argSlots.length; index++) {
      const argSlot = argSlots[index];
      if (argSlot === null || argSlot === undefined) continue;
      const valueReg = ctx.asm.temp();
      loadSlot(ctx, valueReg, argSlot);
      if (index < regLimit) {
        const destReg = ctx.asm.arg(index + 1);
        if (destReg !== valueReg) ctx.asm.mov(destReg, valueReg);
      } else {
        ctx.asm.storeOutgoingStackArg(index - regLimit, valueReg);
      }
      ctx.asm.releaseTemp(valueReg);
    }
    // Closure/valor chamado: a aridade do alvo nao e conhecida aqui, entao quem
    // chama so preenchia os argumentos ESCRITOS e o alvo lia o que sobrou nos
    // registradores de argumento — `f(1)` numa `(x, y) => ...` via `y` como lixo
    // (0, NaN), nunca `undefined`, e parametro com valor padrao nunca disparava.
    // Preenche registradores e slots de pilha omitidos com `undefined`, pois o
    // callee le ambos ao entrar, antes de aplicar parametros com valor padrao.
    if (unknownCalleeArity) {
      for (let index = argSlots.length; index < regLimit; index++) ctx.asm.emitUndefinedValue(ctx.asm.arg(index + 1));
      const onStack = Math.max(argSlots.length, regLimit);
      if (onStack < minimumArgCount) {
        const undefinedReg = ctx.asm.temp();
        ctx.asm.emitUndefinedValue(undefinedReg);
        for (let index = onStack; index < minimumArgCount; index++) ctx.asm.storeOutgoingStackArg(index - regLimit, undefinedReg);
        ctx.asm.releaseTemp(undefinedReg);
      }
    }
    if (callInfo) ctx.asm.bindCallInfo(stackSlotCount);
    emitEnv();
    emitCall();
    ctx.asm.releaseOutgoingStackArgs(stackSlotCount);
    if (callInfo) ctx.asm.releaseCallInfo();
    // O retorno (d0 ou returnReg) segue intacto: soltar a area dos argumentos FP so move o sp.
    if (fpArgCount > 0) ctx.asm.releaseOutgoingStackArgs(2 * fpArgCount);
  }

  function emitBuiltinCall(helper: IRIdentifier, argSlots: readonly (string | null)[]): void {
    emitPreparedTsCall(argSlots, () => ctx.asm.emitNullValue(ctx.asm.arg(0)), () => ctx.asm.call(ctx.programSymbol(helper.name)));
  }

  /** Goes to `label` when the value of the slot is none of those that `test` knows. */
  function emitUnlessBuiltin(test: IRIdentifier, receiverSlot: string, label: string, symtab: Symtab): void {
    emitBuiltinCall(test, [receiverSlot]);
    const answer = ctx.asm.temp();
    if (answer !== ctx.asm.returnReg) ctx.asm.mov(answer, ctx.asm.returnReg);
    const isOne = emitTruthyFlag(ctx, { kind: "Unary", op: "not", operand: test }, symtab, answer);
    ctx.asm.jumpIfZero(isOne, label);
    if (isOne !== answer) ctx.asm.releaseTemp(isOne);
    ctx.asm.releaseTemp(answer);
  }

  /** O callee mantem `shape hints` por posicao de parametro: todo chamador direto registra os seus (`param-callers.ts`). */
  function registerDirectCallHints(call: IRNode, calleeName: string, callArgs: readonly IRNode[], symtab: Symtab): void {
    const { waiting, unshaped } = ctx.paramCallers;
    waiting.get(calleeName)?.delete(call);
    const valueTypeHints = ctx.functionParamValueTypeHints.get(calleeName) ??
      new Map<number, "fractional-number">();
    for (let i = 0; i < callArgs.length; i++) {
      const arg = callArgs[i]!;
      const shapeHint = getShapeHintForNode(ctx, arg, symtab);
      if (shapeHint) {
        registerFunctionParamShapeHint(calleeName, i, shapeHint);
      } else if (!hasNoFields(arg)) {
        const without = unshaped.get(calleeName);
        if (without === undefined) unshaped.set(calleeName, new Set([i]));
        else without.add(i);
      }
      if (ctx.inferVarType(arg) === "fractional-number") {
        valueTypeHints.set(i, "fractional-number");
      }
    }
    if (valueTypeHints.size > 0) {
      ctx.functionParamValueTypeHints.set(calleeName, valueTypeHints);
    }
  }

  /**
   * Chamada direta a uma funcao da convencao FP: argumentos FP em d{k} (avaliados pela lane, sem box, e
   * empilhados ate o ultimo argumento estar pronto), os demais em Value como sempre; o retorno FP fica em d0.
   */
  function emitDirectF64Call(n: Extract<IRNode, { kind: "Call" }>, symtab: Symtab): void {
    if (n.callee.kind !== "Identifier") throw new Error("[emit] chamada FP sem callee direto");
    const calleeName = n.callee.name;
    const abi = ctx.f64Abi.get(calleeName);
    if (abi === undefined) throw new Error(`[emit] '${calleeName}' nao usa a convencao FP`);
    registerDirectCallHints(n, calleeName, n.args, symtab);
    const slots: Array<string | null> = [];
    let fpCount = 0;
    for (let index = 0; index < n.args.length; index++) {
      const arg = n.args[index];
      if (arg === undefined) continue;
      if (abi.fpParams.includes(index)) {
        emitExprToD0(ctx, arg, symtab);
        ctx.asm.f64Push();
        fpCount++;
        slots.push(null);
        continue;
      }
      const slot = allocFrameSlot(ctx);
      const valueReg = emitExpr(arg, symtab);
      storeSlot(ctx, slot, valueReg);
      ctx.asm.releaseTemp(valueReg);
      slots.push(slot);
    }
    emitPreparedTsCall(
      slots,
      () => ctx.asm.emitNullValue(ctx.asm.arg(0)),
      () => ctx.asm.call(ctx.functionSymbol(calleeName)),
      false,
      undefined,
      fpCount,
    );
  }

  /** `__ntsc_f64_slot(id)` em contexto Value (box) e `__ntsc_f64_set(id, v)` (grava o slot; valor undefined). */
  function emitF64SlotIntrinsic(n: Extract<IRNode, { kind: "Call" }>, symtab: Symtab): string {
    const idNode = n.args[0];
    const id = idNode !== undefined && idNode.kind === "Literal" ? idNode.value : null;
    const offset = id === null ? undefined : ctx.f64SlotOffsets.get(id);
    if (id === null || offset === undefined) {
      throw new Error(`[emit] slot FP invalido em ${ctx.currentFunctionName ?? "(main)"}`);
    }
    if (n.callee.kind === "Identifier" && n.callee.name === F64_SLOT_INTRINSIC) {
      if (process.env.NTSC_F64_ABI_DEBUG !== undefined) process.stderr.write(`SLOTBOX ${ctx.currentFunctionName ?? "(main)"} ${id}\n`);
      emitFrameF64Load(ctx, offset);
      return emitBoxD0(ctx);
    }
    const value = n.args[1];
    if (value === undefined) throw new Error("[emit] __ntsc_f64_set sem valor");
    emitExprToD0(ctx, value, symtab);
    emitFrameF64Store(ctx, offset);
    const out = ctx.asm.temp();
    ctx.asm.emitUndefinedValue(out);
    return out;
  }

  function emitBoxedIntFromRaw(rawReg: string): string {
    const out = ctx.asm.temp();
    ctx.asm.mov(out, rawReg);
    ctx.asm.boxIntValue(out, out);
    return out;
  }

  /** The bytes a string holds, unboxed: the bound of every scan of its data. */
  function emitStringByteLengthRaw(valueReg: string, avoid: readonly string[] = []): string {
    const length = allocTempReg([valueReg, ...avoid]);
    ctx.asm.loadHeapSize(length.reg, valueReg);
    releaseSkippedTemps(length.extras);
    return length.reg;
  }

  function emitNativeStringLength(args: readonly IRNode[], symtab: Symtab): string {
    const valueReg = ctx.emitExpr(args[0]!, symtab);
    const out = ctx.asm.temp();
    ctx.asm.loadStringLength(out, valueReg);
    ctx.asm.releaseTemp(valueReg);
    return out;
  }

  /** Goes to `label` when the word is a tagged integer: only those have the lowest bit on. */
  function jumpIfInteger(value: string, flag: string, label: string): void {
    if (ctx.asm.wordSize === 8) {
      ctx.asm.jumpIfBits(value, 1, true, label);
      return;
    }
    ctx.asm.isIntValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, label);
  }

  /** Byte/code-unit indices accept integral Number Values, without truncating fractions. */
  function emitStringIntegerIndexGuard(
    index: string,
    flag: string,
    integerLabel: string,
    symtab: Symtab,
  ): void {
    jumpIfInteger(index, flag, integerLabel);
    ctx.runtimeNumberHelpersUsed = true;
    const normalized = emitRuntimeValueCall("ntsc_number_normalize_int_runtime", [index]);
    ctx.asm.mov(index, normalized);
    ctx.asm.releaseTemp(normalized);
    ctx.asm.isIntValue(flag, index);
    ctx.asm.jumpIfNonZero(flag, integerLabel);
    // Normalize deliberately preserves -0 as a Number. Numeric equality proves
    // it denotes integer zero without inspecting a Number object's pointer/bits.
    const zero = ctx.asm.temp();
    ctx.asm.movImm(zero, 0);
    ctx.asm.boxIntValue(zero, zero);
    const comparison = emitRuntimeValueCall("ntsc_value_strict_eq_runtime", [index, zero]);
    ctx.asm.mov(flag, comparison);
    ctx.asm.releaseTemp(comparison);
    ctx.asm.releaseTemp(zero);
    const truthy = emitTruthyFlag(ctx, { kind: "Identifier", name: "__string_index_zero" }, symtab, flag);
    const id = ctx.ifLabelCounter++;
    const zeroLabel = `.L_string_index_zero_${id}`;
    const invalidLabel = `.L_string_index_invalid_${id}`;
    ctx.asm.jumpIfNonZero(truthy, zeroLabel);
    ctx.asm.releaseTemp(truthy);
    ctx.asm.jump(invalidLabel);
    ctx.asm.emitLabel(zeroLabel);
    ctx.asm.movImm(index, 0);
    ctx.asm.boxIntValue(index, index);
    ctx.asm.jump(integerLabel);
    ctx.asm.emitLabel(invalidLabel);
  }

  function emitNativeStringByteLength(args: readonly IRNode[], symtab: Symtab): string {
    const valueReg = ctx.emitExpr(args[0]!, symtab);
    const out = ctx.asm.temp();
    ctx.asm.loadHeapSize(out, valueReg);
    ctx.asm.boxIntValue(out, out);
    ctx.asm.releaseTemp(valueReg);
    return out;
  }

  // DJB2 modulo 2^30. Only the low 30 bits affect the result, so word
  // overflow is harmless and the reduction can wait until the final byte.
  function emitNativeStringHashBytes(args: readonly IRNode[], symtab: Symtab): string {
    const text = args[0];
    if (text === undefined) throw new Error("[emit] missing string for byte hash");
    const input = ctx.emitExpr(text, symtab);
    const hash = ctx.asm.allocVarReg();
    ctx.asm.mov(hash, input);
    ctx.asm.releaseTemp(input);
    const cursor = allocTempReg([hash]);
    const end = allocTempReg([hash, cursor.reg]);
    ctx.asm.loadHeapSize(end.reg, hash);
    ctx.asm.loadStringDataPtr(cursor.reg, hash);
    const scratch = allocTempReg([hash, cursor.reg, end.reg]);
    const label = `.L_hash_bytes_${ctx.ifLabelCounter++}`;
    ctx.asm.add(end.reg, end.reg, cursor.reg);
    ctx.asm.movImm(hash, 5381);
    ctx.asm.branchCmp(cursor.reg, end.reg, "strictEq", label + "_done");
    ctx.asm.emitLabel(label + "_loop");
    ctx.asm.shlImm(scratch.reg, hash, 5);
    ctx.asm.add(hash, hash, scratch.reg);
    ctx.asm.loadFromRegSized(scratch.reg, cursor.reg, 0, 1, false);
    ctx.asm.add(hash, hash, scratch.reg);
    ctx.asm.addImm(cursor.reg, cursor.reg, 1);
    ctx.asm.branchCmp(cursor.reg, end.reg, "strictNe", label + "_loop");
    ctx.asm.emitLabel(label + "_done");
    ctx.asm.andImm(hash, hash, 0x3fffffff);
    ctx.asm.releaseTemp(scratch.reg);
    releaseSkippedTemps(scratch.extras);
    ctx.asm.releaseTemp(end.reg);
    releaseSkippedTemps(end.extras);
    ctx.asm.releaseTemp(cursor.reg);
    releaseSkippedTemps(cursor.extras);
    if (ctx.asm.wordSize === 4) ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.boxWordValue(hash, hash);
    return hash;
  }

  // Byte-indexed access into the string's UTF-8 data buffer, bounds-checked
  // against the BYTE length (heap size slot) — unlike charCodeAt, whose bound
  // is the UTF-16 length, so the trailing bytes of non-ASCII text stay
  // reachable. Out-of-range or non-int index returns NaN (charCodeAt parity).
  function emitNativeStringByteAt(args: readonly IRNode[], symtab: Symtab): string {
    // Keep the string in a callee-saved register through index evaluation and
    // Number normalization, with only index/flag temporaries for the byte load.
    // Bounds: uma comparacao UNSIGNED (indice negativo vira enorme) contra o
    // tamanho em BYTES (heap size) — semantica identica (NaN fora do range).
    const valueTmp = ctx.emitExpr(args[0]!, symtab);
    const valueReg = ctx.asm.allocVarReg();
    ctx.asm.mov(valueReg, valueTmp);
    ctx.asm.releaseTemp(valueTmp);
    const indexReg = ctx.emitExpr(args[1]!, symtab);
    const out = ctx.asm.allocVarReg();
    const callId = ctx.ifLabelCounter++;
    const L = (suffix: string) => `.L_native_string_byte_at_${callId}_${suffix}`;
    const flag = ctx.asm.temp();
    emitStringIntegerIndexGuard(indexReg, flag, L("index_int"), symtab);
    ctx.asm.emitNaNValue(out);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("index_int"));
    ctx.asm.unboxIntValue(indexReg, indexReg);
    ctx.asm.loadHeapSize(out, valueReg);
    ctx.asm.cmp(flag, indexReg, out, "ult");
    ctx.asm.jumpIfNonZero(flag, L("load"));
    ctx.asm.emitNaNValue(out);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("load"));
    ctx.asm.loadStringDataPtr(flag, valueReg);
    ctx.asm.add(flag, flag, indexReg);
    ctx.asm.loadFromRegSized(out, flag, 0, 1, false);
    ctx.asm.boxIntValue(out, out);

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(indexReg);
    ctx.asm.releaseTemp(valueReg);
    return out;
  }

  /** A string with a copy of `length` bytes at `address` (both integers, the address from mem.addr). */
  function emitNativeStringFromBytes(args: readonly IRNode[], symtab: Symtab): string {
    ctx.runtimeStrsliceUsed = true;
    const slots = prepareCallArgumentSlots(args, symtab, 2);
    // Each argument may be a tagged integer or a boxed number (an FFI isize).
    const normalize = (slot: string): void => {
      const id = ctx.ifLabelCounter++;
      const integerLabel = `.L_string_from_bytes_integer_${id}`;
      const doneLabel = `.L_string_from_bytes_done_${id}`;
      const input = ctx.asm.temp();
      const flag = ctx.asm.temp();
      loadSlot(ctx, input, slot);
      jumpIfInteger(input, flag, integerLabel);
      ctx.runtimeNumberHelpersUsed = true;
      const unsigned = ctx.asm.temp();
      ctx.asm.movImm(unsigned, 1);
      const raw = ctx.asm.wordSize === 4
        ? emitRuntimeValueCall("ntsc_value_to_u32_runtime", [input])
        : emitRuntimeValueCall("ntsc_value_to_safe_integer_runtime", [input, unsigned]);
      storeSlot(ctx, slot, raw);
      ctx.asm.releaseTemp(raw);
      ctx.asm.releaseTemp(unsigned);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(integerLabel);
      ctx.asm.unboxIntValue(input, input);
      storeSlot(ctx, slot, input);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.releaseTemp(flag);
      ctx.asm.releaseTemp(input);
    };
    normalize(slots[0]!);
    normalize(slots[1]!);
    const address = ctx.asm.temp();
    const length = ctx.asm.temp();
    loadSlot(ctx, address, slots[0]!);
    loadSlot(ctx, length, slots[1]!);
    const out = emitRuntimeValueCall("ntsc_string_from_bytes", [address, length]);
    ctx.asm.releaseTemp(length);
    ctx.asm.releaseTemp(address);
    return out;
  }

  /**
   * ntsc_string_seal: the same string with its units counted again, for text written in the room that from_bytes(0, length)
   * gave. ntsc_string_out: the text as it leaves the program, without halves of a surrogate pair.
   */
  function emitNativeStringPass(symbol: "ntsc_string_seal" | "ntsc_string_out", args: readonly IRNode[], symtab: Symtab): string {
    const value = emitExpr(args[0]!, symtab);
    if (ctx.asm.wordSize === 4) return value;
    ctx.runtimeStrsliceUsed = true;
    const out = emitRuntimeValueCall(symbol, [value]);
    ctx.asm.releaseTemp(value);
    return out;
  }

  /** The address of a string's bytes, as an integer for mem.* reads. */
  function emitNativeStringDataAddress(args: readonly IRNode[], symtab: Symtab): string {
    const value = emitExpr(args[0]!, symtab);
    const out = ctx.asm.temp();
    ctx.asm.loadStringDataPtr(out, value);
    ctx.asm.boxIntValue(out, out);
    ctx.asm.releaseTemp(value);
    return out;
  }

  function emitNativeStringSlice(args: readonly IRNode[], symtab: Symtab): string {
    // The primitive receives bounded 0 <= start <= end indices. String.slice's
    // TS API supplies ToIntegerOrInfinity and relative clamping first.
    ctx.runtimeStrsliceUsed = true;
    const slots = prepareCallArgumentSlots(args, symtab, 3);
    const normalizeIndex = (slot: string): void => {
      const id = ctx.ifLabelCounter++;
      const integerLabel = `.L_string_slice_integer_${id}`;
      const doneLabel = `.L_string_slice_index_done_${id}`;
      const input = ctx.asm.temp();
      const flag = ctx.asm.temp();
      loadSlot(ctx, input, slot);
      jumpIfInteger(input, flag, integerLabel);
      ctx.runtimeNumberHelpersUsed = true;
      // The heap bounds are uint32 on a 32-bit target; LP64 preserves exact
      // finite indices through its canonical safe-integer conversion.
      const unsigned = ctx.asm.temp();
      ctx.asm.movImm(unsigned, 1);
      const raw = ctx.asm.wordSize === 4
        ? emitRuntimeValueCall("ntsc_value_to_u32_runtime", [input])
        : emitRuntimeValueCall("ntsc_value_to_safe_integer_runtime", [input, unsigned]);
      storeSlot(ctx, slot, raw);
      ctx.asm.releaseTemp(raw);
      ctx.asm.releaseTemp(unsigned);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(integerLabel);
      ctx.asm.unboxIntValue(input, input);
      storeSlot(ctx, slot, input);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.releaseTemp(flag);
      ctx.asm.releaseTemp(input);
    };
    normalizeIndex(slots[1]!);
    normalizeIndex(slots[2]!);
    const value = ctx.asm.temp();
    const from = ctx.asm.temp();
    const length = ctx.asm.temp();
    loadSlot(ctx, value, slots[0]!);
    loadSlot(ctx, from, slots[1]!);
    loadSlot(ctx, length, slots[2]!);
    ctx.asm.sub(length, length, from);
    const out = emitRuntimeValueCall("ntsc_strslice", [value, from, length]);
    ctx.asm.releaseTemp(length);
    ctx.asm.releaseTemp(from);
    ctx.asm.releaseTemp(value);
    return out;
  }

  // Tabela estatica de strings de 1 byte: 256 slots; codigos 1..127 apontam
  // para objetos String estaticos (a mesma maquinaria dos literais, com dedupe),
  // 0 e 128..255 ficam nulos e caem no caminho de alocacao. charAt/fromCharCode
  // de ASCII passa a ser um load indexado — zero alocacao. O dominio de string
  // e byte UTF-8, entao 1..127 cobre todo texto ASCII; bytes >= 128 sao a
  // continuacao multi-byte, que quase nunca vira string de 1 caractere.
  function getOrCreateSingleByteTable(): string {
    if (ctx.staticSingleByteTableLabel) return ctx.staticSingleByteTableLabel;
    const label = ".L_ntsc_single_byte_table";
    const rows: string[] = [ctx.asm.dataSlotAlign(), `${label}:`];
    for (let code = 0; code < 256; code++) {
      if (code >= 1 && code <= 127) {
        const meta = getOrCreateStaticStringObject(ctx, String.fromCharCode(code));
        rows.push(ctx.asm.dataSlotPtr(meta.objectLabel));
      } else {
        rows.push(ctx.asm.dataSlotInt(0));
      }
    }
    ctx.asm.addCustomData(rows.join("\n"));
    ctx.staticSingleByteTableLabel = label;
    return label;
  }

  function emitNativeStringFromCodeUnit(
    args: readonly IRNode[],
    symtab: Symtab,
  ): string {
    const codeReg = ctx.emitExpr(args[0]!, symtab);
    const out = ctx.asm.allocVarReg();
    const callId = ctx.ifLabelCounter++;
    const L = (suffix: string) => `.L_native_string_from_code_unit_${callId}_${suffix}`;
    const isInt = ctx.asm.temp();
    ctx.asm.isIntValue(isInt, codeReg);
    ctx.asm.jumpIfNonZero(isInt, L("int"));
    const empty = emitConstString("");
    ctx.asm.mov(out, empty);
    ctx.asm.releaseTemp(empty);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("int"));
    const rawCode = emitUnboxedInt(codeReg, [isInt, out]);
    const rawCodeStable = ctx.asm.allocVarReg();
    ctx.asm.mov(rawCodeStable, rawCode);
    const zero = ctx.asm.temp();
    const max = ctx.asm.temp();
    const geZero = ctx.asm.temp();
    const leMax = ctx.asm.temp();
    ctx.asm.movImm(zero, 0);
    ctx.asm.movImm(max, 255);
    ctx.asm.cmp(geZero, rawCodeStable, zero, "ge");
    ctx.asm.cmp(leMax, rawCodeStable, max, "le");
    ctx.asm.and(out, geZero, leMax);
    ctx.asm.jumpIfNonZero(out, L("alloc"));
    const emptyFallback = emitConstString("");
    ctx.asm.mov(out, emptyFallback);
    ctx.asm.releaseTemp(emptyFallback);
    ctx.asm.jump(L("release_raw"));

    ctx.asm.emitLabel(L("alloc"));
    // Primeiro a tabela de internacao: slot nao-nulo (ASCII 1..127) e a string
    // pronta em .data — zero alocacao. Slot nulo cai no caminho de alocacao.
    const tblReg = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(tblReg, getOrCreateSingleByteTable());
    const idxReg = ctx.asm.temp();
    ctx.asm.shlImm(idxReg, rawCodeStable, 3);
    ctx.asm.add(tblReg, tblReg, idxReg);
    ctx.asm.loadFieldSlot(out, tblReg, 0);
    ctx.asm.releaseTemp(idxReg);
    ctx.asm.releaseTemp(tblReg);
    ctx.asm.jumpIfNonZero(out, L("release_raw"));
    // `storeFieldSlot` writes a full machine word; keep the scratch buffer
    // large enough to avoid corrupting adjacent heap state when materializing
    // a single code unit string.
    const one = ctx.asm.temp();
    const bufPtr = ctx.asm.temp();
    ctx.asm.allocRaw(bufPtr, 8);
    ctx.asm.storeFieldSlot(bufPtr, 0, rawCodeStable);
    // The raw allocator may clobber caller-saved temporaries (r11 on x86_64).
    // Materialize the byte count only after that call, before the string builder
    // saves it across its own heap allocation.
    ctx.asm.movImm(one, 1);
    const stringOut = ctx.asm.temp();
    ctx.asm.allocStringObjectFromPtrLen(stringOut, bufPtr, one);
    // What the byte weighs in UTF-16 units: NUL 1, a continuation byte 0, a first byte 1 and the first of four 2.
    const units = leMax;
    ctx.asm.movImm(max, 0);
    ctx.asm.cmp(units, rawCodeStable, max, "strictEq");
    ctx.asm.movImm(max, 0xc0);
    ctx.asm.cmp(geZero, rawCodeStable, max, "ge");
    ctx.asm.add(units, units, geZero);
    ctx.asm.movImm(max, 0xf0);
    ctx.asm.cmp(geZero, rawCodeStable, max, "ge");
    ctx.asm.add(units, units, geZero);
    ctx.asm.boxIntValue(units, units);
    ctx.asm.storeHeapSlot(stringOut, 0, units);
    ctx.asm.mov(out, stringOut);
    ctx.asm.releaseTemp(stringOut);
    ctx.asm.releaseTemp(one);
    ctx.asm.releaseTemp(bufPtr);

    ctx.asm.emitLabel(L("release_raw"));
    ctx.asm.releaseTemp(leMax);
    ctx.asm.releaseTemp(geZero);
    ctx.asm.releaseTemp(max);
    ctx.asm.releaseTemp(zero);
    ctx.asm.releaseTemp(rawCode);
    ctx.asm.releaseTemp(rawCodeStable);

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(isInt);
    ctx.asm.releaseTemp(codeReg);
    return out;
  }

  function emitNativeStringIndexOf(
    args: readonly IRNode[],
    symtab: Symtab,
    reverse: boolean,
  ): string {
    const valueReg = ctx.emitExpr(args[0]!, symtab);
    const searchReg = ctx.emitExpr(args[1]!, symtab);
    const positionReg = ctx.emitExpr(args[2]!, symtab);
    const out = ctx.asm.temp();
    const positionRaw = emitUnboxedInt(positionReg, [valueReg, searchReg, out]);
    const hayLenRaw = emitStringByteLengthRaw(valueReg, [searchReg, positionRaw, out]);
    const needleLenRaw = emitStringByteLengthRaw(searchReg, [valueReg, positionRaw, hayLenRaw, out]);
    const hayPtr = ctx.asm.temp();
    const needlePtr = ctx.asm.temp();
    ctx.asm.loadStringDataPtr(hayPtr, valueReg);
    ctx.asm.loadStringDataPtr(needlePtr, searchReg);

    const callId = ctx.ifLabelCounter++;
    const prefix = reverse
      ? `.L_native_string_last_index_of_${callId}_`
      : `.L_native_string_index_of_${callId}_`;
    const L = (suffix: string) => `${prefix}${suffix}`;
    const limitKeepLabel = `_ntsc_string_idx_limit_keep_${callId}`;
    const currentKeepLabel = `_ntsc_string_idx_current_keep_${callId}`;
    const hayPtrKeepLabel = `_ntsc_string_idx_hay_ptr_keep_${callId}`;
    const needlePtrKeepLabel = `_ntsc_string_idx_needle_ptr_keep_${callId}`;
    const needleLenKeepLabel = `_ntsc_string_idx_needle_len_keep_${callId}`;
    ctx.asm.addBss(limitKeepLabel, 8);
    ctx.asm.addBss(currentKeepLabel, 8);
    ctx.asm.addBss(hayPtrKeepLabel, 8);
    ctx.asm.addBss(needlePtrKeepLabel, 8);
    ctx.asm.addBss(needleLenKeepLabel, 8);
    const storeStable = (
      label: string,
      value: string,
      avoid: readonly string[] = [],
    ): void => {
      const ptrTemp = allocTempReg([value, ...avoid]);
      ctx.asm.loadGlobalAddress(ptrTemp.reg, label);
      ctx.asm.storeFieldSlot(ptrTemp.reg, 0, value);
      ctx.asm.releaseTemp(ptrTemp.reg);
      releaseSkippedTemps(ptrTemp.extras);
    };
    const loadStable = (
      dst: string,
      label: string,
      avoid: readonly string[] = [],
    ): void => {
      const ptrTemp = allocTempReg([dst, ...avoid]);
      ctx.asm.loadGlobalAddress(ptrTemp.reg, label);
      ctx.asm.loadFromReg(dst, ptrTemp.reg, 0);
      ctx.asm.releaseTemp(ptrTemp.reg);
      releaseSkippedTemps(ptrTemp.extras);
    };
    const zero = ctx.asm.temp();
    ctx.asm.movImm(zero, 0);
    const isEmptyNeedle = ctx.asm.temp();
    ctx.asm.cmp(isEmptyNeedle, needleLenRaw, zero, "strictEq");
    ctx.asm.jumpIfNonZero(isEmptyNeedle, L("empty"));

    const limitRaw = ctx.asm.temp();
    const hasRoom = ctx.asm.temp();
    ctx.asm.sub(limitRaw, hayLenRaw, needleLenRaw);
    ctx.asm.cmp(hasRoom, limitRaw, zero, "ge");
    ctx.asm.jumpIfNonZero(hasRoom, L("search"));
    const minusOne = ctx.asm.temp();
    ctx.asm.movImm(minusOne, -1);
    ctx.asm.mov(out, minusOne);
    ctx.asm.boxIntValue(out, out);
    ctx.asm.releaseTemp(minusOne);
    ctx.asm.jump(L("cleanup"));

    ctx.asm.emitLabel(L("empty"));
    if (out !== positionReg) ctx.asm.mov(out, positionReg);
    ctx.asm.jump(L("cleanup"));

    ctx.asm.emitLabel(L("search"));
    const current = ctx.asm.temp();
    if (reverse) {
      const posInRange = ctx.asm.temp();
      ctx.asm.cmp(posInRange, positionRaw, limitRaw, "le");
      ctx.asm.jumpIfNonZero(posInRange, L("use_position"));
      ctx.asm.mov(current, limitRaw);
      ctx.asm.releaseTemp(posInRange);
      ctx.asm.jump(L("loop_check"));
      ctx.asm.emitLabel(L("use_position"));
      ctx.asm.mov(current, positionRaw);
      ctx.asm.releaseTemp(posInRange);
    } else {
      ctx.asm.mov(current, positionRaw);
    }

    ctx.asm.emitLabel(L("loop_check"));
    const inRange = ctx.asm.temp();
    const reverseIsZero = reverse ? ctx.asm.temp() : null;
    if (reverse) {
      ctx.asm.cmp(inRange, current, zero, "ge");
    } else {
      ctx.asm.cmp(inRange, current, limitRaw, "le");
    }
    ctx.asm.jumpIfNonZero(inRange, L("candidate"));
    const miss = ctx.asm.temp();
    ctx.asm.movImm(miss, -1);
    ctx.asm.mov(out, miss);
    ctx.asm.boxIntValue(out, out);
    ctx.asm.releaseTemp(miss);
    ctx.asm.jump(L("release_loop"));

    ctx.asm.emitLabel(L("candidate"));
    const candidatePtrTemp = allocTempReg([
      limitRaw,
      current,
      hayPtr,
      needlePtr,
      needleLenRaw,
    ]);
    const candidatePtr = candidatePtrTemp.reg;
    ctx.asm.add(candidatePtr, hayPtr, current);
    const stableAvoid = [limitRaw, current, hayPtr, needlePtr, needleLenRaw, candidatePtr];
    storeStable(limitKeepLabel, limitRaw, stableAvoid);
    storeStable(currentKeepLabel, current, stableAvoid);
    storeStable(hayPtrKeepLabel, hayPtr, stableAvoid);
    storeStable(needlePtrKeepLabel, needlePtr, stableAvoid);
    storeStable(needleLenKeepLabel, needleLenRaw, stableAvoid);
    ctx.asm.mov(ctx.asm.arg(0), candidatePtr);
    ctx.asm.mov(ctx.asm.arg(1), needlePtr);
    ctx.asm.mov(ctx.asm.arg(2), needleLenRaw);
    ctx.asm.call("memcmp");
    const cmpResult = ctx.asm.temp();
    ctx.asm.mov(cmpResult, ctx.asm.returnReg);
    const loadAvoid = [limitRaw, current, hayPtr, needlePtr, needleLenRaw, candidatePtr, cmpResult];
    loadStable(needleLenRaw, needleLenKeepLabel, loadAvoid);
    loadStable(needlePtr, needlePtrKeepLabel, loadAvoid);
    loadStable(hayPtr, hayPtrKeepLabel, loadAvoid);
    loadStable(current, currentKeepLabel, loadAvoid);
    loadStable(limitRaw, limitKeepLabel, loadAvoid);
    ctx.asm.movImm(zero, 0);
    const isMatch = ctx.asm.temp();
    ctx.asm.cmp(isMatch, cmpResult, zero, "strictEq");
    ctx.asm.jumpIfNonZero(isMatch, L("match"));
    ctx.asm.releaseTemp(cmpResult);
    if (reverse) {
      ctx.asm.cmp(reverseIsZero!, current, zero, "strictEq");
      ctx.asm.jumpIfNonZero(reverseIsZero!, L("candidate_no_match"));
      ctx.asm.addImm(current, current, -1);
    } else {
      ctx.asm.addImm(current, current, 1);
    }
    ctx.asm.releaseTemp(isMatch);
    ctx.asm.releaseTemp(candidatePtr);
    releaseSkippedTemps(candidatePtrTemp.extras);
    ctx.asm.jump(L("loop_check"));

    ctx.asm.emitLabel(L("match"));
    const boxedCurrent = emitBoxedIntFromRaw(current);
    ctx.asm.mov(out, boxedCurrent);
    ctx.asm.releaseTemp(boxedCurrent);
    ctx.asm.releaseTemp(cmpResult);
    ctx.asm.releaseTemp(isMatch);
    ctx.asm.releaseTemp(candidatePtr);
    releaseSkippedTemps(candidatePtrTemp.extras);
    ctx.asm.jump(L("release_loop"));

    ctx.asm.emitLabel(L("candidate_no_match"));
    ctx.asm.releaseTemp(cmpResult);
    ctx.asm.releaseTemp(isMatch);
    ctx.asm.releaseTemp(candidatePtr);
    releaseSkippedTemps(candidatePtrTemp.extras);
    const noMatch = ctx.asm.temp();
    ctx.asm.movImm(noMatch, -1);
    ctx.asm.mov(out, noMatch);
    ctx.asm.boxIntValue(out, out);
    ctx.asm.releaseTemp(noMatch);
    ctx.asm.jump(L("release_loop"));

    ctx.asm.emitLabel(L("release_loop"));
    if (reverseIsZero) ctx.asm.releaseTemp(reverseIsZero);
    ctx.asm.releaseTemp(inRange);
    ctx.asm.releaseTemp(current);

    ctx.asm.emitLabel(L("cleanup"));
    ctx.asm.releaseTemp(hasRoom);
    ctx.asm.releaseTemp(limitRaw);
    ctx.asm.releaseTemp(isEmptyNeedle);
    ctx.asm.releaseTemp(zero);
    ctx.asm.releaseTemp(needlePtr);
    ctx.asm.releaseTemp(hayPtr);
    ctx.asm.releaseTemp(needleLenRaw);
    ctx.asm.releaseTemp(hayLenRaw);
    ctx.asm.releaseTemp(positionRaw);
    ctx.asm.releaseTemp(positionReg);
    ctx.asm.releaseTemp(searchReg);
    ctx.asm.releaseTemp(valueReg);
    return out;
  }

  function emitNativeStringIntrinsicCall(
    node: Extract<IRNode, { kind: "Call" }>,
    symtab: Symtab,
  ): string | null {
    if (node.callee.kind !== "Identifier") return null;
    switch (node.callee.name) {
      case "__ntsc_string_length_native":
        return emitNativeStringLength(node.args, symtab);
      case "__ntsc_string_byte_length_native":
        return emitNativeStringByteLength(node.args, symtab);
      case "__ntsc_string_hash_bytes_native":
        return emitNativeStringHashBytes(node.args, symtab);
      case "__ntsc_string_byte_at_native":
        return emitNativeStringByteAt(node.args, symtab);
      case "__ntsc_string_slice_native":
        return emitNativeStringSlice(node.args, symtab);
      case "__ntsc_string_from_code_unit_native":
        return emitNativeStringFromCodeUnit(node.args, symtab);
      case "__ntsc_string_from_bytes_native":
        return emitNativeStringFromBytes(node.args, symtab);
      case "__ntsc_string_seal_native":
        return emitNativeStringPass("ntsc_string_seal", node.args, symtab);
      case "__ntsc_string_out_native":
        return emitNativeStringPass("ntsc_string_out", node.args, symtab);
      case "__ntsc_string_data_address_native":
        return emitNativeStringDataAddress(node.args, symtab);
      case "__ntsc_string_index_of_native":
        return emitNativeStringIndexOf(node.args, symtab, false);
      case "__ntsc_string_last_index_of_native":
        return emitNativeStringIndexOf(node.args, symtab, true);
      default:
        return null;
    }
  }

  function emitNativeArrayIntrinsicCall(
    node: Extract<IRNode, { kind: "Call" }>,
    symtab: Symtab,
  ): string | null {
    if (node.callee.kind !== "Identifier") return null;
    switch (node.callee.name) {
      case "__ntsc_array_push_native":
        return emitNativeArrayPush(ctx, node.args, symtab);
      case "__ntsc_array_pop_native":
        return emitNativeArrayPop(ctx, node.args, symtab);
      case "__ntsc_array_at_native":
        return emitNativeArrayAt(ctx, node.args, symtab);
      case "__ntsc_array_set_native":
        return emitNativeArraySet(ctx, node.args, symtab);
      case "__ntsc_array_splice_native":
        return emitNativeArraySplice(ctx, node.args, symtab);
      default:
        return null;
    }
  }

  function emitNativeNumberStaticCall(
    node: Extract<IRNode, { kind: "Call" }>,
    symtab: Symtab,
  ): string | null {
    if (
      node.callee.kind !== "MemberAccess" ||
      node.callee.object.kind !== "Identifier" ||
      symtab.get(node.callee.object.name) != null
    ) {
      return null;
    }

    if (node.callee.object.name === "Math") {
      if (typeof node.callee.property !== "string") return null;
      const laneResult = tryEmitNumberLane(ctx, node, symtab);
      if (laneResult !== null) return laneResult;
      switch (node.callee.property) {
        case "ceil":
        case "floor": {
          ctx.runtimeNumberHelpersUsed = true;
          const argNode: IRNode = node.args[0] ?? { kind: "UndefinedLiteral", loc: node.loc };
          const valueReg = ctx.emitExpr(argNode, symtab);
          const out = emitRuntimeValueCall(`ntsc_math_${node.callee.property}_runtime`, [valueReg]);
          ctx.asm.releaseTemp(valueReg);
          return out;
        }
        case "max":
        case "min": {
          // Fold left through the runtime helper, which owns the ECMAScript
          // corner cases (NaN wins, -0 < +0); the identity of an empty call
          // is -Infinity for max and +Infinity for min.
          ctx.runtimeNumberHelpersUsed = true;
          const helper = `ntsc_math_${node.callee.property}_runtime`;
          const identity = node.callee.property === "max"
            ? Number.NEGATIVE_INFINITY
            : Number.POSITIVE_INFINITY;
          if (node.args.length === 0) {
            return emitBoxedFloatImmediate(identity);
          }
          if (node.args.length === 1) {
            const argReg = ctx.emitExpr(node.args[0]!, symtab);
            const identityReg = emitBoxedFloatImmediate(identity);
            const out = emitRuntimeValueCall(helper, [identityReg, argReg]);
            ctx.asm.releaseTemp(identityReg);
            ctx.asm.releaseTemp(argReg);
            return out;
          }
          let accReg = ctx.emitExpr(node.args[0]!, symtab);
          for (let i = 1; i < node.args.length; i++) {
            // A call inside the next argument does not preserve pool temps:
            // park the accumulator on the stack and stabilize the argument in a
            // var reg before asking for a temp, as the binary operators do.
            ctx.asm.push(accReg);
            ctx.asm.releaseTemp(accReg);
            const argTmp = ctx.emitExpr(node.args[i]!, symtab);
            const argReg = ctx.asm.allocVarReg();
            ctx.asm.mov(argReg, argTmp);
            ctx.asm.releaseTemp(argTmp);
            const popped = ctx.asm.temp();
            const leftReg = popped === argReg ? ctx.asm.temp() : popped;
            ctx.asm.pop(leftReg);
            accReg = emitRuntimeValueCall(helper, [leftReg, argReg]);
            ctx.asm.releaseTemp(leftReg);
          }
          return accReg;
        }
      }
      return null;
    }

    if (node.callee.object.name !== "Number") {
      return null;
    }
    if (typeof node.callee.property !== "string") return null;

    switch (node.callee.property) {
      case "isFinite": {
        const argNode: IRNode = node.args[0] ?? { kind: "UndefinedLiteral", loc: node.loc };
        const valueReg = ctx.emitExpr(argNode, symtab);
        const result = ctx.asm.temp();
        const isMatch = ctx.asm.temp();
        const pathLabel = ctx.ifLabelCounter++;
        const falsePath = `.L_ntsc_number_is_finite_false_${pathLabel}`;
        const refPath = `.L_ntsc_number_is_finite_ref_${pathLabel}`;
        const truePath = `.L_ntsc_number_is_finite_true_${pathLabel}`;
        const donePath = `.L_ntsc_number_is_finite_done_${pathLabel}`;

        ctx.asm.movImm(result, 0);
        ctx.asm.isNaNValue(isMatch, valueReg);
        ctx.asm.jumpIfNonZero(isMatch, falsePath);
        const posInf = ctx.asm.temp();
        ctx.asm.emitPositiveInfinityValue(posInf);
        ctx.asm.cmp(isMatch, valueReg, posInf, "strictEq");
        ctx.asm.releaseTemp(posInf);
        ctx.asm.jumpIfNonZero(isMatch, falsePath);
        const negInf = ctx.asm.temp();
        ctx.asm.emitNegativeInfinityValue(negInf);
        ctx.asm.cmp(isMatch, valueReg, negInf, "strictEq");
        ctx.asm.releaseTemp(negInf);
        ctx.asm.jumpIfNonZero(isMatch, falsePath);

        ctx.asm.isIntValue(isMatch, valueReg);
        ctx.asm.jumpIfNonZero(isMatch, truePath);
        ctx.asm.isRefValue(isMatch, valueReg);
        ctx.asm.jumpIfNonZero(isMatch, refPath);
        ctx.asm.jump(falsePath);

        ctx.asm.emitLabel(refPath);
        const kindReg = ctx.asm.temp();
        ctx.asm.loadHeapKind(kindReg, valueReg);
        ctx.asm.movImm(isMatch, HeapKind.Number);
        ctx.asm.cmp(isMatch, kindReg, isMatch, "strictEq");
        ctx.asm.releaseTemp(kindReg);
        ctx.asm.releaseTemp(isMatch);
        ctx.asm.jumpIfNonZero(isMatch, truePath);
        ctx.asm.jump(falsePath);

        ctx.asm.emitLabel(truePath);
        ctx.asm.movImm(result, 1);
        ctx.asm.jump(donePath);

        ctx.asm.emitLabel(falsePath);

        ctx.asm.emitLabel(donePath);
        ctx.asm.boxBoolValue(result, result);
        ctx.asm.releaseTemp(valueReg);
        return result;
      }
      default:
        return null;
    }
  }

  function emitToInt32Reg(valueReg: string, avoid: readonly string[] = []): string {
    const baseAvoid = [valueReg, ...avoid];
    const out = allocTempReg(baseAvoid);
    ctx.asm.toInt32(out.reg, valueReg);
    releaseSkippedTemps(out.extras);
    return out.reg;
  }

  function emitToUint32Reg(valueReg: string, avoid: readonly string[] = []): string {
    const baseAvoid = [valueReg, ...avoid];
    const out = allocTempReg(baseAvoid);
    ctx.asm.toUint32(out.reg, valueReg);
    releaseSkippedTemps(out.extras);
    return out.reg;
  }

  function emitMaskShiftCountReg(valueReg: string, avoid: readonly string[] = []): string {
    const baseAvoid = [valueReg, ...avoid];
    const out = allocTempReg(baseAvoid);
    ctx.asm.andImm(out.reg, valueReg, 31);
    releaseSkippedTemps(out.extras);
    return out.reg;
  }

  /**
   * `ToInt32`/`ToUint32` de um Value. Os operadores de bit do framework
   * (empacotamento de geometria, cor, hash) faziam 428 mil chamadas por quadro
   * do pos-poc; com o valor ja em inteiro taggeado a conversao e um shift.
   */
  function emitValueToWord32Reg(
    // "word": an integer keeps all its bits, only a fraction goes through ToInt32.
    kind: "int32" | "uint32" | "word",
    valueReg: string,
    avoid: readonly string[],
  ): string {
    const baseAvoid = [valueReg, ...avoid];
    const out = allocTempReg(baseAvoid);
    releaseSkippedTemps(out.extras);
    const symbol = kind === "uint32" ? "ntsc_value_to_u32_runtime" : "ntsc_value_to_i32_runtime";
    const emitSlow = (): void => {
      const savedRegs: string[] = [];
      for (const reg of baseAvoid) {
        if (savedRegs.includes(reg)) continue;
        savedRegs.push(reg);
        ctx.asm.push(reg);
      }
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.mov(ctx.asm.arg(0), valueReg);
      ctx.asm.call(symbol);
      ctx.asm.mov(out.reg, ctx.asm.returnReg);
      let index = savedRegs.length - 1;
      while (index >= 0) {
        ctx.asm.pop(savedRegs[index]!);
        index -= 1;
      }
    };
    if (!numberFastPathOn || ctx.rawLaneActive) {
      emitSlow();
      return out.reg;
    }
    const id = ctx.ifLabelCounter++;
    const slowLabel = `.L_to_${kind}_slow_${id}`;
    const doneLabel = `.L_to_${kind}_done_${id}`;
    emitExactTaggedIntGuard(ctx, {
      value: valueReg,
      scratch: out.reg,
      slowLabel,
      labelPrefix: `to_${kind}`,
    });
    ctx.asm.unboxIntValue(out.reg, valueReg);
    if (kind === "int32") ctx.asm.toInt32(out.reg, out.reg);
    else if (kind === "uint32") ctx.asm.toUint32(out.reg, out.reg);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(slowLabel);
    emitSlow();
    ctx.asm.emitLabel(doneLabel);
    return out.reg;
  }

  function emitValueToInt32Reg(valueReg: string, avoid: readonly string[] = []): string {
    return emitValueToWord32Reg("int32", valueReg, avoid);
  }

  function emitValueToUint32Reg(valueReg: string, avoid: readonly string[] = []): string {
    return emitValueToWord32Reg("uint32", valueReg, avoid);
  }

  /** One text of all the pieces. The first `together` are evaluated before any of them is converted, the others are converted at once. */
  function emitTextOf(pieces: readonly IRNode[], together: number, symtab: Symtab): string {
    const most = piecesOfOneCall(ctx);
    for (let index = 0; index < together; index++) {
      const value = ctx.emitExpr(pieces[index]!, symtab);
      ctx.asm.push(value);
      ctx.asm.releaseTemp(value);
    }
    // What waits above the values of the first ones: the texts of a call not made yet.
    let waiting = 0;
    const join = (): void => {
      for (let index = waiting - 1; index >= 0; index--) ctx.asm.pop(ctx.asm.arg(index));
      ctx.runtimeStrcatUsed = true;
      if (waiting === 2) {
        ctx.asm.call("ntsc_strcat");
      } else {
        ctx.runtimeTextJoinUsed = true;
        for (let index = waiting; index < most; index++) ctx.asm.movImm(ctx.asm.arg(index), 0);
        ctx.asm.call(RUNTIME_CORE_SYMBOLS.textJoin);
      }
      ctx.asm.push(ctx.asm.returnReg);
      waiting = 1;
    };
    pieces.forEach((piece, index) => {
      if (waiting === most) join();
      let value: string;
      if (index < together) {
        value = ctx.asm.temp();
        ctx.asm.peekStack(value, together - 1 - index + waiting);
      } else {
        value = ctx.emitExpr(piece, symtab);
      }
      const text = emitToStringReg(piece, symtab, value);
      ctx.asm.push(text.reg);
      waiting++;
      if (text.owned) ctx.asm.releaseTemp(text.reg);
      if (value !== text.reg || !text.owned) ctx.asm.releaseTemp(value);
    });
    if (waiting > 1) join();
    const out = ctx.asm.temp();
    ctx.asm.pop(out);
    if (together > 0) ctx.asm.dropPushed(together);
    return out;
  }

  function emitTemplateLiteral(
      quasis: string[],
      expressions: IRNode[],
      symtab: Symtab,
  ): string {
    if (joinsTexts(ctx)) {
      const pieces = piecesOfTemplate(quasis, expressions);
      return pieces.length === 0 ? emitConstString("") : emitTextOf(pieces, 0, symtab);
    }
    let current = emitConstString(quasis[0] ?? "");
    for (let i = 0; i < expressions.length; i++) {
      // The text so far waits on the machine stack while the expression is
      // evaluated and converted (both may call into the runtime); see
      // emitStringConcatValues for why a var reg cannot hold it on ARMv7.
      ctx.asm.push(current);
      ctx.asm.releaseTemp(current);

      const exprNode = expressions[i]!;
      const exprReg = ctx.emitExpr(exprNode, symtab);
      const exprStr = emitToStringReg(exprNode, symtab, exprReg);
      ctx.asm.push(exprStr.reg);
      if (exprStr.owned) ctx.asm.releaseTemp(exprStr.reg);
      if (exprReg !== exprStr.reg) ctx.asm.releaseTemp(exprReg);
      else if (!exprStr.owned) ctx.asm.releaseTemp(exprReg);
      const withExpr = ctx.asm.temp();
      emitStrcatFromStack(withExpr);
      const tail = emitConstString(quasis[i + 1] ?? "");
      const withTail = emitConcatPointers(withExpr, tail);
      if (withExpr !== withTail) ctx.asm.releaseTemp(withExpr);
      ctx.asm.releaseTemp(tail);
      current = withTail;
    }
    return current;
  }

  function emitNativeRealtimeNowInt(): string {
    const timevalLabel = "_ntsc_perf_timeval";
    if (!ctx.performanceNowTimevalBssAdded) {
      // struct timeval { long tv_sec; long tv_usec; } on macOS (16 bytes total).
      ctx.asm.addBss(timevalLabel, 16);
      ctx.performanceNowTimevalBssAdded = true;
    }

    const tvPtrWrite = ctx.asm.temp();
    const nullPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(tvPtrWrite, timevalLabel);
    ctx.asm.movImm(nullPtr, 0);
    ctx.asm.mov(ctx.asm.arg(0), tvPtrWrite);
    ctx.asm.mov(ctx.asm.arg(1), nullPtr);
    ctx.asm.call("gettimeofday");
    ctx.asm.releaseTemp(tvPtrWrite);
    ctx.asm.releaseTemp(nullPtr);

    if (ctx.asm.wordSize === 4) return emitRealtimeMillisWord32(timevalLabel);

    const tvPtrRead = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(tvPtrRead, timevalLabel);
    const sec = ctx.asm.temp();
    const usec = ctx.asm.temp();
    ctx.asm.loadFromReg(sec, tvPtrRead, 0);
    ctx.asm.loadFromReg(usec, tvPtrRead, 8);
    ctx.asm.releaseTemp(tvPtrRead);

    const thousand = ctx.asm.temp();
    ctx.asm.movImm(thousand, 1000);
    const secMillis = ctx.asm.temp();
    ctx.asm.mul(secMillis, sec, thousand);
    const usecMillis = ctx.asm.temp();
    ctx.asm.div(usecMillis, usec, thousand);
    const nowMillis = ctx.asm.temp();
    ctx.asm.add(nowMillis, secMillis, usecMillis);

    ctx.asm.releaseTemp(sec);
    ctx.asm.releaseTemp(usec);
    ctx.asm.releaseTemp(thousand);
    ctx.asm.releaseTemp(secMillis);
    ctx.asm.releaseTemp(usecMillis);
    ctx.asm.boxIntValue(nowMillis, nowMillis);
    return nowMillis;
  }

  /**
   * 32-bit targets: `struct timeval` is two 4-byte longs, and seconds·1000
   * (~1.8e12) is far above both the word and the 29-bit tagged payload — the
   * milliseconds are built as a Number through the runtime (an exact double).
   */
  function emitRealtimeMillisWord32(timevalLabel: string): string {
    ctx.runtimeNumberHelpersUsed = true;
    const seconds = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(seconds, timevalLabel);
    ctx.asm.loadFromReg(seconds, seconds, 0);
    ctx.asm.boxWordValue(seconds, seconds, true);
    const thousand = emitBoxedIntImmediate(1000);
    const product = emitRuntimeNumberMathCall("ntsc_number_mul_runtime", [seconds, thousand]);
    const productSlot = allocFrameSlot(ctx);
    storeSlot(ctx, productSlot, product);
    ctx.asm.releaseTemp(product);
    ctx.asm.releaseTemp(thousand);
    ctx.asm.releaseTemp(seconds);
    const millis = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(millis, timevalLabel);
    ctx.asm.loadFromReg(millis, millis, 4);
    const divisor = ctx.asm.temp();
    ctx.asm.movImm(divisor, 1000);
    ctx.asm.div(millis, millis, divisor);
    ctx.asm.releaseTemp(divisor);
    ctx.asm.boxIntValue(millis, millis);
    const whole = ctx.asm.temp();
    loadSlot(ctx, whole, productSlot);
    const total = emitRuntimeNumberMathCall("ntsc_number_add_runtime", [whole, millis]);
    ctx.asm.releaseTemp(whole);
    ctx.asm.releaseTemp(millis);
    return total;
  }

  function emitNativePerformanceNow(): string {
    ctx.runtimePerformanceNowHelperUsed = true;
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.call("ntsc_perf_now_runtime");
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function emitNativePerformanceTimeOrigin(): string {
    ctx.runtimePerformanceTimeOriginHelperUsed = true;
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.call("ntsc_perf_time_origin_runtime");
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function emitDateNaNValue(): string {
    const out = ctx.asm.temp();
    ctx.asm.emitNaNValue(out);
    return out;
  }

  function emitDateInvalidString(): string {
    return emitConstString("Invalid Date");
  }

  function emitDateNowNative(): string {
    return emitNativeRealtimeNowInt();
  }

  function allocDateBss(base: string, size: number): string {
    const label = `_ntsc_date_${base}_${ctx.varBssIndex++}`;
    ctx.asm.addBss(label, size);
    return label;
  }

  function emitCmpRegImm(
    reg: string,
    immValue: number,
    op: "eq" | "strictEq" | "ne" | "strictNe" | "lt" | "le" | "gt" | "ge",
  ): string {
    const immAlloc = allocTempReg([reg]);
    const imm = immAlloc.reg;
    const outAlloc = allocTempReg([reg, imm]);
    const out = outAlloc.reg;
    ctx.asm.movImm(imm, immValue);
    ctx.asm.cmp(out, reg, imm, op);
    ctx.asm.releaseTemp(imm);
    releaseSkippedTemps(outAlloc.extras);
    releaseSkippedTemps(immAlloc.extras);
    return out;
  }

  /** One `int` field of a `struct tm` (every field is a 4-byte int, on every target). */
  function emitTmField(tmPtr: string, offset: number): string {
    const out = ctx.asm.temp();
    ctx.asm.loadFromRegSized(out, tmPtr, offset, 4, true);
    return out;
  }


  function emitNormalizeSecAndMs(secRaw: string, msRaw: string): void {
    const thousand = ctx.asm.arg(0);
    const div = ctx.asm.arg(1);
    const mul = ctx.asm.arg(2);
    const rem = ctx.asm.arg(3);
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_norm_${id}_${s}`;
    ctx.asm.movImm(thousand, 1000);
    ctx.asm.div(div, msRaw, thousand);
    ctx.asm.mul(mul, div, thousand);
    ctx.asm.add(secRaw, secRaw, div);
    ctx.asm.sub(rem, msRaw, mul);
    ctx.asm.mov(msRaw, rem);
    // The quotient and the constant are dead from here, so the sign test reuses
    // their registers: armv7 only has four argument registers, and asking for a
    // fifth is what kept every native:date program from building for it.
    const zero = ctx.asm.arg(0);
    const neg = ctx.asm.arg(1);
    ctx.asm.movImm(zero, 0);
    ctx.asm.cmp(neg, msRaw, zero, "lt");
    ctx.asm.jumpIfNonZero(neg, L("neg"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("neg"));
    ctx.asm.addImm(msRaw, msRaw, 1000);
    ctx.asm.addImm(secRaw, secRaw, -1);
    ctx.asm.emitLabel(L("done"));
  }

  function emitSplitEpochMillis(msRaw: string): { sec: string; ms: string } {
    const thousand = ctx.asm.arg(0);
    const sec = ctx.asm.temp();
    const mul = ctx.asm.arg(1);
    const rem = ctx.asm.temp();
    const zero = ctx.asm.arg(2);
    const neg = ctx.asm.arg(3);
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_split_${id}_${s}`;
    ctx.asm.movImm(thousand, 1000);
    ctx.asm.div(sec, msRaw, thousand);
    ctx.asm.mul(mul, sec, thousand);
    ctx.asm.sub(rem, msRaw, mul);
    ctx.asm.movImm(zero, 0);
    ctx.asm.cmp(neg, rem, zero, "lt");
    ctx.asm.jumpIfNonZero(neg, L("neg"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("neg"));
    ctx.asm.addImm(rem, rem, 1000);
    ctx.asm.addImm(sec, sec, -1);
    ctx.asm.emitLabel(L("done"));
    return { sec, ms: rem };
  }

  function emitLoadTmFromEpoch(
    secRaw: string,
    utcRaw: string,
    failLabel: string,
  ): { tmPtr: string; timePtr: string } {
    const tmLabel = allocDateBss("tm", 128);
    const timeLabel = allocDateBss("time", 8);
    const tmPtr = ctx.asm.allocVarReg();
    const timePtr = ctx.asm.allocVarReg();
    ctx.asm.loadGlobalAddress(tmPtr, tmLabel);
    ctx.asm.loadGlobalAddress(timePtr, timeLabel);
    // Where `time_t` is 32 bits, an instant outside its range would reach libc
    // truncated and come back as an unrelated date. Saturating keeps the answer
    // at the nearest representable instant, which is the offset that zone rule
    // extrapolates anyway.
    if (ctx.asm.wordSize === 4) {
      const limitId = ctx.ifLabelCounter++;
      const CL = (suffix: string) => `.L_date_time_t_clamp_${limitId}_${suffix}`;
      // The pool is four registers wide here, and `secRaw` already holds one of
      // them: taking the bound straight from `temp()` handed back that same
      // register and the clamp overwrote the instant it was meant to guard.
      const boundAlloc = allocTempReg([secRaw, tmPtr, timePtr]);
      const bound = boundAlloc.reg;
      const overAlloc = allocTempReg([secRaw, tmPtr, timePtr, bound]);
      const over = overAlloc.reg;
      ctx.asm.movImm(bound, 2147483647);
      ctx.asm.cmp(over, secRaw, bound, "gt");
      ctx.asm.jumpIfNonZero(over, CL("high"));
      ctx.asm.movImm(bound, -2147483648);
      ctx.asm.cmp(over, secRaw, bound, "lt");
      ctx.asm.jumpIfNonZero(over, CL("low"));
      ctx.asm.jump(CL("done"));
      ctx.asm.emitLabel(CL("high"));
      ctx.asm.movImm(secRaw, 2147483647);
      ctx.asm.jump(CL("done"));
      ctx.asm.emitLabel(CL("low"));
      ctx.asm.movImm(secRaw, -2147483648);
      ctx.asm.emitLabel(CL("done"));
      ctx.asm.releaseTemp(over);
      releaseSkippedTemps(overAlloc.extras);
      ctx.asm.releaseTemp(bound);
      releaseSkippedTemps(boundAlloc.extras);
    }
    ctx.asm.storeFieldSlot(timePtr, 0, secRaw);
    const isUtc = emitCmpRegImm(utcRaw, 0, "strictNe");
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_tm_${id}_${s}`;
    ctx.asm.jumpIfNonZero(isUtc, L("utc"));
    ctx.asm.mov(ctx.asm.arg(0), timePtr);
    ctx.asm.mov(ctx.asm.arg(1), tmPtr);
    ctx.asm.call("localtime_r");
    ctx.asm.jump(L("done_call"));
    ctx.asm.emitLabel(L("utc"));
    ctx.asm.mov(ctx.asm.arg(0), timePtr);
    ctx.asm.mov(ctx.asm.arg(1), tmPtr);
    ctx.asm.call("gmtime_r");
    ctx.asm.emitLabel(L("done_call"));
    ctx.asm.releaseTemp(isUtc);
    const ok = emitCmpRegImm(ctx.asm.returnReg, 0, "strictNe");
    ctx.asm.jumpIfNonZero(ok, L("ok"));
    ctx.asm.releaseTemp(ok);
    ctx.asm.releaseTemp(timePtr);
    ctx.asm.releaseTemp(tmPtr);
    ctx.asm.jump(failLabel);
    ctx.asm.emitLabel(L("ok"));
    ctx.asm.releaseTemp(ok);
    ctx.asm.loadGlobalAddress(tmPtr, tmLabel);
    ctx.asm.loadGlobalAddress(timePtr, timeLabel);
    return { tmPtr, timePtr };
  }

  function emitDateFromPartsRaw(
    yearRaw: string,
    monthRaw: string,
    dayRaw: string,
    hourRaw: string,
    minuteRaw: string,
    secondRaw: string,
    milliRaw: string,
    utcRaw: string,
  ): string {
    const tmLabel = allocDateBss("tm_parts", 128);
    const tmPtr = ctx.asm.allocVarReg();
    ctx.asm.loadGlobalAddress(tmPtr, tmLabel);

    const yearKeepLabel = allocDateBss("parts_year", 8);
    const monthKeepLabel = allocDateBss("parts_month", 8);
    const dayKeepLabel = allocDateBss("parts_day", 8);
    const hourKeepLabel = allocDateBss("parts_hour", 8);
    const minuteKeepLabel = allocDateBss("parts_minute", 8);
    const secondKeepLabel = allocDateBss("parts_second", 8);
    const milliKeepLabel = allocDateBss("parts_milli", 8);
    const utcKeepLabel = allocDateBss("parts_utc", 8);
    const keepPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(keepPtr, yearKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, yearRaw);
    ctx.asm.loadGlobalAddress(keepPtr, monthKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, monthRaw);
    ctx.asm.loadGlobalAddress(keepPtr, dayKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, dayRaw);
    ctx.asm.loadGlobalAddress(keepPtr, hourKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, hourRaw);
    ctx.asm.loadGlobalAddress(keepPtr, minuteKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, minuteRaw);
    ctx.asm.loadGlobalAddress(keepPtr, secondKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, secondRaw);
    ctx.asm.loadGlobalAddress(keepPtr, milliKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, milliRaw);
    ctx.asm.loadGlobalAddress(keepPtr, utcKeepLabel);
    ctx.asm.storeFieldSlot(keepPtr, 0, utcRaw);
    ctx.asm.releaseTemp(keepPtr);

    ctx.asm.mov(ctx.asm.arg(0), tmPtr);
    const zero = ctx.asm.temp();
    ctx.asm.movImm(zero, 0);
    ctx.asm.mov(ctx.asm.arg(1), zero);
    const size = ctx.asm.temp();
    ctx.asm.movImm(size, 128);
    ctx.asm.mov(ctx.asm.arg(2), size);
    ctx.asm.call("memset");
    ctx.asm.releaseTemp(size);
    ctx.asm.releaseTemp(zero);
    ctx.asm.loadGlobalAddress(tmPtr, tmLabel);
    const loadKept = (label: string): string => {
      const ptr = ctx.asm.temp();
      const out = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(ptr, label);
      ctx.asm.loadFromReg(out, ptr, 0);
      ctx.asm.releaseTemp(ptr);
      return out;
    };
    const secondVal = loadKept(secondKeepLabel);
    const minuteVal = loadKept(minuteKeepLabel);
    ctx.asm.storeToRegSized(tmPtr, 0, secondVal, 4);
    ctx.asm.storeToRegSized(tmPtr, 4, minuteVal, 4);
    ctx.asm.releaseTemp(secondVal);
    ctx.asm.releaseTemp(minuteVal);

    const hourVal = loadKept(hourKeepLabel);
    const dayVal = loadKept(dayKeepLabel);
    ctx.asm.storeToRegSized(tmPtr, 8, hourVal, 4);
    ctx.asm.storeToRegSized(tmPtr, 12, dayVal, 4);
    ctx.asm.releaseTemp(hourVal);
    ctx.asm.releaseTemp(dayVal);

    const yearVal = loadKept(yearKeepLabel);
    const y1900 = ctx.asm.temp();
    ctx.asm.addImm(y1900, yearVal, -1900);
    ctx.asm.releaseTemp(yearVal);
    const monthVal = loadKept(monthKeepLabel);
    ctx.asm.storeToRegSized(tmPtr, 16, monthVal, 4);
    ctx.asm.storeToRegSized(tmPtr, 20, y1900, 4);
    ctx.asm.releaseTemp(y1900);
    ctx.asm.releaseTemp(monthVal);

    const zeroA = ctx.asm.temp();
    const zeroB = ctx.asm.temp();
    ctx.asm.movImm(zeroA, 0);
    ctx.asm.movImm(zeroB, 0);
    ctx.asm.storeToRegSized(tmPtr, 24, zeroA, 4);
    ctx.asm.storeToRegSized(tmPtr, 28, zeroB, 4);
    ctx.asm.releaseTemp(zeroA);
    ctx.asm.releaseTemp(zeroB);

    const utcForIsdst = loadKept(utcKeepLabel);
    const isdst = ctx.asm.temp();
    const localFlag = emitCmpRegImm(utcForIsdst, 0, "strictEq");
    const localId = ctx.ifLabelCounter++;
    const LL = (s: string) => `.L_date_isdst_${localId}_${s}`;
    ctx.asm.jumpIfNonZero(localFlag, LL("local"));
    ctx.asm.movImm(isdst, 0);
    ctx.asm.jump(LL("done"));
    ctx.asm.emitLabel(LL("local"));
    ctx.asm.movImm(isdst, -1);
    ctx.asm.emitLabel(LL("done"));
    ctx.asm.releaseTemp(localFlag);
    const zeroC = ctx.asm.temp();
    ctx.asm.movImm(zeroC, 0);
    ctx.asm.storeToRegSized(tmPtr, 32, isdst, 4);
    ctx.asm.storeToRegSized(tmPtr, 36, zeroC, 4);
    ctx.asm.releaseTemp(zeroC);
    ctx.asm.releaseTemp(utcForIsdst);

    const utcForCall = loadKept(utcKeepLabel);
    const doUtc = emitCmpRegImm(utcForCall, 0, "strictNe");
    const cid = ctx.ifLabelCounter++;
    const CL = (s: string) => `.L_date_parts_call_${cid}_${s}`;
    ctx.asm.jumpIfNonZero(doUtc, CL("utc"));
    ctx.asm.mov(ctx.asm.arg(0), tmPtr);
    ctx.asm.call("mktime");
    ctx.asm.jump(CL("done"));
    ctx.asm.emitLabel(CL("utc"));
    ctx.asm.mov(ctx.asm.arg(0), tmPtr);
    ctx.asm.call("timegm");
    ctx.asm.emitLabel(CL("done"));
    ctx.asm.releaseTemp(doUtc);
    ctx.asm.releaseTemp(utcForCall);

    const secOut = ctx.asm.temp();
    ctx.asm.mov(secOut, ctx.asm.returnReg);
    const msNorm = loadKept(milliKeepLabel);
    emitNormalizeSecAndMs(secOut, msNorm);
    const thousand = ctx.asm.temp();
    ctx.asm.movImm(thousand, 1000);
    const secMillis = ctx.asm.temp();
    ctx.asm.mul(secMillis, secOut, thousand);
    const total = ctx.asm.temp();
    ctx.asm.add(total, secMillis, msNorm);
    ctx.asm.boxIntValue(total, total);

    ctx.asm.releaseTemp(secMillis);
    ctx.asm.releaseTemp(thousand);
    ctx.asm.releaseTemp(secOut);
    ctx.asm.releaseTemp(isdst);
    ctx.asm.releaseTemp(msNorm);
    ctx.asm.releaseTemp(tmPtr);
    return total;
  }

  function emitDateParseNative(args: IRNode[], symtab: Symtab): string {
    const inputExpr = args[0] ? ctx.emitExpr(args[0], symtab) : emitDateNaNValue();
    const inputVal = ctx.asm.allocVarReg();
    ctx.asm.mov(inputVal, inputExpr);
    ctx.asm.releaseTemp(inputExpr);
    const inputSlotLabel = allocDateBss("parse_input", 8);
    const inputSlotPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(inputSlotPtr, inputSlotLabel);
    ctx.asm.storeFieldSlot(inputSlotPtr, 0, inputVal);
    ctx.asm.releaseTemp(inputSlotPtr);
    const out = ctx.asm.allocVarReg();
    const nan = emitDateNaNValue();
    ctx.asm.mov(out, nan);
    ctx.asm.releaseTemp(nan);

    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_parse_${id}_${s}`;

    const isInt = ctx.asm.temp();
    ctx.asm.isIntValue(isInt, inputVal);
    ctx.asm.jumpIfNonZero(isInt, L("int"));
    ctx.asm.releaseTemp(isInt);

    const isRef = ctx.asm.temp();
    ctx.asm.isRefValue(isRef, inputVal);
    ctx.asm.jumpIfNonZero(isRef, L("ref"));
    ctx.asm.releaseTemp(isRef);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("int"));
    ctx.asm.mov(out, inputVal);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("ref"));
    const kind = ctx.asm.temp();
    ctx.asm.loadHeapKind(kind, inputVal);
    const isString = emitCmpRegImm(kind, HeapKind.String, "strictEq");
    ctx.asm.releaseTemp(kind);
    ctx.asm.jumpIfNonZero(isString, L("str"));
    ctx.asm.releaseTemp(isString);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("str"));
    ctx.asm.releaseTemp(isString);
    const tmLabel = allocDateBss("tm_parse", 128);
    const empty = ctx.asm.addData("");
    const fmtIsoMillisZulu = ctx.asm.addData("%Y-%m-%dT%H:%M:%S.000Z");
    const fmtIsoZulu = ctx.asm.addData("%Y-%m-%dT%H:%M:%SZ");
    const fmtIsoLocal = ctx.asm.addData("%Y-%m-%dT%H:%M:%S");
    const fmtDate = ctx.asm.addData("%Y-%m-%d");

    const emitTryParse = (
      fmtLabel: string,
      successLabel: string,
      failLabel: string,
    ): void => {
      const tryId = ctx.ifLabelCounter++;
      const cmpEndLabel = `.L_date_parse_${id}_cmp_end_${tryId}`;
      const tmPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(tmPtr, tmLabel);
      const zero = ctx.asm.temp();
      ctx.asm.movImm(zero, 0);
      const tmSize = ctx.asm.temp();
      ctx.asm.movImm(tmSize, 128);
      ctx.asm.mov(ctx.asm.arg(0), tmPtr);
      ctx.asm.mov(ctx.asm.arg(1), zero);
      ctx.asm.mov(ctx.asm.arg(2), tmSize);
      ctx.asm.call("memset");
      ctx.asm.releaseTemp(tmSize);
      ctx.asm.releaseTemp(zero);

      const strPtr = ctx.asm.temp();
      const inputReloadPtr = ctx.asm.temp();
      const inputReload = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(inputReloadPtr, inputSlotLabel);
      ctx.asm.loadFromReg(inputReload, inputReloadPtr, 0);
      ctx.asm.releaseTemp(inputReloadPtr);
      ctx.asm.loadStringDataPtr(strPtr, inputReload);
      ctx.asm.releaseTemp(inputReload);
      const fmtPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(fmtPtr, fmtLabel);
      ctx.asm.mov(ctx.asm.arg(0), strPtr);
      ctx.asm.mov(ctx.asm.arg(1), fmtPtr);
      ctx.asm.mov(ctx.asm.arg(2), tmPtr);
      ctx.asm.call("strptime");
      const endPtr = ctx.asm.temp();
      ctx.asm.mov(endPtr, ctx.asm.returnReg);
      const ok = emitCmpRegImm(endPtr, 0, "strictNe");
      ctx.asm.jumpIfNonZero(ok, cmpEndLabel);
      ctx.asm.releaseTemp(ok);
      ctx.asm.releaseTemp(endPtr);
      ctx.asm.releaseTemp(fmtPtr);
      ctx.asm.releaseTemp(strPtr);
      ctx.asm.releaseTemp(tmPtr);
      ctx.asm.jump(failLabel);

      ctx.asm.emitLabel(cmpEndLabel);
      ctx.asm.releaseTemp(ok);
      const emptyPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(emptyPtr, empty);
      ctx.asm.mov(ctx.asm.arg(0), endPtr);
      ctx.asm.mov(ctx.asm.arg(1), emptyPtr);
      ctx.asm.call("strcmp");
      const atEnd = emitCmpRegImm(ctx.asm.returnReg, 0, "strictEq");
      ctx.asm.jumpIfNonZero(atEnd, successLabel);
      ctx.asm.releaseTemp(atEnd);
      ctx.asm.releaseTemp(emptyPtr);
      ctx.asm.releaseTemp(endPtr);
      ctx.asm.releaseTemp(fmtPtr);
      ctx.asm.releaseTemp(strPtr);
      ctx.asm.releaseTemp(tmPtr);
      ctx.asm.jump(failLabel);
    };

    emitTryParse(fmtIsoMillisZulu, L("build_utc"), L("try_iso_zulu"));
    ctx.asm.emitLabel(L("try_iso_zulu"));
    emitTryParse(fmtIsoZulu, L("build_utc"), L("try_iso_local"));
    ctx.asm.emitLabel(L("try_iso_local"));
    emitTryParse(fmtIsoLocal, L("build_local"), L("try_date"));
    ctx.asm.emitLabel(L("try_date"));
    emitTryParse(fmtDate, L("build_utc"), L("done"));

    const emitBuildFromTm = (label: string, utcMode: 0 | 1): void => {
      ctx.asm.emitLabel(label);
      const tmPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(tmPtr, tmLabel);
      ctx.asm.mov(ctx.asm.arg(0), tmPtr);
      if (utcMode === 1) {
        ctx.asm.call("timegm");
      } else {
        ctx.asm.call("mktime");
      }
      const secRaw = ctx.asm.temp();
      ctx.asm.mov(secRaw, ctx.asm.returnReg);
      const thousand = ctx.asm.temp();
      ctx.asm.movImm(thousand, 1000);
      const total = ctx.asm.temp();
      ctx.asm.mul(total, secRaw, thousand);
      ctx.asm.boxIntValue(total, total);
      ctx.asm.mov(out, total);
      ctx.asm.releaseTemp(total);
      ctx.asm.releaseTemp(thousand);
      ctx.asm.releaseTemp(secRaw);
      ctx.asm.releaseTemp(tmPtr);
      ctx.asm.jump(L("done"));
    };

    emitBuildFromTm(L("build_utc"), 1);
    emitBuildFromTm(L("build_local"), 0);

    ctx.asm.emitLabel(L("done"));
    return out;
  }

  function emitDateFormatNative(
    args: IRNode[],
    symtab: Symtab,
    options: { kind: "iso" | "utc" | "local" | "date" | "time" | "locale" | "localeDate" | "localeTime" },
  ): string {
    const inputExpr = args[0] ? ctx.emitExpr(args[0], symtab) : emitDateNaNValue();
    const input = ctx.asm.allocVarReg();
    ctx.asm.mov(input, inputExpr);
    ctx.asm.releaseTemp(inputExpr);
    const out = ctx.asm.allocVarReg();
    const invalid = emitDateInvalidString();
    ctx.asm.mov(out, invalid);
    ctx.asm.releaseTemp(invalid);
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_fmt_${id}_${s}`;

    const isInt = ctx.asm.temp();
    ctx.asm.isIntValue(isInt, input);
    ctx.asm.jumpIfNonZero(isInt, L("int"));
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("int"));
    const rawMs = emitUnboxedInt(input);
    const split = emitSplitEpochMillis(rawMs);
    const utcRaw = ctx.asm.temp();
    ctx.asm.movImm(utcRaw, options.kind === "iso" || options.kind === "utc" ? 1 : 0);
    const loaded = emitLoadTmFromEpoch(split.sec, utcRaw, L("done"));
    ctx.asm.releaseTemp(utcRaw);
    ctx.asm.releaseTemp(split.sec);
    ctx.asm.releaseTemp(rawMs);

    const bufLabel = allocDateBss("fmt_buf", 256);
    const bufPtr = ctx.asm.allocVarReg();
    ctx.asm.loadGlobalAddress(bufPtr, bufLabel);
    let lenReg = ctx.asm.temp();

    if (options.kind === "iso") {
      const fmtIso = ctx.asm.addData("%Y-%m-%dT%H:%M:%S.000Z");
      const fmtIsoPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(fmtIsoPtr, fmtIso);
      const maxLen = ctx.asm.temp();
      ctx.asm.movImm(maxLen, 255);
      ctx.asm.loadGlobalAddress(bufPtr, bufLabel);
      ctx.asm.mov(ctx.asm.arg(0), bufPtr);
      ctx.asm.mov(ctx.asm.arg(1), maxLen);
      ctx.asm.mov(ctx.asm.arg(2), fmtIsoPtr);
      ctx.asm.mov(ctx.asm.arg(3), loaded.tmPtr);
      ctx.asm.call("strftime");
      ctx.asm.mov(lenReg, ctx.asm.returnReg);
      ctx.asm.toInt32(lenReg, lenReg);
      ctx.asm.loadGlobalAddress(bufPtr, bufLabel);
      ctx.asm.releaseTemp(maxLen);
      ctx.asm.releaseTemp(fmtIsoPtr);
    } else {
      let format = "%c";
      if (options.kind === "utc") format = "%a, %d %b %Y %H:%M:%S GMT";
      // %Z is the zone abbreviation libc knows; the CLDR long name ECMA-262 asks
      // for lives in ICU, which this runtime does not link. The date runtime
      // spells UTC out again so the common case stays byte-identical.
      else if (options.kind === "local") format = "%a %b %d %Y %H:%M:%S GMT%z (%Z)";
      else if (options.kind === "date") format = "%a %b %d %Y";
      else if (options.kind === "time") format = "%H:%M:%S GMT%z (%Z)";
      else if (options.kind === "locale") format = "%-m/%-d/%Y, %-I:%M:%S %p";
      else if (options.kind === "localeDate") format = "%-m/%-d/%Y";
      else if (options.kind === "localeTime") format = "%-I:%M:%S %p";
      const fmtLabel = ctx.asm.addData(format);
      const fmtPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(fmtPtr, fmtLabel);
      const maxLen = ctx.asm.temp();
      ctx.asm.movImm(maxLen, 255);
      ctx.asm.loadGlobalAddress(bufPtr, bufLabel);
      ctx.asm.mov(ctx.asm.arg(0), bufPtr);
      ctx.asm.mov(ctx.asm.arg(1), maxLen);
      ctx.asm.mov(ctx.asm.arg(2), fmtPtr);
      ctx.asm.mov(ctx.asm.arg(3), loaded.tmPtr);
      ctx.asm.call("strftime");
      ctx.asm.mov(lenReg, ctx.asm.returnReg);
      ctx.asm.loadGlobalAddress(bufPtr, bufLabel);
      ctx.asm.releaseTemp(maxLen);
      ctx.asm.releaseTemp(fmtPtr);
    }

    const validLen = emitCmpRegImm(lenReg, 0, "gt");
    ctx.asm.jumpIfNonZero(validLen, L("emit"));
    ctx.asm.releaseTemp(validLen);
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("emit"));
    ctx.asm.releaseTemp(validLen);
    const strObj = ctx.asm.temp();
    ctx.asm.allocStringObjectFromPtrLen(strObj, bufPtr, lenReg);
    ctx.asm.mov(out, strObj);
    ctx.asm.releaseTemp(strObj);

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(lenReg);
    ctx.asm.releaseTemp(loaded.timePtr);
    ctx.asm.releaseTemp(loaded.tmPtr);
    ctx.asm.releaseTemp(split.ms);
    ctx.asm.releaseTemp(isInt);
    return out;
  }

  function emitDateGetPartNative(args: IRNode[], symtab: Symtab): string {
    if (!args[0] || !args[1] || !args[2]) return emitDateNaNValue();
    // Operands before one that may call a TS function wait on the stack.
    const operands = emitOperandsAcrossCalls(ctx, args.slice(0, 3), symtab);
    const msVal = operandReg(operands, 0);
    const partVal = operandReg(operands, 1);
    const utcVal = operandReg(operands, 2);
    const out = emitDateNaNValue();
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_getpart_${id}_${s}`;

    const msIsInt = ctx.asm.temp();
    ctx.asm.isIntValue(msIsInt, msVal);
    ctx.asm.jumpIfNonZero(msIsInt, L("ms_ok"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("ms_ok"));
    const partIsInt = ctx.asm.temp();
    ctx.asm.isIntValue(partIsInt, partVal);
    ctx.asm.jumpIfNonZero(partIsInt, L("part_ok"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("part_ok"));
    const utcIsInt = ctx.asm.temp();
    ctx.asm.isIntValue(utcIsInt, utcVal);
    ctx.asm.jumpIfNonZero(utcIsInt, L("utc_ok"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("utc_ok"));

    const msRaw = emitUnboxedInt(msVal);
    const partRaw = emitUnboxedInt(partVal);
    const partLabel = allocDateBss("getpart_part", 8);
    const partPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(partPtr, partLabel);
    ctx.asm.storeFieldSlot(partPtr, 0, partRaw);
    ctx.asm.releaseTemp(partPtr);
    ctx.asm.releaseTemp(partRaw);
    const utcRaw = emitUnboxedInt(utcVal);
    const utcLabel = allocDateBss("getpart_utc", 8);
    const utcPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(utcPtr, utcLabel);
    ctx.asm.storeFieldSlot(utcPtr, 0, utcRaw);
    ctx.asm.releaseTemp(utcPtr);
    ctx.asm.releaseTemp(utcRaw);
    const split = emitSplitEpochMillis(msRaw);
    const splitMsLabel = allocDateBss("getpart_split_ms", 8);
    const splitMsPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(splitMsPtr, splitMsLabel);
    ctx.asm.storeFieldSlot(splitMsPtr, 0, split.ms);
    ctx.asm.releaseTemp(splitMsPtr);
    const utcReloadPtr = ctx.asm.temp();
    const utcReload = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(utcReloadPtr, utcLabel);
    ctx.asm.loadFromReg(utcReload, utcReloadPtr, 0);
    ctx.asm.releaseTemp(utcReloadPtr);
    const loaded = emitLoadTmFromEpoch(split.sec, utcReload, L("done"));
    ctx.asm.releaseTemp(utcReload);

    const partCmpPtr = ctx.asm.temp();
    const partCmp = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(partCmpPtr, partLabel);
    ctx.asm.loadFromReg(partCmp, partCmpPtr, 0);
    ctx.asm.releaseTemp(partCmpPtr);
    const partImmAlloc = allocTempReg([partCmp]);
    const partImm = partImmAlloc.reg;
    ctx.asm.movImm(partImm, 0);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("year"));
    ctx.asm.movImm(partImm, 1);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("month"));
    ctx.asm.movImm(partImm, 2);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("date"));
    ctx.asm.movImm(partImm, 3);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("hours"));
    ctx.asm.movImm(partImm, 4);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("minutes"));
    ctx.asm.movImm(partImm, 5);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("seconds"));
    ctx.asm.movImm(partImm, 6);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("millis"));
    ctx.asm.movImm(partImm, 7);
    ctx.asm.branchCmp(partCmp, partImm, "strictEq", L("day"));
    ctx.asm.releaseTemp(partImm);
    releaseSkippedTemps(partImmAlloc.extras);
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("year"));
    {
      const year1900 = emitTmField(loaded.tmPtr, 20);
      const yearRaw = ctx.asm.temp();
      ctx.asm.addImm(yearRaw, year1900, 1900);
      ctx.asm.mov(out, yearRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(yearRaw);
      ctx.asm.releaseTemp(year1900);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("month"));
    {
      const monthRaw = emitTmField(loaded.tmPtr, 16);
      ctx.asm.mov(out, monthRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(monthRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("date"));
    {
      const dateRaw = emitTmField(loaded.tmPtr, 12);
      ctx.asm.mov(out, dateRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(dateRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("hours"));
    {
      const hourRaw = emitTmField(loaded.tmPtr, 8);
      ctx.asm.mov(out, hourRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(hourRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("minutes"));
    {
      const minRaw = emitTmField(loaded.tmPtr, 4);
      ctx.asm.mov(out, minRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(minRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("seconds"));
    {
      const secRaw = emitTmField(loaded.tmPtr, 0);
      ctx.asm.mov(out, secRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(secRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("millis"));
    {
      const splitMsReloadPtr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(splitMsReloadPtr, splitMsLabel);
      ctx.asm.loadFromReg(out, splitMsReloadPtr, 0);
      ctx.asm.releaseTemp(splitMsReloadPtr);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("day"));
    {
      const dayRaw = emitTmField(loaded.tmPtr, 24);
      ctx.asm.mov(out, dayRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(dayRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(loaded.timePtr);
    ctx.asm.releaseTemp(loaded.tmPtr);
    ctx.asm.releaseTemp(split.ms);
    ctx.asm.releaseTemp(split.sec);
    ctx.asm.releaseTemp(partCmp);
    ctx.asm.releaseTemp(msRaw);
    ctx.asm.releaseTemp(utcIsInt);
    ctx.asm.releaseTemp(partIsInt);
    ctx.asm.releaseTemp(msIsInt);
    ctx.asm.releaseTemp(utcVal);
    ctx.asm.releaseTemp(partVal);
    ctx.asm.releaseTemp(msVal);
    return out;
  }

  /**
   * Local UTC offset, in SECONDS east of UTC, for the instant in `args[0]`.
   *
   * Read straight off `tm_gmtoff` (byte 40 of a LP64 `struct tm`). The previous
   * shape round-tripped the broken-down time through `timegm`, which reports
   * failure as -1 for instants libc will not re-encode (anything before 1900,
   * and the far ends of the representable range) — the caller then read that
   * -1 as a real offset and every pre-1900 local conversion came out doubled.
   */
  function emitDateGetTimezoneOffsetNative(args: IRNode[], symtab: Symtab): string {
    if (!args[0]) return emitDateNaNValue();
    const msVal = ctx.emitExpr(args[0], symtab);
    const out = ctx.asm.allocVarReg();
    const nanSeed = emitDateNaNValue();
    ctx.asm.mov(out, nanSeed);
    ctx.asm.releaseTemp(nanSeed);
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_tz_${id}_${s}`;
    const isInt = ctx.asm.temp();
    ctx.asm.isIntValue(isInt, msVal);
    ctx.asm.jumpIfNonZero(isInt, L("ok"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("ok"));
    const msRaw = emitUnboxedInt(msVal);
    const split = emitSplitEpochMillis(msRaw);
    const utcZero = ctx.asm.temp();
    ctx.asm.movImm(utcZero, 0);
    const loaded = emitLoadTmFromEpoch(split.sec, utcZero, L("done"));
    ctx.asm.releaseTemp(utcZero);
    // `long tm_gmtoff` sits after nine ints: byte 40 on LP64, byte 36 where a
    // pointer is four bytes. Reading it as a full word on armv7 would pick up
    // `tm_zone` as well.
    const gmtOffsetBytes = ctx.asm.wordSize === 4 ? 4 : 8;
    const gmtOffsetSlot = ctx.asm.wordSize === 4 ? 36 : 40;
    const gmtOffset = ctx.asm.temp();
    ctx.asm.loadFromRegSized(
      gmtOffset,
      loaded.tmPtr,
      gmtOffsetSlot,
      gmtOffsetBytes,
      true,
    );
    ctx.asm.mov(out, gmtOffset);
    ctx.asm.boxIntValue(out, out);
    ctx.asm.releaseTemp(gmtOffset);
    ctx.asm.releaseTemp(loaded.timePtr);
    ctx.asm.releaseTemp(loaded.tmPtr);
    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(split.ms);
    ctx.asm.releaseTemp(split.sec);
    ctx.asm.releaseTemp(msRaw);
    ctx.asm.releaseTemp(isInt);
    ctx.asm.releaseTemp(msVal);
    return out;
  }

  function emitDateFromPartsNative(
    args: IRNode[],
    symtab: Symtab,
    utcMode: number,
  ): string {
    if (args.length < 7) return emitDateNaNValue();
    const out = emitDateNaNValue();
    const id = ctx.ifLabelCounter++;
    const fail = `.L_date_parts_fail_${id}`;
    const done = `.L_date_parts_done_${id}`;

    const yearKeepLabel = allocDateBss("parts_arg_year", 8);
    const monthKeepLabel = allocDateBss("parts_arg_month", 8);
    const dayKeepLabel = allocDateBss("parts_arg_day", 8);
    const hourKeepLabel = allocDateBss("parts_arg_hour", 8);
    const minuteKeepLabel = allocDateBss("parts_arg_minute", 8);
    const secondKeepLabel = allocDateBss("parts_arg_second", 8);
    const milliKeepLabel = allocDateBss("parts_arg_milli", 8);
    const saveRaw = (label: string, value: string): void => {
      const ptr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(ptr, label);
      ctx.asm.storeFieldSlot(ptr, 0, value);
      ctx.asm.releaseTemp(ptr);
    };
    const loadRaw = (label: string): string => {
      const ptr = ctx.asm.temp();
      const outRaw = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(ptr, label);
      ctx.asm.loadFromReg(outRaw, ptr, 0);
      ctx.asm.releaseTemp(ptr);
      return outRaw;
    };
    const requireIntAndStore = (node: IRNode, keepLabel: string): void => {
      const value = ctx.emitExpr(node, symtab);
      const isInt = ctx.asm.temp();
      ctx.asm.isIntValue(isInt, value);
      const okLabel = `.L_date_parts_ok_${id}_${ctx.ifLabelCounter++}`;
      ctx.asm.jumpIfNonZero(isInt, okLabel);
      ctx.asm.releaseTemp(isInt);
      ctx.asm.releaseTemp(value);
      ctx.asm.jump(fail);
      ctx.asm.emitLabel(okLabel);
      ctx.asm.releaseTemp(isInt);
      const raw = emitUnboxedInt(value);
      saveRaw(keepLabel, raw);
      ctx.asm.releaseTemp(raw);
      ctx.asm.releaseTemp(value);
    };
    requireIntAndStore(args[0]!, yearKeepLabel);
    requireIntAndStore(args[1]!, monthKeepLabel);
    requireIntAndStore(args[2]!, dayKeepLabel);
    requireIntAndStore(args[3]!, hourKeepLabel);
    requireIntAndStore(args[4]!, minuteKeepLabel);
    requireIntAndStore(args[5]!, secondKeepLabel);
    requireIntAndStore(args[6]!, milliKeepLabel);

    const stableRegs: string[] = [];
    for (let i = 0; i < 8; i++) {
      stableRegs.push(i < ctx.asm.argRegCount ? ctx.asm.arg(i) : ctx.asm.allocVarReg());
    }
    const loadIntoStable = (label: string, dst: string): void => {
      const raw = loadRaw(label);
      ctx.asm.mov(dst, raw);
      ctx.asm.releaseTemp(raw);
    };
    loadIntoStable(yearKeepLabel, stableRegs[0]!);
    loadIntoStable(monthKeepLabel, stableRegs[1]!);
    loadIntoStable(dayKeepLabel, stableRegs[2]!);
    loadIntoStable(hourKeepLabel, stableRegs[3]!);
    loadIntoStable(minuteKeepLabel, stableRegs[4]!);
    loadIntoStable(secondKeepLabel, stableRegs[5]!);
    loadIntoStable(milliKeepLabel, stableRegs[6]!);
    ctx.asm.movImm(stableRegs[7]!, utcMode);
    const built = emitDateFromPartsRaw(
      stableRegs[0]!,
      stableRegs[1]!,
      stableRegs[2]!,
      stableRegs[3]!,
      stableRegs[4]!,
      stableRegs[5]!,
      stableRegs[6]!,
      stableRegs[7]!,
    );
    ctx.asm.mov(out, built);
    ctx.asm.releaseTemp(built);
    ctx.asm.jump(done);

    ctx.asm.emitLabel(fail);
    ctx.asm.emitLabel(done);
    return out;
  }

  function emitDateSetPartNative(args: IRNode[], symtab: Symtab): string {
    if (args.length < 4) return emitDateNaNValue();
    const operands = emitOperandsAcrossCalls(ctx, args.slice(0, 4), symtab);
    const msVal = operandReg(operands, 0);
    const partVal = operandReg(operands, 1);
    const valueVal = operandReg(operands, 2);
    const utcVal = operandReg(operands, 3);
    const out = emitDateNaNValue();
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_setpart_${id}_${s}`;

    const assertInt = (valueReg: string, okLabel: string): void => {
      const f = ctx.asm.temp();
      ctx.asm.isIntValue(f, valueReg);
      ctx.asm.jumpIfNonZero(f, okLabel);
      ctx.asm.releaseTemp(f);
      ctx.asm.jump(L("done"));
      ctx.asm.emitLabel(okLabel);
      ctx.asm.releaseTemp(f);
    };

    assertInt(msVal, L("ms_ok"));
    assertInt(partVal, L("part_ok"));
    assertInt(valueVal, L("value_ok"));
    assertInt(utcVal, L("utc_ok"));

    const msRawSaved = emitUnboxedInt(msVal);
    const partRawSaved = emitUnboxedInt(partVal);
    const valueRawSaved = emitUnboxedInt(valueVal);
    const utcRawSaved = emitUnboxedInt(utcVal);

    const msKeepLabel = allocDateBss("setpart_ms", 8);
    const partKeepLabel = allocDateBss("setpart_part", 8);
    const valueKeepLabel = allocDateBss("setpart_value", 8);
    const utcKeepLabel = allocDateBss("setpart_utc", 8);
    const saveRaw = (label: string, value: string): void => {
      const ptr = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(ptr, label);
      ctx.asm.storeFieldSlot(ptr, 0, value);
      ctx.asm.releaseTemp(ptr);
    };
    const loadRaw = (label: string): string => {
      const ptr = ctx.asm.temp();
      const value = ctx.asm.temp();
      ctx.asm.loadGlobalAddress(ptr, label);
      ctx.asm.loadFromReg(value, ptr, 0);
      ctx.asm.releaseTemp(ptr);
      return value;
    };
    saveRaw(msKeepLabel, msRawSaved);
    saveRaw(partKeepLabel, partRawSaved);
    saveRaw(valueKeepLabel, valueRawSaved);
    saveRaw(utcKeepLabel, utcRawSaved);
    ctx.asm.releaseTemp(msRawSaved);
    ctx.asm.releaseTemp(partRawSaved);
    ctx.asm.releaseTemp(valueRawSaved);
    ctx.asm.releaseTemp(utcRawSaved);

    const msRaw = loadRaw(msKeepLabel);
    const utcRaw = loadRaw(utcKeepLabel);
    const split = emitSplitEpochMillis(msRaw);
    const loaded = emitLoadTmFromEpoch(split.sec, utcRaw, L("done"));


    const secondRaw = emitTmField(loaded.tmPtr, 0);
    const minuteRaw = emitTmField(loaded.tmPtr, 4);
    const hourRaw = emitTmField(loaded.tmPtr, 8);
    const dayRaw = emitTmField(loaded.tmPtr, 12);
    const monthRaw = emitTmField(loaded.tmPtr, 16);
    const year1900 = emitTmField(loaded.tmPtr, 20);
    const yearRaw = ctx.asm.temp();
    ctx.asm.addImm(yearRaw, year1900, 1900);
    const milliRaw = ctx.asm.temp();
    ctx.asm.mov(milliRaw, split.ms);

    const yearKeepLabel = allocDateBss("setpart_year", 8);
    const monthKeepLabel = allocDateBss("setpart_month", 8);
    const dayKeepLabel = allocDateBss("setpart_day", 8);
    const hourKeepLabel = allocDateBss("setpart_hour", 8);
    const minuteKeepLabel = allocDateBss("setpart_minute", 8);
    const secondKeepLabel = allocDateBss("setpart_second", 8);
    const milliKeepLabel = allocDateBss("setpart_milli", 8);
    saveRaw(yearKeepLabel, yearRaw);
    saveRaw(monthKeepLabel, monthRaw);
    saveRaw(dayKeepLabel, dayRaw);
    saveRaw(hourKeepLabel, hourRaw);
    saveRaw(minuteKeepLabel, minuteRaw);
    saveRaw(secondKeepLabel, secondRaw);
    saveRaw(milliKeepLabel, milliRaw);

    const partRaw = loadRaw(partKeepLabel);
    const valueRaw = loadRaw(valueKeepLabel);
    const partImmAlloc = allocTempReg([partRaw, valueRaw]);
    const partImm = partImmAlloc.reg;
    ctx.asm.movImm(partImm, 0);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_year"));
    ctx.asm.movImm(partImm, 1);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_month"));
    ctx.asm.movImm(partImm, 2);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_date"));
    ctx.asm.movImm(partImm, 3);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_hour"));
    ctx.asm.movImm(partImm, 4);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_minute"));
    ctx.asm.movImm(partImm, 5);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_second"));
    ctx.asm.movImm(partImm, 6);
    ctx.asm.branchCmp(partRaw, partImm, "strictEq", L("set_milli"));
    ctx.asm.jump(L("done"));

    ctx.asm.emitLabel(L("set_year"));
    saveRaw(yearKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));
    ctx.asm.emitLabel(L("set_month"));
    saveRaw(monthKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));
    ctx.asm.emitLabel(L("set_date"));
    saveRaw(dayKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));
    ctx.asm.emitLabel(L("set_hour"));
    saveRaw(hourKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));
    ctx.asm.emitLabel(L("set_minute"));
    saveRaw(minuteKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));
    ctx.asm.emitLabel(L("set_second"));
    saveRaw(secondKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));
    ctx.asm.emitLabel(L("set_milli"));
    saveRaw(milliKeepLabel, valueRaw);
    ctx.asm.jump(L("apply"));

    ctx.asm.emitLabel(L("apply"));
    const yearApply = loadRaw(yearKeepLabel);
    const monthApply = loadRaw(monthKeepLabel);
    const dayApply = loadRaw(dayKeepLabel);
    const hourApply = loadRaw(hourKeepLabel);
    const minuteApply = loadRaw(minuteKeepLabel);
    const secondApply = loadRaw(secondKeepLabel);
    const milliApply = loadRaw(milliKeepLabel);
    const utcApply = loadRaw(utcKeepLabel);
    const built = emitDateFromPartsRaw(
      yearApply,
      monthApply,
      dayApply,
      hourApply,
      minuteApply,
      secondApply,
      milliApply,
      utcApply,
    );
    ctx.asm.mov(out, built);
    ctx.asm.releaseTemp(built);
    ctx.asm.releaseTemp(utcApply);
    ctx.asm.releaseTemp(milliApply);
    ctx.asm.releaseTemp(secondApply);
    ctx.asm.releaseTemp(minuteApply);
    ctx.asm.releaseTemp(hourApply);
    ctx.asm.releaseTemp(dayApply);
    ctx.asm.releaseTemp(monthApply);
    ctx.asm.releaseTemp(yearApply);

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(partImm);
    releaseSkippedTemps(partImmAlloc.extras);
    ctx.asm.releaseTemp(valueRaw);
    ctx.asm.releaseTemp(partRaw);
    ctx.asm.releaseTemp(milliRaw);
    ctx.asm.releaseTemp(yearRaw);
    ctx.asm.releaseTemp(year1900);
    ctx.asm.releaseTemp(monthRaw);
    ctx.asm.releaseTemp(dayRaw);
    ctx.asm.releaseTemp(hourRaw);
    ctx.asm.releaseTemp(minuteRaw);
    ctx.asm.releaseTemp(secondRaw);
    ctx.asm.releaseTemp(loaded.timePtr);
    ctx.asm.releaseTemp(loaded.tmPtr);
    ctx.asm.releaseTemp(split.ms);
    ctx.asm.releaseTemp(split.sec);
    ctx.asm.releaseTemp(utcRaw);
    ctx.asm.releaseTemp(msRaw);
    ctx.asm.releaseTemp(utcVal);
    ctx.asm.releaseTemp(valueVal);
    ctx.asm.releaseTemp(partVal);
    ctx.asm.releaseTemp(msVal);
    return out;
  }

  function emitDateGetPartNativeConst(
    args: IRNode[],
    symtab: Symtab,
    part: number,
    utc: number,
  ): string {
    const msArg = args[0];
    if (!msArg) return emitDateNaNValue();
    const msVal = ctx.emitExpr(msArg, symtab);
    const out = emitDateNaNValue();
    const id = ctx.ifLabelCounter++;
    const L = (s: string) => `.L_date_getpart_const_${id}_${s}`;

    const isInt = ctx.asm.temp();
    ctx.asm.isIntValue(isInt, msVal);
    ctx.asm.jumpIfNonZero(isInt, L("ok"));
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("ok"));

    const msRaw = emitUnboxedInt(msVal);
    if (part === 6) {
      const split = emitSplitEpochMillis(msRaw);
      ctx.asm.mov(out, split.ms);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(split.ms);
      ctx.asm.releaseTemp(split.sec);
      ctx.asm.emitLabel(L("done"));
      ctx.asm.releaseTemp(msRaw);
      ctx.asm.releaseTemp(isInt);
      ctx.asm.releaseTemp(msVal);
      return out;
    }

    const split = emitSplitEpochMillis(msRaw);
    const utcRaw = ctx.asm.temp();
    ctx.asm.movImm(utcRaw, utc);
    const loaded = emitLoadTmFromEpoch(split.sec, utcRaw, L("done"));
    ctx.asm.releaseTemp(utcRaw);

    if (part === 0 || part === 1) {
      if (part === 0) {
        const year1900 = emitTmField(loaded.tmPtr, 20);
        const yearRaw = ctx.asm.temp();
        ctx.asm.addImm(yearRaw, year1900, 1900);
        ctx.asm.mov(out, yearRaw);
        ctx.asm.boxIntValue(out, out);
        ctx.asm.releaseTemp(yearRaw);
        ctx.asm.releaseTemp(year1900);
      } else {
        const monthRaw = emitTmField(loaded.tmPtr, 16);
        ctx.asm.mov(out, monthRaw);
        ctx.asm.boxIntValue(out, out);
        ctx.asm.releaseTemp(monthRaw);
      }
      ctx.asm.jump(L("done"));
    } else if (part === 2 || part === 3) {
      if (part === 2) {
        const dateRaw = emitTmField(loaded.tmPtr, 12);
        ctx.asm.mov(out, dateRaw);
        ctx.asm.boxIntValue(out, out);
        ctx.asm.releaseTemp(dateRaw);
      } else {
        const hourRaw = emitTmField(loaded.tmPtr, 8);
        ctx.asm.mov(out, hourRaw);
        ctx.asm.boxIntValue(out, out);
        ctx.asm.releaseTemp(hourRaw);
      }
      ctx.asm.jump(L("done"));
    } else if (part === 4 || part === 5) {
      if (part === 4) {
        const minRaw = emitTmField(loaded.tmPtr, 4);
        ctx.asm.mov(out, minRaw);
        ctx.asm.boxIntValue(out, out);
        ctx.asm.releaseTemp(minRaw);
      } else {
        const secRaw = emitTmField(loaded.tmPtr, 0);
        ctx.asm.mov(out, secRaw);
        ctx.asm.boxIntValue(out, out);
        ctx.asm.releaseTemp(secRaw);
      }
      ctx.asm.jump(L("done"));
    } else if (part === 7) {
      const dayRaw = emitTmField(loaded.tmPtr, 24);
      ctx.asm.mov(out, dayRaw);
      ctx.asm.boxIntValue(out, out);
      ctx.asm.releaseTemp(dayRaw);
      ctx.asm.jump(L("done"));
    }

    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(loaded.timePtr);
    ctx.asm.releaseTemp(loaded.tmPtr);
    ctx.asm.releaseTemp(split.ms);
    ctx.asm.releaseTemp(split.sec);
    ctx.asm.releaseTemp(msRaw);
    ctx.asm.releaseTemp(isInt);
    ctx.asm.releaseTemp(msVal);
    return out;
  }

  function emitAllocDateStringFromPtrLenStable(ptrReg: string, lenReg: string): string {
    const ptrKeepLabel = allocDateBss("fmt_ptr_keep", 8);
    const lenKeepLabel = allocDateBss("fmt_len_keep", 8);
    const ptrKeepPtr = ctx.asm.temp();
    const lenKeepPtr = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(ptrKeepPtr, ptrKeepLabel);
    ctx.asm.loadGlobalAddress(lenKeepPtr, lenKeepLabel);
    ctx.asm.storeFieldSlot(ptrKeepPtr, 0, ptrReg);
    ctx.asm.storeFieldSlot(lenKeepPtr, 0, lenReg);
    ctx.asm.releaseTemp(ptrKeepPtr);
    ctx.asm.releaseTemp(lenKeepPtr);

    const out = ctx.asm.temp();
    ctx.asm.allocHeap(out, 16);
    ctx.asm.initHeapHeader(out, HeapKind.String, 0, null, 0);

    const ptrReloadPtr = ctx.asm.temp();
    const lenReloadPtr = ctx.asm.temp();
    const ptrRaw = ctx.asm.temp();
    const lenRaw = ctx.asm.temp();
    ctx.asm.loadGlobalAddress(ptrReloadPtr, ptrKeepLabel);
    ctx.asm.loadGlobalAddress(lenReloadPtr, lenKeepLabel);
    ctx.asm.loadFromReg(ptrRaw, ptrReloadPtr, 0);
    ctx.asm.loadFromReg(lenRaw, lenReloadPtr, 0);
    ctx.asm.releaseTemp(ptrReloadPtr);
    ctx.asm.releaseTemp(lenReloadPtr);

    ctx.asm.storeFieldSlot(out, 24, lenRaw);
    const boxedLen = ctx.asm.temp();
    ctx.asm.boxIntValue(boxedLen, lenRaw);
    ctx.asm.storeHeapSlot(out, 0, boxedLen);
    ctx.asm.storeHeapSlot(out, 1, ptrRaw);
    ctx.asm.releaseTemp(boxedLen);
    ctx.asm.releaseTemp(lenRaw);
    ctx.asm.releaseTemp(ptrRaw);
    return out;
  }

  function emitNativeDateIntrinsicCall(
    node: Extract<IRNode, { kind: "Call" }>,
    symtab: Symtab,
  ): string | null {
    if (node.callee.kind !== "Identifier") return null;
    switch (node.callee.name) {
      case "__ntsc_time_now_native":
        return emitDateNowNative();
      case "__ntsc_time_nan_native":
        return emitDateNaNValue();
      case "__ntsc_time_parse_native":
        return emitDateParseNative(node.args, symtab);
      case "__ntsc_time_to_iso_native":
        return emitDateFormatNative(node.args, symtab, { kind: "iso" });
      case "__ntsc_time_to_utc_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "utc" });
      case "__ntsc_time_to_local_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "local" });
      case "__ntsc_time_to_date_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "date" });
      case "__ntsc_time_to_time_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "time" });
      case "__ntsc_time_to_locale_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "locale" });
      case "__ntsc_time_to_locale_date_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "localeDate" });
      case "__ntsc_time_to_locale_time_string_native":
        return emitDateFormatNative(node.args, symtab, { kind: "localeTime" });
      case "__ntsc_time_get_part_native":
        return emitDateGetPartNative(node.args, symtab);
      case "__ntsc_time_get_utc_full_year_native":
        return emitDateGetPartNativeConst(node.args, symtab, 0, 1);
      case "__ntsc_time_get_utc_month_native":
        return emitDateGetPartNativeConst(node.args, symtab, 1, 1);
      case "__ntsc_time_get_utc_date_native":
        return emitDateGetPartNativeConst(node.args, symtab, 2, 1);
      case "__ntsc_time_get_utc_hours_native":
        return emitDateGetPartNativeConst(node.args, symtab, 3, 1);
      case "__ntsc_time_get_utc_minutes_native":
        return emitDateGetPartNativeConst(node.args, symtab, 4, 1);
      case "__ntsc_time_get_utc_seconds_native":
        return emitDateGetPartNativeConst(node.args, symtab, 5, 1);
      case "__ntsc_time_get_utc_milliseconds_native":
        return emitDateGetPartNativeConst(node.args, symtab, 6, 1);
      case "__ntsc_time_get_utc_day_native":
        return emitDateGetPartNativeConst(node.args, symtab, 7, 1);
      case "__ntsc_time_get_full_year_native":
        return emitDateGetPartNativeConst(node.args, symtab, 0, 0);
      case "__ntsc_time_get_month_native":
        return emitDateGetPartNativeConst(node.args, symtab, 1, 0);
      case "__ntsc_time_get_date_native":
        return emitDateGetPartNativeConst(node.args, symtab, 2, 0);
      case "__ntsc_time_get_hours_native":
        return emitDateGetPartNativeConst(node.args, symtab, 3, 0);
      case "__ntsc_time_get_minutes_native":
        return emitDateGetPartNativeConst(node.args, symtab, 4, 0);
      case "__ntsc_time_get_seconds_native":
        return emitDateGetPartNativeConst(node.args, symtab, 5, 0);
      case "__ntsc_time_get_milliseconds_native":
        return emitDateGetPartNativeConst(node.args, symtab, 6, 0);
      case "__ntsc_time_get_day_native":
        return emitDateGetPartNativeConst(node.args, symtab, 7, 0);
      case "__ntsc_time_get_timezone_offset_native":
        return emitDateGetTimezoneOffsetNative(node.args, symtab);
      case "__ntsc_time_set_part_native":
        return emitDateSetPartNative(node.args, symtab);
      case "__ntsc_time_utc_from_parts_native":
        return emitDateFromPartsNative(node.args, symtab, 1);
      case "__ntsc_time_local_from_parts_native":
        return emitDateFromPartsNative(node.args, symtab, 0);
      default:
        return null;
    }
  }

  function resolveNativePerformanceCallSymbol(node: IRNode): string | null {
    if (
      node.kind !== "MemberAccess" ||
      node.object.kind !== "Identifier" ||
      typeof node.property !== "string" ||
      !ctx.nativePerformanceObjectNames.has(node.object.name)
    ) {
      return null;
    }
    switch (node.property) {
      case "now":
        return "__ntsc_perf_api_now";
      case "mark":
        return "__ntsc_perf_api_mark";
      case "measure":
        return "__ntsc_perf_api_measure";
      case "clearMarks":
        return "__ntsc_perf_api_clear_marks";
      case "clearMeasures":
        return "__ntsc_perf_api_clear_measures";
      case "getEntries":
        return "__ntsc_perf_api_get_entries";
      case "getEntriesByType":
        return "__ntsc_perf_api_get_entries_by_type";
      case "getEntriesByName":
        return "__ntsc_perf_api_get_entries_by_name";
      default:
        return null;
    }
  }

  function getObjectLiteralProperty(
    literal: IRObjectLiteral,
    key: string,
  ): IRNode | null {
    return literal.properties.find((property) => property.key === key)?.value ?? null;
  }

  function getStringLiteralValue(node: IRNode | null): string | null {
    return node?.kind === "StringLiteral" ? node.value : null;
  }

  function getObjectLiteralValue(node: IRNode | null): IRObjectLiteral | null {
    return node?.kind === "ObjectLiteral" ? node : null;
  }

  function getArrayElements(node: IRNode | null): IRNode[] {
    return node?.kind === "ArrayLiteral" ? node.elements : [];
  }

  function isClassLiteral(literal: IRObjectLiteral): boolean {
    return getStringLiteralValue(getObjectLiteralProperty(literal, "__classKind")) === "class";
  }

  function getHintObjectLiteral(slot: string): IRObjectLiteral | null {
    const hint = ctx.shapeHintBySlot.get(slot);
    if (!hint) return null;
    return {
      kind: "ObjectLiteral",
      properties: hint.properties.map((property) => ({
        key: property.key,
        value: property.value,
      })),
    };
  }

  function closureEnvironmentRoot(node: IRNode): boolean {
    let current = node;
    while (current.kind === "MemberAccess") current = current.object;
    return current.kind === "Identifier" && current.name === CLOSURE_ENVIRONMENT_NAME;
  }

  function getClassLiteralForNode(node: IRNode, symtab: Symtab, depth = 0): IRObjectLiteral | null {
    if (node.kind === "ObjectLiteral" && isClassLiteral(node)) {
      return node;
    }
    if ((node.kind === "Identifier" || node.kind === "MemberAccess") && node.localClass !== undefined) {
      const known = ctx.localClasses.get(node.localClass);
      if (known !== undefined) return known;
    }
    // `module.Class` (`class A extends http.Agent`): the property of a known
    // object literal (a module's default object) that holds the class.
    // `_env.outer.k` (a class captured by a closure) resolves through the
    // records' hints the same way.
    if (node.kind === "MemberAccess" && !node.computed && typeof node.property === "string" && depth < 4) {
      let holder: IRObjectLiteral | null = null;
      if (node.object.kind === "Identifier") {
        const holderSlot = symtab.get(node.object.name);
        holder = holderSlot ? getHintObjectLiteral(holderSlot) : null;
      } else if (node.object.kind === "MemberAccess") {
        const hint = getShapeHintForNode(ctx, node.object, symtab);
        holder = hint ? { kind: "ObjectLiteral", properties: hint.properties.map((property) => ({ key: property.key, value: property.value })) } : null;
      }
      if (!holder || isClassLiteral(holder)) return null;
      const value = getObjectLiteralProperty(holder, node.property);
      // An `Identifier` held by the closure's records names a binding of the
      // scope that created them (a captured parameter): it is not resolvable here.
      if (value?.kind === "Identifier" && closureEnvironmentRoot(node.object)) return null;
      return value ? getClassLiteralForNode(value, symtab, depth + 1) : null;
    }
    if (node.kind !== "Identifier") return null;
    const slot = symtab.get(node.name);
    if (!slot) return null;
    const literal = getHintObjectLiteral(slot);
    return literal && isClassLiteral(literal) ? literal : null;
  }

  function getExtendedClassLiteral(
    literal: IRObjectLiteral,
    symtab: Symtab,
  ): IRObjectLiteral | null {
    const extendsNode = getObjectLiteralProperty(literal, "__extends");
    if (!extendsNode || extendsNode.kind === "NullLiteral") return null;
    return getClassLiteralForNode(extendsNode, symtab);
  }

  function getClassMemberMetas(
    literal: IRObjectLiteral,
    key: "__instanceMembers" | "__staticMembers",
  ): IRObjectLiteral[] {
    return getArrayElements(getObjectLiteralProperty(literal, key))
      .flatMap((node) => (node.kind === "ObjectLiteral" ? [node] : []));
  }

  function getClassMemberMetaKind(member: IRObjectLiteral): string | null {
    return getStringLiteralValue(getObjectLiteralProperty(member, "kind"));
  }

  function getClassMemberMetaName(member: IRObjectLiteral): string | null {
    return getStringLiteralValue(getObjectLiteralProperty(member, "name"));
  }

  function getClassOwnPrototypeMethods(
    literal: IRObjectLiteral,
  ): Array<{ key: string; value: IRNode }> {
    return getObjectLiteralValue(getObjectLiteralProperty(literal, "__prototype"))?.properties ?? [];
  }

  function getClassOwnFieldMetas(
    literal: IRObjectLiteral,
    staticField: boolean,
  ): IRObjectLiteral[] {
    return getClassMemberMetas(
      literal,
      staticField ? "__staticMembers" : "__instanceMembers",
    ).filter((member) => getClassMemberMetaKind(member) === "field");
  }

  function getClassOwnStaticMethodMetas(
    literal: IRObjectLiteral,
  ): IRObjectLiteral[] {
    return getClassMemberMetas(literal, "__staticMembers")
      .filter((member) => getClassMemberMetaKind(member) === "method");
  }

  function allocUndefinedValue(): string {
    const reg = ctx.asm.temp();
    ctx.asm.emitUndefinedValue(reg);
    return reg;
  }

  function emitClassBoundEnv(
    thisReg: string,
    superReg: string | null,
    outerEnvReg: string | null,
  ): string {
    const ownedTemps: string[] = [];
    const resolvedSuper = superReg ?? (() => {
      const reg = allocUndefinedValue();
      ownedTemps.push(reg);
      return reg;
    })();
    const resolvedOuter = outerEnvReg ?? (() => {
      const reg = allocUndefinedValue();
      ownedTemps.push(reg);
      return reg;
    })();
    const envReg = emitObjectAllocFromRegs(ctx, [
      { key: "this", valueReg: thisReg },
      { key: "super", valueReg: resolvedSuper },
      { key: "outer", valueReg: resolvedOuter },
    ]);
    for (const reg of ownedTemps) {
      ctx.asm.releaseTemp(reg);
    }
    return envReg;
  }

  function pinUndefined(): void {
    const undef = allocUndefinedValue();
    ctx.asm.push(undef);
    ctx.asm.releaseTemp(undef);
  }

  /**
   * Stack [..., this, super, raw] -> [..., this, super, raw, env]: `raw` bound to an env
   * {this, super, outer: raw's environment}. The values stay on the stack and
   * each one is read (`peekStack`) only for the store that needs it: at most
   * three temps, whatever the caller holds — ARMv7's pool has four, and holding
   * the inputs in registers handed a live one back (a derived class then ran
   * its base constructor).
   */
  function emitPinnedMethodEnvironment(): void {
    const env = emitAllocEmptyObject(["this", "super", "outer"]);
    pinTemp(env.reg); // [this, super, raw, env]
    const storeFromStack = (key: string, depth: number): void => {
      const object = ctx.asm.temp();
      ctx.asm.peekStack(object, 0);
      const value = ctx.asm.temp();
      ctx.asm.peekStack(value, depth);
      emitStoreObjectProperty(object, env.slotIndexByKey, key, value);
      ctx.asm.releaseTemp(value);
      ctx.asm.releaseTemp(object);
    };
    storeFromStack("this", 3);
    storeFromStack("super", 2);
    {
      const object = ctx.asm.temp();
      ctx.asm.peekStack(object, 0);
      const raw = ctx.asm.temp();
      ctx.asm.peekStack(raw, 1);
      const outer = ctx.asm.temp();
      ctx.asm.loadHeapSlot(outer, raw, 1);
      emitStoreObjectProperty(object, env.slotIndexByKey, "outer", outer);
      ctx.asm.releaseTemp(outer);
      ctx.asm.releaseTemp(raw);
      ctx.asm.releaseTemp(object);
    }
  }

  function emitBindPinnedClosure(receiverOnly = false): string {
    if (receiverOnly) {
      const self = ctx.asm.temp();
      ctx.asm.peekStack(self, 2);
      pinTemp(self);
    } else {
      emitPinnedMethodEnvironment();
    }
    const bound = ctx.asm.allocVarReg();
    ctx.asm.allocHeap(bound, 16);
    ctx.asm.initHeapHeader(bound, HeapKind.Function, 0, null, FUNCTION_SLOTS);
    {
      const raw = ctx.asm.temp();
      ctx.asm.peekStack(raw, 1);
      const code = ctx.asm.temp();
      ctx.asm.loadHeapSlot(code, raw, 0);
      ctx.asm.storeHeapSlot(bound, 0, code);
      ctx.asm.releaseTemp(code);
      ctx.asm.releaseTemp(raw);
      const object = ctx.asm.temp();
      ctx.asm.peekStack(object, 0);
      ctx.asm.storeHeapSlot(bound, 1, object);
      ctx.asm.releaseTemp(object);
    }
    dropPinned(4);
    return bound;
  }

  function emitBindClosureNode(
    closureNode: IRNode | null,
    thisReg: string,
    superReg: string | null,
    symtab: Symtab,
  ): string | null {
    if (!closureNode || closureNode.kind === "NullLiteral") return null;
    ctx.asm.push(thisReg);
    if (superReg) ctx.asm.push(superReg);
    else pinUndefined();
    pinTemp(ctx.emitExpr(closureNode, symtab));
    return emitBindPinnedClosure();
  }

  /**
   * A class method value called without a receiver (`m()`, `m.call(t)`,
   * `m.apply(t, xs)`) is bound here to the explicit `this` (undefined without
   * one), as `obj.m()` binds its receiver: its body reads `this` from the bound
   * environment, which an unbound method does not have.
   */
  function emitBindUnboundClassMethod(closureSlot: string, thisSlot: string | null, symtab: Symtab): void {
    const id = ctx.ifLabelCounter++;
    const done = `.L_unbound_method_done_${id}`;
    const flag = ctx.asm.temp();
    const scratch = ctx.asm.temp();
    const callee = ctx.asm.temp();
    loadSlot(ctx, callee, closureSlot);
    ctx.asm.isRefValue(flag, callee);
    ctx.asm.jumpIfZero(flag, done);
    ctx.asm.loadHeapKind(flag, callee);
    ctx.asm.movImm(scratch, HeapKind.Function);
    ctx.asm.cmp(flag, flag, scratch, "strictEq");
    ctx.asm.jumpIfZero(flag, done);
    ctx.asm.loadHeapFlags(flag, callee);
    ctx.asm.movImm(scratch, FunctionHeapFlags.ClassMethod);
    ctx.asm.and(flag, flag, scratch);
    ctx.asm.jumpIfZero(flag, done);
    ctx.asm.releaseTemp(callee);
    ctx.asm.releaseTemp(scratch);
    ctx.asm.releaseTemp(flag);
    const receiverSlot = allocFrameSlot(ctx);
    const receiver = ctx.asm.temp();
    if (thisSlot !== null) loadSlot(ctx, receiver, thisSlot);
    else ctx.asm.emitUndefinedValue(receiver);
    storeSlot(ctx, receiverSlot, receiver);
    ctx.asm.releaseTemp(receiver);
    loadSlot(ctx, ctx.asm.arg(0), closureSlot);
    loadSlot(ctx, ctx.asm.arg(1), receiverSlot);
    ctx.runtimeMethodEnvironmentUsed = true;
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.methodEnvironment);
    const environment = ctx.asm.temp();
    ctx.asm.mov(environment, ctx.asm.returnReg);
    const rawClosure = ctx.asm.temp();
    loadSlot(ctx, rawClosure, closureSlot);
    const bound = emitBoundClosureValue(ctx, rawClosure, environment);
    ctx.asm.releaseTemp(rawClosure);
    ctx.asm.releaseTemp(environment);
    storeSlot(ctx, closureSlot, bound);
    ctx.asm.releaseTemp(bound);
    ctx.asm.emitLabel(done);
  }

  let classMethodsPresent: boolean | null = null;
  function programHasClassMethods(): boolean {
    if (classMethodsPresent === null) {
      classMethodsPresent = false;
      for (const name of ctx.functionNames) {
        if (name.startsWith("__class_method_")) {
          classMethodsPresent = true;
          break;
        }
      }
    }
    return classMethodsPresent;
  }

  /** `_env`, or `_env.outer...outer`: the environment records a method body reaches. */
  function isEnvRecordChain(node: IRNode): boolean {
    // An async function keeps its record in a variable of its own across an await.
    if (node.kind === "Identifier") return node.name === "_env" || node.name === ASYNC_ENV_LOCAL;
    return node.kind === "MemberAccess" && !node.computed && node.property === "outer" && isEnvRecordChain(node.object);
  }

  /** `super` as lowered: the `super` slot of the method's bound record (`_env.super`, or through `outer` in an arrow). */
  function isLoweredSuperAccess(node: IRNode | null | undefined): boolean {
    return (
      !!node &&
      node.kind === "MemberAccess" &&
      !node.computed &&
      node.property === "super" &&
      isEnvRecordChain(node.object)
    );
  }

  /** The `this` of the same record as a lowered `super` access. */
  function superAccessThis(node: IRNode): IRNode {
    return { ...(node as Extract<IRNode, { kind: "MemberAccess" }>), property: "this" };
  }

  /**
   * The environment of a call `receiver.m(...)`, in a frame slot: the function's own, or for a class method what
   * `ntsc_method_environment` gives, the receiver itself without a call when the method takes only that. The caller has
   * already saved the function in its frame. With `keepReceiver`, the slot has the receiver when what was read is no function.
   */
  function emitMethodCallEnvironment(
    calleeReg: string,
    receiverSourceReg: string,
    superThisSlot: string | null,
    keepReceiver: boolean,
  ): string {
    const envSlot = allocFrameSlot(ctx);
    const receiverReg = ctx.asm.allocVarReg();
    ctx.asm.mov(receiverReg, receiverSourceReg);
    ctx.asm.releaseTemp(receiverSourceReg);
    if (superThisSlot) {
      // `super.m(...)`: the method comes from the home's table, the receiver is
      // the calling method's own `this` (read before any temp was live).
      loadSlot(ctx, receiverReg, superThisSlot);
    }
    const callee = ctx.asm.allocVarReg();
    ctx.asm.mov(callee, calleeReg);
    const held = [calleeReg, receiverReg, callee];
    const environment = allocTempReg(held);
    const flags = allocTempReg([...held, environment.reg]);
    const id = ctx.ifLabelCounter++;
    const L = (name: string): string => `.L_method_call_${name}_${id}`;
    ctx.asm.jumpIfKind(callee, HeapKind.Function, L("function"));
    if (keepReceiver) storeSlot(ctx, envSlot, receiverReg);
    ctx.asm.jump(L("done"));
    ctx.asm.emitLabel(L("function"));
    // An ordinary function stored in a property keeps its own environment.
    ctx.asm.loadHeapSlot(environment.reg, callee, 1);
    ctx.asm.loadHeapFlags(flags.reg, callee);
    ctx.asm.andImm(flags.reg, flags.reg, FunctionHeapFlags.ClassMethod | FunctionHeapFlags.ReceiverEnvironment);
    ctx.asm.jumpIfZero(flags.reg, L("chosen"), "conditional");
    ctx.asm.mov(environment.reg, receiverReg);
    ctx.asm.andImm(flags.reg, flags.reg, FunctionHeapFlags.ReceiverEnvironment);
    ctx.asm.jumpIfNonZero(flags.reg, L("chosen"));
    ctx.runtimeMethodEnvironmentUsed = true;
    ctx.asm.mov(ctx.asm.arg(0), callee);
    ctx.asm.mov(ctx.asm.arg(1), receiverReg);
    ctx.asm.call(RUNTIME_CORE_SYMBOLS.methodEnvironment);
    ctx.asm.mov(environment.reg, ctx.asm.returnReg);
    ctx.asm.emitLabel(L("chosen"));
    storeSlot(ctx, envSlot, environment.reg);
    ctx.asm.emitLabel(L("done"));
    ctx.asm.releaseTemp(flags.reg);
    releaseSkippedTemps(flags.extras);
    ctx.asm.releaseTemp(environment.reg);
    releaseSkippedTemps(environment.extras);
    ctx.asm.releaseTemp(callee);
    ctx.asm.releaseTemp(receiverReg);
    return envSlot;
  }

  function branchOnFieldShape(
    objectReg: string,
    keys: readonly string[],
    presence: ReadonlyArray<{ wordOffset: number; bit: number } | null>,
    kind: "field" | "store",
  ): { fastLabel: string; doneLabel: string } {
    const failure = `.L_typed_shape_not_ref_${ctx.ifLabelCounter++}`;
    const id = ctx.ifLabelCounter++;
    const fastLabel = `.L_typed_${kind}_shape_ok_${id}`;
    emitTypedLayoutBranch(ctx, objectReg, keys, presence, fastLabel, failure);
    ctx.asm.emitLabel(failure);
    return { fastLabel, doneLabel: `.L_typed_${kind}_shape_done_${id}` };
  }

  function emitLoadFieldFromObjectReg(
    node: Extract<IRNode, { kind: "LoadField" }>,
    objectReg: string,
    symtab: Symtab,
  ): string {
    if (node.object.kind === "Identifier") {
      const slot = symtab.get(node.object.name);
      if (slot && ctx.dynamicShapeSlots.has(slot)) {
        return emitPropertyRead(ctx, null, node.object, node.field, symtab, {
          objectReg,
          forceStringKey: true,
        });
      }
    }
    if (node.shapeKeys && node.shapeKeys.length > 0) {
      // Resolved from a structural type: the fixed offset holds only for this
      // layout's shape; another object is read by name (KNOWN_ISSUES §178).
      const out = ctx.asm.temp();
      const { fastLabel, doneLabel } = branchOnFieldShape(objectReg, node.shapeKeys, node.shapePresence ?? [], "field");
      const slow = emitFallbackPropertyRead(ctx, null, objectReg, node.object, node.field, symtab, { forceStringKey: true });
      ctx.asm.mov(out, slow);
      ctx.asm.releaseTemp(slow);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(fastLabel);
      const fast = emitLoadFieldAtOffset(node, objectReg);
      ctx.asm.mov(out, fast);
      ctx.asm.releaseTemp(fast);
      ctx.asm.emitLabel(doneLabel);
      return out;
    }
    return emitLoadFieldAtOffset(node, objectReg);
  }

  /** The typed read itself: the slot at the field's offset (undefined when an optional field is absent). */
  function emitLoadFieldAtOffset(
    node: Extract<IRNode, { kind: "LoadField" }>,
    objectReg: string,
  ): string {
    const out = ctx.asm.temp();
    if (
      node.optional &&
      typeof node.presenceWordOffset === "number" &&
      typeof node.presenceBit === "number"
    ) {
      const present = ctx.asm.temp();
      ctx.asm.testPresenceBit(
        present,
        objectReg,
        node.presenceWordOffset,
        node.presenceBit,
      );
      const id = ctx.ifLabelCounter++;
      const presentLabel = `.L_typed_field_present_${id}`;
      const doneLabel = `.L_typed_field_done_${id}`;
      ctx.asm.jumpIfNonZero(present, presentLabel);
      ctx.asm.emitUndefinedValue(out);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(presentLabel);
      ctx.asm.loadFieldSlot(out, objectReg, node.fieldOffset);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.releaseTemp(present);
    } else {
      ctx.asm.loadFieldSlot(out, objectReg, node.fieldOffset);
    }
    return out;
  }

  function emitPropertyIncDec(
    node: Extract<IRNode, { kind: "PrefixIncDec" | "PostfixIncDec" }>,
    symtab: Symtab,
  ): string {
    if (node.target.kind !== "MemberAccess") {
      throw new Error("[emit] Property update requires a member target");
    }
    const target = node.target;
    // Keep the receiver and expression result in frame slots: the number
    // fallback and property helpers may recycle/clobber temporary registers.
    const receiverSlot = allocFrameSlot(ctx);
    const resultSlot = allocFrameSlot(ctx);
    const oldValueSlot = node.kind === "PostfixIncDec" ? resultSlot : allocFrameSlot(ctx);
    const keySlot = typeof target.property !== "string" &&
      target.property.kind !== "StringLiteral" && target.property.kind !== "Literal"
      ? allocFrameSlot(ctx)
      : null;
    const receiver = ctx.emitExpr(target.object, symtab);
    storeSlot(ctx, receiverSlot, receiver);
    ctx.asm.releaseTemp(receiver);
    if (keySlot && typeof target.property !== "string") {
      const key = ctx.emitExpr(target.property, symtab);
      storeSlot(ctx, keySlot, key);
      ctx.asm.releaseTemp(key);
    }
    const readReceiver = ctx.asm.temp();
    loadSlot(ctx, readReceiver, receiverSlot);
    const readKey = keySlot ? allocTempReg([readReceiver]) : null;
    if (readKey) loadSlot(ctx, readKey.reg, keySlot!);
    const loaded = emitPropertyRead(ctx, target, target.object, target.property, symtab, {
      objectReg: readReceiver,
      keyValueReg: readKey?.reg,
    });
    storeSlot(ctx, oldValueSlot, loaded);
    ctx.asm.releaseTemp(loaded);
    if (readKey) {
      ctx.asm.releaseTemp(readKey.reg);
      releaseSkippedTemps(readKey.extras);
    }
    ctx.asm.releaseTemp(readReceiver);
    const oldValue = ctx.asm.temp();
    loadSlot(ctx, oldValue, oldValueSlot);

    const one = allocTempReg([oldValue]);
    ctx.asm.movImm(one.reg, 1);
    ctx.asm.boxIntValue(one.reg, one.reg);
    const updated = allocTempReg([oldValue, one.reg]);
    const op = node.op === "inc" ? "add" : "sub";
    const emitSlow = (): void => {
      ctx.runtimeNumberHelpersUsed = true;
      // Postfix returns ToNumber(oldValue), including NaN for an absent array
      // element. Preserve Number values directly; never reconstruct from the
      // updated value (which loses information for Infinity and fractions).
      loadSlot(ctx, oldValue, oldValueSlot);
      const numeric = emitRuntimeValueCall("ntsc_number_from_value_runtime", [oldValue]);
      storeSlot(ctx, oldValueSlot, numeric);
      ctx.asm.releaseTemp(numeric);
      loadSlot(ctx, oldValue, oldValueSlot);
      ctx.asm.movImm(one.reg, 1);
      ctx.asm.boxIntValue(one.reg, one.reg);
      const value = emitRuntimeNumberMathCall(`ntsc_number_${op}_runtime`, [oldValue, one.reg]);
      ctx.asm.mov(updated.reg, value);
      ctx.asm.releaseTemp(value);
    };
    if (numberFastPathOn && !ctx.rawLaneActive) {
      emitBinaryIntFastPath(op, oldValue, one.reg, updated.reg, emitSlow, {
        leftIsTaggedInt: false,
        rightIsTaggedInt: true,
      });
    } else {
      emitSlow();
    }
    if (node.kind === "PrefixIncDec") storeSlot(ctx, resultSlot, updated.reg);
    ctx.asm.releaseTemp(oldValue);
    ctx.asm.releaseTemp(one.reg);
    releaseSkippedTemps(one.extras);

    // Restoring global slots may use a builder scratch register that aliases
    // the updated value. Keep it stable until receiver and key are ready.
    ctx.asm.pushAligned(updated.reg);
    const restoredReceiver = allocTempReg([updated.reg]);
    loadSlot(ctx, restoredReceiver.reg, receiverSlot);
    const writeKey = keySlot ? allocTempReg([updated.reg, restoredReceiver.reg]) : null;
    if (writeKey) loadSlot(ctx, writeKey.reg, keySlot!);
    ctx.asm.popAligned(updated.reg);
    emitPropertyWrite(ctx, target, target.object, target.property, symtab, updated.reg, {
      objectReg: restoredReceiver.reg,
      keyValueReg: writeKey?.reg,
    });
    if (writeKey) {
      ctx.asm.releaseTemp(writeKey.reg);
      releaseSkippedTemps(writeKey.extras);
    }
    ctx.asm.releaseTemp(restoredReceiver.reg);
    releaseSkippedTemps(restoredReceiver.extras);
    ctx.asm.releaseTemp(updated.reg);
    releaseSkippedTemps(updated.extras);
    const out = ctx.asm.temp();
    loadSlot(ctx, out, resultSlot);
    return out;
  }

  function compoundBinaryOp(op: Exclude<AssignOp, "assign">): IRBinary["op"] {
    switch (op) {
      case "addAssign": return "add";
      case "subAssign": return "sub";
      case "mulAssign": return "mul";
      case "divAssign": return "div";
      case "modAssign": return "mod";
      case "powAssign": return "pow";
      case "bandAssign": return "band";
      case "borAssign": return "bor";
      case "bxorAssign": return "bxor";
      case "shlAssign": return "shl";
      case "shrAssign": return "shr";
      case "ushrAssign": return "ushr";
    }
  }

  function emitStagedCompoundBinary(
    op: Exclude<AssignOp, "assign">,
    oldSlot: string,
    rhsSlot: string,
    symtab: Symtab,
  ): string {
    const id = ctx.ifLabelCounter++;
    const oldName = `__ntsc_compound_old_${id}`;
    const rhsName = `__ntsc_compound_rhs_${id}`;
    const stagedSymtab: Symtab = {
      get(name) {
        if (name === oldName) return oldSlot;
        if (name === rhsName) return rhsSlot;
        return symtab.get(name);
      },
    };
    return emitExpr(operationNode(compoundBinaryOp(op), { kind: "Identifier", name: oldName }, { kind: "Identifier", name: rhsName }), stagedSymtab);
  }

  /** The object and the key of a member that is written later, each evaluated once, in the frame. */
  function stageMember(target: Extract<IRNode, { kind: "MemberAccess" }>, symtab: Symtab): { receiverSlot: string; keySlot: string | null } {
    const receiverSlot = allocFrameSlot(ctx);
    const keySlot = typeof target.property === "string" ? null : allocFrameSlot(ctx);
    const receiver = emitExpr(target.object, symtab);
    storeSlot(ctx, receiverSlot, receiver);
    ctx.asm.releaseTemp(receiver);
    if (keySlot !== null && typeof target.property !== "string") {
      const key = emitExpr(target.property, symtab);
      storeSlot(ctx, keySlot, key);
      ctx.asm.releaseTemp(key);
    }
    return { receiverSlot, keySlot };
  }

  /** Writes the member `stageMember` left in the frame; the result is the value, read again. */
  function writeStagedMember(
    target: Extract<IRNode, { kind: "MemberAccess" }>,
    receiverSlot: string,
    keySlot: string | null,
    resultSlot: string,
    symtab: Symtab,
  ): string {
    const writeValue = ctx.asm.temp();
    loadSlot(ctx, writeValue, resultSlot);
    ctx.asm.pushAligned(writeValue);
    const writeReceiver = allocTempReg([writeValue]);
    loadSlot(ctx, writeReceiver.reg, receiverSlot);
    const writeKey = keySlot !== null ? allocTempReg([writeValue, writeReceiver.reg]) : null;
    if (writeKey !== null) loadSlot(ctx, writeKey.reg, keySlot!);
    ctx.asm.popAligned(writeValue);
    emitPropertyWrite(ctx, target, target.object, target.property, symtab, writeValue, {
      objectReg: writeReceiver.reg,
      keyValueReg: writeKey?.reg,
    });
    if (writeKey !== null) {
      ctx.asm.releaseTemp(writeKey.reg);
      releaseSkippedTemps(writeKey.extras);
    }
    ctx.asm.releaseTemp(writeReceiver.reg);
    releaseSkippedTemps(writeReceiver.extras);
    ctx.asm.releaseTemp(writeValue);
    const result = ctx.asm.temp();
    loadSlot(ctx, result, resultSlot);
    return result;
  }

  function emitMemberCompoundAssignment(
    node: Extract<IRNode, { kind: "Assignment" }>,
    symtab: Symtab,
  ): string {
    if (node.target.kind !== "MemberAccess" || node.op === "assign") {
      throw new Error("[emit] Compound property assignment requires a member target");
    }
    const target = node.target;
    const { receiverSlot, keySlot } = stageMember(target, symtab);
    const oldSlot = allocFrameSlot(ctx);
    const rhsSlot = allocFrameSlot(ctx);
    const resultSlot = allocFrameSlot(ctx);

    const readReceiver = ctx.asm.temp();
    loadSlot(ctx, readReceiver, receiverSlot);
    const readKey = keySlot !== null ? allocTempReg([readReceiver]) : null;
    if (readKey !== null) loadSlot(ctx, readKey.reg, keySlot!);
    const oldValue = emitPropertyRead(ctx, target, target.object, target.property, symtab, {
      objectReg: readReceiver,
      keyValueReg: readKey?.reg,
    });
    storeSlot(ctx, oldSlot, oldValue);
    ctx.asm.releaseTemp(oldValue);
    if (readKey !== null) {
      ctx.asm.releaseTemp(readKey.reg);
      releaseSkippedTemps(readKey.extras);
    }
    ctx.asm.releaseTemp(readReceiver);

    const rhs = emitExpr(node.value, symtab);
    storeSlot(ctx, rhsSlot, rhs);
    ctx.asm.releaseTemp(rhs);
    const updated = emitStagedCompoundBinary(node.op, oldSlot, rhsSlot, symtab);
    storeSlot(ctx, resultSlot, updated);
    ctx.asm.releaseTemp(updated);

    return writeStagedMember(target, receiverSlot, keySlot, resultSlot, symtab);
  }

  function emitInvokeClosure(
    closureReg: string,
    args: readonly IRNode[],
    symtab: Symtab,
  ): string {
    // A closure vai para um slot do frame ANTES de avaliar os args: a avaliacao
    // aloca var regs (propriedades, concat) e, com poucos var regs fisicos
    // (armv7: 3), o registrador da closure e reciclado/spillado e nao volta antes
    // do `blx` — era `blx <objeto de heap>` em Box.grow no P2. Recarregar do
    // frame e o que o resto do emitter ja faz com receivers.
    const closureSlot = allocFrameSlot(ctx);
    storeSlot(ctx, closureSlot, closureReg);
    const argSlots = prepareCallArgumentSlots(args, symtab, args.length);
    const closureStable = ctx.asm.allocVarReg();
    loadSlot(ctx, closureStable, closureSlot);
    const codeAddr = ctx.asm.allocVarReg();
    ctx.asm.loadHeapSlot(codeAddr, closureStable, 0);
    emitPreparedTsCall(
      argSlots,
      () => ctx.asm.loadHeapSlot(ctx.asm.arg(0), closureStable, 1),
      () => ctx.asm.callReg(codeAddr),
      true,
      ctx.callInfoUsed ? { thisSlot: null, argc: args.length } : undefined,
    );
    ctx.asm.releaseTemp(codeAddr);
    ctx.asm.releaseTemp(closureStable);
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function collectInstanceKeys(
    literal: IRObjectLiteral,
    symtab: Symtab,
  ): string[] {
    const keys: string[] = [];
    const seen = new Set<string>();
    const baseLiteral = getExtendedClassLiteral(literal, symtab);
    if (baseLiteral) {
      for (const key of collectInstanceKeys(baseLiteral, symtab)) {
        if (seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
      }
    }
    for (const member of getClassOwnFieldMetas(literal, false)) {
      const key = getClassMemberMetaName(member);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    for (const property of getClassOwnPrototypeMethods(literal)) {
      if (seen.has(property.key)) continue;
      seen.add(property.key);
      keys.push(property.key);
    }
    return keys;
  }

  function collectStaticKeys(
    literal: IRObjectLiteral,
    symtab: Symtab,
  ): string[] {
    const keys: string[] = [];
    const seen = new Set<string>();
    const baseLiteral = getExtendedClassLiteral(literal, symtab);
    if (baseLiteral) {
      for (const key of collectStaticKeys(baseLiteral, symtab)) {
        if (seen.has(key)) continue;
        seen.add(key);
        keys.push(key);
      }
    }
    for (const member of getClassOwnFieldMetas(literal, true)) {
      const key = getClassMemberMetaName(member);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    for (const member of getClassOwnStaticMethodMetas(literal)) {
      const key = getClassMemberMetaName(member);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    return keys;
  }

  function setOrReplaceEntry(
    entries: Array<{ key: string; valueReg: string }>,
    key: string,
    valueReg: string,
  ): void {
    const existingIndex = entries.findIndex((entry) => entry.key === key);
    if (existingIndex >= 0) {
      entries.splice(existingIndex, 1);
    }
    entries.push({ key, valueReg });
  }

  function getClassStaticSlotIndex(
    literal: IRObjectLiteral,
    key: string,
    symtab: Symtab,
  ): number | null {
    const staticKeys = collectStaticKeys(literal, symtab);
    const index = staticKeys.indexOf(key);
    if (index < 0) return null;
    return 7 + index;
  }

  function emitLoadClassStaticKey(
    classReg: string,
    literal: IRObjectLiteral,
    key: string,
    symtab: Symtab,
  ): string {
    const slotIndex = getClassStaticSlotIndex(literal, key, symtab);
    if (slotIndex == null) {
      return emitPropertyRead(
        ctx,
        null,
        { kind: "Identifier", name: "__class_static__", loc: literal.loc },
        key,
        symtab,
        { objectReg: classReg },
      );
    }
    const out = ctx.asm.temp();
    ctx.asm.loadHeapSlot(out, classReg, slotIndex);
    return out;
  }

  /**
   * Stack-pinned values for code that calls the runtime between uses: pool
   * temps do not survive a call and are only reclaimed in LIFO order, so the
   * values live on the stack and every temp is released newest first.
   * Returns the top `count` values (top first) and leaves the stack unchanged.
   */
  function peekPinnedValues(count: number): string[] {
    const regs: string[] = [];
    for (let i = 0; i < count; i++) {
      const reg = ctx.asm.temp();
      ctx.asm.pop(reg);
      regs.push(reg);
    }
    for (let i = count - 1; i >= 0; i--) ctx.asm.push(regs[i]!);
    return regs;
  }

  function releasePeekedValues(regs: readonly string[]): void {
    for (let i = regs.length - 1; i >= 0; i--) ctx.asm.releaseTemp(regs[i]!);
  }

  /** Pushes `reg` (a temp) and releases it. */
  function pinTemp(reg: string): void {
    ctx.asm.push(reg);
    ctx.asm.releaseTemp(reg);
  }

  /** Discards the top `count` stack values. */
  function dropPinned(count: number): void {
    ctx.asm.dropPushed(count);
  }

  /**
   * Stack [..., this] (left as found): the constructor chain bound to that
   * `this`, each with its parent's as `super`, or null without a constructor.
   * Every intermediate waits on the stack, so the recursion holds no register
   * across a level. Each constructor is the one the class object holds (made
   * with the class, so its environment is the class's): level `depth` is the
   * instance's `__class` followed `depth` times through `__extends`.
   */
  function emitBindPinnedConstructorChain(
    literal: IRObjectLiteral | null,
    symtab: Symtab,
    classSlot: number,
    depth: number,
  ): string | null {
    if (!literal) return null;
    const ctorNode = getObjectLiteralProperty(literal, "__constructor");
    if (!ctorNode || ctorNode.kind === "NullLiteral") return null;
    const self = ctx.asm.temp();
    ctx.asm.peekStack(self, 0);
    pinTemp(self); // [..., this, this]
    // One that takes only its receiver calls no `super`.
    const receiverOnly = receiverConstructor(literal) !== null;
    const parent = receiverOnly ? null : emitBindPinnedConstructorChain(getExtendedClassLiteral(literal, symtab), symtab, classSlot, depth + 1);
    if (parent) pinTemp(parent);
    else pinUndefined(); // [..., this, this, super]
    const ctor = ctx.asm.temp();
    ctx.asm.peekStack(ctor, 1);
    ctx.asm.loadHeapSlot(ctor, ctor, classSlot);
    for (let level = 0; level < depth; level++) ctx.asm.loadHeapSlot(ctor, ctor, CLASS_OBJECT_EXTENDS_SLOT);
    ctx.asm.loadHeapSlot(ctor, ctor, CLASS_OBJECT_CONSTRUCTOR_SLOT);
    pinTemp(ctor); // [..., this, this, super, raw]
    return emitBindPinnedClosure(receiverOnly);
  }

  /** What `new` calls with nothing but the instance: the constructor of the class, or the one behind those that only pass on their arguments. */
  function constructorOfNew(literal: IRObjectLiteral, given: number, symtab: Symtab): string | null {
    for (let at: IRObjectLiteral | null = literal; at !== null; at = getExtendedClassLiteral(at, symtab)) {
      const own = receiverConstructor(at);
      if (own !== null) return own;
      const node = getObjectLiteralProperty(at, "__constructor"), taken = node?.kind === "Closure" ? ctx.passingConstructors.get(node.functionName) : undefined;
      if (taken === undefined || taken !== null && taken !== given) return null;
    }
    return null;
  }

  /** The class's own constructor when it takes only its receiver (`receiver-members.ts`). */
  function receiverConstructor(literal: IRObjectLiteral): string | null {
    const node = getObjectLiteralProperty(literal, "__constructor");
    return node?.kind === "Closure" && ctx.receiverMembers.has(node.functionName) ? node.functionName : null;
  }

  function emitAllocEmptyObject(
    keys: readonly string[],
  ): { reg: string; slotIndexByKey: Map<string, number> } {
    return {
      reg: emitUndefinedObject(ctx, keys),
      slotIndexByKey: new Map(keys.map((key, index) => [key, index])),
    };
  }

  function emitStoreObjectProperty(
    objectReg: string,
    slotIndexByKey: Map<string, number>,
    key: string,
    valueReg: string,
  ): void {
    const index = slotIndexByKey.get(key);
    if (typeof index !== "number") return;
    ctx.asm.storeHeapSlot(objectReg, index, valueReg);
  }

  /** A class method's closure (it has the home slot): `__class_method_*`. */
  function isClassMethodClosureNode(node: IRNode): boolean {
    return node.kind === "Closure" && node.functionName.startsWith("__class_method_");
  }

  /** Own prototype methods of a class, one per key (a later definition wins), in first-definition order. */
  function getClassOwnMethodsByKey(literal: IRObjectLiteral): Array<{ key: string; value: IRNode }> {
    const byKey = new Map<string, IRNode>();
    for (const property of getClassOwnPrototypeMethods(literal)) byKey.set(property.key, property.value);
    return [...byKey.entries()].map(([key, value]) => ({ key, value }));
  }

  /**
   * Every instance method key of a class: the base's first, then its own new
   * ones. The order is the layout of the class's `__methods` table.
   */
  function collectMethodKeys(literal: IRObjectLiteral, symtab: Symtab): string[] {
    const keys: string[] = [];
    const seen = new Set<string>();
    const baseLiteral = getExtendedClassLiteral(literal, symtab);
    if (baseLiteral) {
      for (const key of collectMethodKeys(baseLiteral, symtab)) {
        seen.add(key);
        keys.push(key);
      }
    }
    for (const property of getClassOwnMethodsByKey(literal)) {
      if (seen.has(property.key)) continue;
      seen.add(property.key);
      keys.push(property.key);
    }
    return keys;
  }

  /** Slot of `__methods` in a class object (after the statics and `__super`). */
  function classMethodsSlotIndex(literal: IRObjectLiteral, symtab: Symtab): number {
    return 8 + collectStaticKeys(literal, symtab).length;
  }

  /**
   * Once per class (not per instance): the own methods' closures in
   * `__prototype`, each with its home `super` (the base's `__methods`), and
   * `__methods`, the table every instance copies (inherited methods, then the
   * own ones over them). The class object is the pinned top of the stack.
   */
  function emitClassMethodTables(
    literal: IRObjectLiteral,
    baseLiteral: IRObjectLiteral | null,
    classSlots: Map<string, number>,
    peekPinnedClass: () => string,
    symtab: Symtab,
  ): void {
    const own = getClassOwnMethodsByKey(literal);
    const ownKeys = own.map((property) => property.key);
    const homeSlot = allocFrameSlot(ctx);
    {
      const home = ctx.asm.temp();
      if (baseLiteral) {
        const liveClass = peekPinnedClass();
        ctx.asm.loadHeapSlot(home, liveClass, classSlots.get("__extends")!);
        ctx.asm.loadHeapSlot(home, home, classMethodsSlotIndex(baseLiteral, symtab));
        storeSlot(ctx, homeSlot, home);
        ctx.asm.releaseTemp(home);
        ctx.asm.releaseTemp(liveClass);
      } else {
        ctx.asm.emitUndefinedValue(home);
        storeSlot(ctx, homeSlot, home);
        ctx.asm.releaseTemp(home);
      }
    }
    const protoSlot = allocFrameSlot(ctx);
    const proto = emitAllocEmptyObject(ownKeys);
    storeSlot(ctx, protoSlot, proto.reg);
    ctx.asm.releaseTemp(proto.reg);
    for (const property of own) {
      const fn = ctx.emitExpr(property.value, symtab);
      if (isClassMethodClosureNode(property.value)) {
        const home = ctx.asm.temp();
        loadSlot(ctx, home, homeSlot);
        ctx.asm.storeHeapSlot(fn, CLASS_METHOD_HOME_SLOT, home);
        ctx.asm.releaseTemp(home);
      }
      const object = ctx.asm.temp();
      loadSlot(ctx, object, protoSlot);
      emitStoreObjectProperty(object, proto.slotIndexByKey, property.key, fn);
      ctx.asm.releaseTemp(object);
      ctx.asm.releaseTemp(fn);
    }
    {
      const liveClass = peekPinnedClass();
      const object = ctx.asm.temp();
      loadSlot(ctx, object, protoSlot);
      emitStoreObjectProperty(liveClass, classSlots, "__prototype", object);
      ctx.asm.releaseTemp(object);
      ctx.asm.releaseTemp(liveClass);
    }
    const methodKeys = collectMethodKeys(literal, symtab);
    // Every key is the base's or an own one: the two copies fill it, and nothing between them allocates.
    const table = emitUnfilledObject(ctx, methodKeys);
    const copyInto = (sourceSlot: string, pairs: readonly { from: number; key: string }[]): void => {
      if (pairs.length === 0) return;
      const source = ctx.asm.temp(), value = ctx.asm.temp();
      loadSlot(ctx, source, sourceSlot);
      for (const { from, key } of pairs) {
        ctx.asm.loadHeapSlot(value, source, from);
        ctx.asm.storeHeapSlot(table, methodKeys.indexOf(key), value);
      }
      ctx.asm.releaseTemp(value);
      ctx.asm.releaseTemp(source);
    };
    if (baseLiteral) {
      copyInto(homeSlot, collectMethodKeys(baseLiteral, symtab).map((key, from) => ({ from, key })).filter(({ key }) => !ownKeys.includes(key)));
    }
    copyInto(protoSlot, ownKeys.map((key) => ({ from: proto.slotIndexByKey.get(key)!, key })));
    const liveClass = peekPinnedClass();
    emitStoreObjectProperty(liveClass, classSlots, "__methods", table);
    ctx.asm.releaseTemp(liveClass);
    ctx.asm.releaseTemp(table);
  }

  function emitClassObjectAlloc(
    literal: IRObjectLiteral,
    symtab: Symtab,
  ): string {
    const baseLiteral = getExtendedClassLiteral(literal, symtab);
    const extendsNode = getObjectLiteralProperty(literal, "__extends");
    const baseValueReg =
      extendsNode && extendsNode.kind !== "NullLiteral"
        ? ctx.emitExpr(extendsNode, symtab)
        : null;
    const baseReg = baseValueReg
      ? (() => {
          const stableBase = ctx.asm.allocVarReg();
          ctx.asm.mov(stableBase, baseValueReg);
          ctx.asm.releaseTemp(baseValueReg);
          return stableBase;
        })()
      : null;
    const staticKeys = collectStaticKeys(literal, symtab);
    const keys = [
      "__classKind",
      "__className",
      "__extends",
      "__constructor",
      "__prototype",
      // What the class has, for this compiler only: the slots stay empty (createObjectShapeHint counts them), and no program pays for the lists.
      "__instanceMembers",
      "__staticMembers",
      ...staticKeys,
      "__super",
      "__methods",
      // Last, so the slots above keep their fixed indexes (classMethodsSlotIndex).
      ...(getObjectLiteralProperty(literal, "__construct") ? ["__construct"] : []),
      // Function.prototype.name (a class with its own static `name` has it among the statics).
      ...(getObjectLiteralProperty(literal, "name") && !staticKeys.includes("name") ? ["name"] : []),
    ];
    const { reg: classReg, slotIndexByKey } = emitAllocEmptyObject(keys);
    ctx.asm.push(classReg);
    ctx.asm.releaseTemp(classReg);
    const peekPinnedClass = (): string => {
      const reg = ctx.asm.temp();
      ctx.asm.pop(reg);
      ctx.asm.push(reg);
      return reg;
    };
    const loadStoredStaticSuperFromClass = (): string | null => {
      if (!baseLiteral) return null;
      const liveClass = peekPinnedClass();
      const reg = ctx.asm.temp();
      const superSlot = slotIndexByKey.get("__super");
      if (typeof superSlot !== "number") {
        ctx.asm.releaseTemp(liveClass);
        ctx.asm.releaseTemp(reg);
        return null;
      }
      ctx.asm.loadHeapSlot(reg, liveClass, superSlot);
      ctx.asm.releaseTemp(liveClass);
      return reg;
    };

    const storeNodeValue = (key: string, node: IRNode | null): void => {
      if (!node) return;
      const valueReg = ctx.emitExpr(node, symtab);
      const liveClass = peekPinnedClass();
      emitStoreObjectProperty(liveClass, slotIndexByKey, key, valueReg);
      ctx.asm.releaseTemp(liveClass);
      ctx.asm.releaseTemp(valueReg);
    };

    storeNodeValue("__classKind", getObjectLiteralProperty(literal, "__classKind"));
    storeNodeValue("__className", getObjectLiteralProperty(literal, "__className"));
    if (baseReg) {
      const liveClass = peekPinnedClass();
      emitStoreObjectProperty(liveClass, slotIndexByKey, "__extends", baseReg);
      ctx.asm.releaseTemp(liveClass);
    } else {
      storeNodeValue("__extends", extendsNode);
    }
    if (baseLiteral && baseReg) {
      for (const key of collectStaticKeys(baseLiteral, symtab)) {
        const inherited = emitLoadClassStaticKey(baseReg, baseLiteral, key, symtab);
        const liveClass = peekPinnedClass();
        emitStoreObjectProperty(liveClass, slotIndexByKey, key, inherited);
        ctx.asm.releaseTemp(liveClass);
        ctx.asm.releaseTemp(inherited);
      }
    }

    // `super` in static code is the base class itself (its statics, inherited
    // ones included): static methods get it as their home, static initializers
    // through `__super`.
    if (baseReg) {
      const liveClass = peekPinnedClass();
      emitStoreObjectProperty(liveClass, slotIndexByKey, "__super", baseReg);
      ctx.asm.releaseTemp(liveClass);
      ctx.asm.releaseTemp(baseReg);
    }
    storeNodeValue("__constructor", getObjectLiteralProperty(literal, "__constructor"));
    storeNodeValue("__construct", getObjectLiteralProperty(literal, "__construct"));
    if (!staticKeys.includes("name")) storeNodeValue("name", getObjectLiteralProperty(literal, "name"));
    emitClassMethodTables(literal, baseLiteral, slotIndexByKey, peekPinnedClass, symtab);
    for (const member of getClassOwnStaticMethodMetas(literal)) {
      const key = getClassMemberMetaName(member);
      const valueNode = getObjectLiteralProperty(member, "value");
      if (!key || !valueNode) continue;
      const rawValue = ctx.emitExpr(valueNode, symtab);
      if (isClassMethodClosureNode(valueNode)) {
        // Home of a static method: the base class object (undefined without one).
        const liveClass = peekPinnedClass();
        const home = ctx.asm.temp();
        ctx.asm.loadHeapSlot(home, liveClass, slotIndexByKey.get("__super")!);
        ctx.asm.storeHeapSlot(rawValue, CLASS_METHOD_HOME_SLOT, home);
        ctx.asm.releaseTemp(home);
        ctx.asm.releaseTemp(liveClass);
      }
      const liveClass = peekPinnedClass();
      emitStoreObjectProperty(liveClass, slotIndexByKey, key, rawValue);
      ctx.asm.releaseTemp(liveClass);
      ctx.asm.releaseTemp(rawValue);
    }

    // Inside its body the class has its name before its static fields and blocks run.
    const ownName = getObjectLiteralProperty(literal, "__self");
    const ownSlot = ownName?.kind === "Identifier" ? symtab.get(ownName.name) : null;
    if (ownSlot) {
      const liveClass = peekPinnedClass();
      storeSlot(ctx, ownSlot, liveClass);
      ctx.asm.releaseTemp(liveClass);
    }

    // The static fields and the `static { }` blocks, that have no name and keep nothing, in the order they are written.
    for (const member of getClassMemberMetas(literal, "__staticMembers")) {
      const key = getClassMemberMetaName(member);
      const initializerThunk = getObjectLiteralProperty(member, "initializer");
      if (!initializerThunk) continue;
      const thunkReceiver = peekPinnedClass();
      const thunkSuper = loadStoredStaticSuperFromClass();
      const boundThunk = emitBindClosureNode(initializerThunk, thunkReceiver, thunkSuper, symtab);
      ctx.asm.releaseTemp(thunkReceiver);
      if (thunkSuper) ctx.asm.releaseTemp(thunkSuper);
      if (!boundThunk) continue;
      const valueReg = emitInvokeClosure(boundThunk, [], symtab);
      if (key) {
        const liveClass = peekPinnedClass();
        emitStoreObjectProperty(liveClass, slotIndexByKey, key, valueReg);
        ctx.asm.releaseTemp(liveClass);
      }
      ctx.asm.releaseTemp(valueReg);
      ctx.asm.releaseTemp(boundThunk);
    }

    for (const property of literal.properties) {
      if (property.key.startsWith("__")) continue;
      const valueReg = ctx.emitExpr(property.value, symtab);
      const liveClass = peekPinnedClass();
      emitStoreObjectProperty(liveClass, slotIndexByKey, property.key, valueReg);
      ctx.asm.releaseTemp(liveClass);
      ctx.asm.releaseTemp(valueReg);
    }

    const finalClass = ctx.asm.temp();
    ctx.asm.pop(finalClass);
    return finalClass;
  }

  function emitConstructClassInstance(
    node: Extract<IRNode, { kind: "Call" }>,
    symtab: Symtab,
  ): string | null {
    if (!node.isNew) return null;
    const classLiteral = getClassLiteralForNode(node.callee, symtab);
    if (!classLiteral) return node.dynamicNew || !programHasClassConstructs() ? null : emitDynamicConstruct(node, symtab);

    const instanceKeys = collectInstanceKeys(classLiteral, symtab);
    const { reg: instanceReg, slotIndexByKey } = emitAllocEmptyObject([
      ...instanceKeys,
      // The class the instance was made by: `instanceof` follows it and `__extends`.
      "__class",
    ]);
    ctx.asm.push(instanceReg);
    ctx.asm.releaseTemp(instanceReg);
    const peekPinnedInstance = (): string => {
      const reg = ctx.asm.temp();
      ctx.asm.pop(reg);
      ctx.asm.push(reg);
      return reg;
    };
    {
      const classValue = ctx.emitExpr(node.callee, symtab);
      const liveInstance = peekPinnedInstance();
      emitStoreObjectProperty(liveInstance, slotIndexByKey, "__class", classValue);
      ctx.asm.releaseTemp(liveInstance);
      ctx.asm.releaseTemp(classValue);
    }
    // The methods are the class's own function objects (made once with the
    // class, inherited ones included): copied from its `__methods` table, not
    // recreated per instance. `super` needs nothing per instance either: each
    // method carries its home (CLASS_METHOD_HOME_SLOT).
    const methodKeys = collectMethodKeys(classLiteral, symtab);
    const classSlot = slotIndexByKey.get("__class")!;
    if (methodKeys.length > 0) {
      const liveInstance = peekPinnedInstance();
      const table = ctx.asm.temp();
      ctx.asm.loadHeapSlot(table, liveInstance, classSlot);
      ctx.asm.loadHeapSlot(table, table, classMethodsSlotIndex(classLiteral, symtab));
      methodKeys.forEach((key, index) => {
        const value = ctx.asm.temp();
        ctx.asm.loadHeapSlot(value, table, index);
        emitStoreObjectProperty(liveInstance, slotIndexByKey, key, value);
        ctx.asm.releaseTemp(value);
      });
      ctx.asm.releaseTemp(table);
      ctx.asm.releaseTemp(liveInstance);
    }

    const direct = node.spreadArgs ? null : constructorOfNew(classLiteral, node.args.length, symtab);
    const boundCtor = direct === null ? emitBindPinnedConstructorChain(classLiteral, symtab, classSlot, 0) : null;
    if (direct !== null) {
      const selfSlot = allocFrameSlot(ctx);
      const self = peekPinnedInstance();
      storeSlot(ctx, selfSlot, self);
      ctx.asm.releaseTemp(self);
      const slots = prepareCallArgumentSlots(node.args, symtab, knownFunctionParamCount(direct));
      emitPreparedTsCall(
        slots,
        () => loadSlot(ctx, ctx.asm.arg(0), selfSlot),
        () => ctx.asm.call(ctx.functionSymbol(direct)),
        false,
        ctx.functionReadsCallInfo(direct) ? { thisSlot: null, argc: node.args.length } : undefined,
      );
    } else if (boundCtor) {
      // `new C(...list)` (a class's __construct): the list is placed at run time.
      const result = node.spreadArgs
        ? emitInvokeClosureList(boundCtor, node.args[node.args.length - 1]!, symtab)
        : emitInvokeClosure(boundCtor, node.args, symtab);
      ctx.asm.releaseTemp(result);
      ctx.asm.releaseTemp(boundCtor);
    }
    const finalInstance = ctx.asm.temp();
    ctx.asm.pop(finalInstance);
    return finalInstance;
  }

  let classConstructsPresent: boolean | null = null;
  /** Some class kept its `__construct` (stripUnusedClassConstructs): a dynamic `new` can use it. */
  function programHasClassConstructs(): boolean {
    if (classConstructsPresent === null) {
      classConstructsPresent = false;
      for (const name of ctx.functionNames) {
        if (name.startsWith("__class_construct_")) { classConstructsPresent = true; break; }
      }
    }
    return classConstructsPresent;
  }

  /**
   * `new C(...)` whose class the emitter cannot see (a class held in a
   * variable, an option, a return value): C is a function, called as before,
   * or a class object, which builds the instance with its own `__construct`
   * (lowerClassConstruct). Before, the class object was called as a function
   * and the "instance" had no field nor method.
   */
  function emitDynamicConstruct(node: Extract<IRNode, { kind: "Call" }>, symtab: Symtab): string {
    const calleeSlot = allocFrameSlot(ctx);
    const callee = emitExpr(node.callee, symtab);
    storeSlot(ctx, calleeSlot, callee);
    ctx.asm.releaseTemp(callee);
    const name = `__ntsc_new_target_${ctx.labelCounter++}`;
    const inner: Symtab = {
      get: (key: string): string | undefined => key === name ? calleeSlot : symtab.get(key),
      set: (key: string, slot: string): void => { symtab.set?.(key, slot); },
    };
    const target: IRNode = { kind: "Identifier", name, loc: node.loc };
    const list: IRNode = node.spreadArgs
      ? node.args[node.args.length - 1]!
      : { kind: "ArrayLiteral", elements: node.args, loc: node.loc };
    // A class object says so in `__classKind` (typeof is "function" for both).
    const dispatch: IRNode = {
      kind: "Conditional",
      condition: {
        kind: "Binary",
        op: "strictEq",
        left: { kind: "MemberAccess", object: target, property: "__classKind", computed: false, loc: node.loc },
        right: { kind: "StringLiteral", value: "class", loc: node.loc },
        loc: node.loc,
      },
      consequent: {
        kind: "Call",
        callee: { kind: "MemberAccess", object: target, property: "__construct", computed: false, loc: node.loc },
        args: [list],
        loc: node.loc,
      },
      alternate: { ...node, callee: target, dynamicNew: true },
      loc: node.loc,
    };
    return emitExpr(dispatch, inner);
  }

  /** Calls a closure with the arguments in a list (ntsc_apply_call), `this` undefined. */
  function emitInvokeClosureList(closureReg: string, list: IRNode, symtab: Symtab): string {
    const closureSlot = allocFrameSlot(ctx);
    storeSlot(ctx, closureSlot, closureReg);
    const listReg = emitExpr(list, symtab);
    const listSlot = allocFrameSlot(ctx);
    storeSlot(ctx, listSlot, listReg);
    ctx.asm.releaseTemp(listReg);
    const closure = ctx.asm.allocVarReg();
    loadSlot(ctx, closure, closureSlot);
    const codeAddr = ctx.asm.allocVarReg();
    ctx.asm.loadHeapSlot(codeAddr, closure, 0);
    ctx.runtimeApplyCallUsed = true;
    loadSlot(ctx, ctx.asm.arg(3), listSlot);
    ctx.asm.emitUndefinedValue(ctx.asm.arg(2));
    ctx.asm.loadHeapSlot(ctx.asm.arg(1), closure, 1);
    ctx.asm.mov(ctx.asm.arg(0), codeAddr);
    ctx.asm.call(RUNTIME_APPLY_CALL_SYMBOL);
    ctx.asm.releaseTemp(codeAddr);
    ctx.asm.releaseTemp(closure);
    const out = ctx.asm.temp();
    if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
    return out;
  }

  function emitExpr(n: IRNode, symtab: Symtab): string {
    switch (n.kind) {
      case "Literal": {
        if (!ctx.rawLaneActive && Object.is(n.value, -0)) return emitBoxedFloatImmediate(n.value);
        // Literal inteiro que NAO cabe no payload taggeado do alvo (29 bits em
        // wordSize 4: ±2^28) vai pela lane f64 — senao `(n<<3)|1` trunca em silencio
        // (600000000 virava -473741824 no P2). Em 64 bits o limite e 2^60 e nunca
        // e atingido por literal de programa.
        if (!ctx.rawLaneActive && Number.isInteger(n.value)) {
          const payloadBits = ctx.asm.wordSize * 8 - 3;
          // Limite superior EXCLUSIVO: em 64 bits `2 ** 60 - 1` arredonda para 2^60 como double e o literal
          // 1152921504606846976 passava por inteiro taggeado e saia com o sinal trocado.
          const limit = 2 ** (payloadBits - 1);
          if (n.value >= limit || n.value < -limit) return emitBoxedFloatImmediate(n.value);
        }
        if (ctx.rawLaneActive) {
          if (!Number.isInteger(n.value)) {
            throw new Error(
              `[emit] lane raw: literal fracionario ${n.value} nao e permitido em modulo "use raw" (${rawLaneLoc(n.loc)})`,
            );
          }
          const out = ctx.asm.temp();
          ctx.asm.movImm(out, n.value);
          return out;
        }
        return Number.isInteger(n.value)
          ? emitBoxedIntImmediate(n.value)
          : emitBoxedFloatImmediate(n.value);
      }
      case "BooleanLiteral": {
        if (ctx.rawLaneActive) {
          const out = ctx.asm.temp();
          ctx.asm.movImm(out, n.value ? 1 : 0);
          return out;
        }
        return emitBoxedBooleanLiteral(n.value);
      }
      case "StringLiteral": {
        return emitConstString(n.value);
      }
      case "NullLiteral":
      case "UndefinedLiteral": {
        const reg = ctx.asm.temp();
        if (n.kind === "NullLiteral") ctx.asm.emitNullValue(reg);
        else ctx.asm.emitUndefinedValue(reg);
        return reg;
      }
      case "TemplateLiteral": {
        return emitTemplateLiteral(n.quasis, n.expressions, symtab);
      }
      case "Identifier": {
        if (n.name === "undefined") {
          const reg = ctx.asm.temp();
          ctx.asm.emitUndefinedValue(reg);
          return reg;
        }
        const slot = symtab.get(n.name);
        if (slot != null) {
          const reg = ctx.asm.temp();
          const constant = ctx.rawLaneActive ? ctx.rawConstantBySlot.get(slot) : undefined;
          if (constant !== undefined) ctx.asm.movImm(reg, constant);
          else loadSlot(ctx, reg, slot);
          return reg;
        }
        if (ctx.functionNames.has(n.name)) {
          // A function declaration is ONE object: every reference reads the same
          // value (`f === f`, `emitter.removeListener("x", f)`). It is built on
          // first use and kept in a global cell, which lies in the GC roots range.
          let cell = ctx.functionValueCells.get(n.name);
          if (cell === undefined) {
            cell = ctx.asm.addBss(`__ntsc_fnval_${ctx.functionValueCells.size}_${n.name.replace(/[^A-Za-z0-9_]/g, "_")}`, 8);
            ctx.functionValueCells.set(n.name, cell);
          }
          const readyLabel = `.L_fnval_ready_${ctx.labelCounter++}`;
          const out = ctx.asm.allocVarReg();
          ctx.asm.loadMem(out, cell);
          ctx.asm.jumpIfNonZero(out, readyLabel);
          const zero = ctx.asm.temp();
          ctx.asm.emitNullValue(zero);
          const created = emitFunctionAlloc(ctx, n.name, zero);
          ctx.asm.releaseTemp(zero);
          ctx.asm.storeMem(cell, created);
          ctx.asm.mov(out, created);
          ctx.asm.releaseTemp(created);
          ctx.asm.emitLabel(readyLabel);
          return out;
        }
        if (n.name === "NaN") return emitBoxedFloatImmediate(Number.NaN);
        if (n.name === "Infinity") return emitBoxedFloatImmediate(Number.POSITIVE_INFINITY);
        // A loc da IR carrega o arquivo do no; `ctx.sourceFile` e so a ENTRADA, e
        // com ela o erro de um modulo importado apontava a linha certa do arquivo errado.
        const file = n.loc?.file ?? ctx.sourceFile ?? "<unknown>";
        const loc = n.loc ? `${n.loc.line}:${n.loc.column + 1}` : "?:?";
        throw new Error(
          `o compilador não achou o valor de \`${n.name}\`, e isso é um defeito dele, não do programa: avise, e enquanto isso ponha o valor numa \`const\` antes de usar at ${file}:${loc}` +
            (ctx.currentFunctionName ? ` (em ${ctx.currentFunctionName})` : ""),
        );
      }
      case "Binary": {
        if (ctx.rawLaneActive) return emitRawLaneBinary(n, symtab, emitExpr);
        const laneResult = tryEmitNumberLane(ctx, n, symtab);
        if (laneResult !== null) return laneResult;
        if (isDecision(ctx, n)) return conditions.value(n, symtab);
        if (n.op === "add" && joinsTexts(ctx)) {
          const pieces = piecesOfSum(n, (operand) => isStringLike(operand, symtab));
          if (pieces !== null && pieces.length > 2) return emitTextOf(pieces, 2, symtab);
        }
        if (n.op === "in") {
          // Evaluate both source operands once before coercing the key. A read is
          // insufficient: an own property whose value is undefined is present.
          const keySlot = allocFrameSlot(ctx);
          const receiverSlot = allocFrameSlot(ctx);
          const key = emitExpr(n.left, symtab);
          storeSlot(ctx, keySlot, key);
          ctx.asm.releaseTemp(key);
          const receiver = emitExpr(n.right, symtab);
          storeSlot(ctx, receiverSlot, receiver);
          ctx.asm.releaseTemp(receiver);

          const keyValue = ctx.asm.temp();
          loadSlot(ctx, keyValue, keySlot);
          const keyString = emitToStringReg(n.left, symtab, keyValue);
          const keyPtr = ctx.asm.temp();
          ctx.asm.loadStringDataPtr(keyPtr, keyString.reg);
          if (keyString.owned) ctx.asm.releaseTemp(keyString.reg);
          ctx.asm.releaseTemp(keyValue);
          const objectValue = ctx.asm.temp();
          loadSlot(ctx, objectValue, receiverSlot);
          ctx.runtimeCapabilities.dynamic.heapCore = true;
          ctx.runtimePropertyPresenceCallEmitted = true;
          const result = emitRuntimeValueCall(RUNTIME_CORE_SYMBOLS.hasProperty, [objectValue, keyPtr]);
          ctx.asm.releaseTemp(objectValue);
          ctx.asm.releaseTemp(keyPtr);
          return result;
        }
        if (n.op === "and" || n.op === "or") {
          // Temps in LIFO order: the flag only feeds the jump, so it goes back
          // before the right side; the result reuses the left value's own temp.
          // Holding left, flag and result across the right side (and releasing
          // them out of order) leaked pool slots: on x86_64's four temps the
          // next `!`/branch got a register still holding this result.
          const left = emitExpr(n.left, symtab);
          const leftTruthy = emitTruthyFlag(ctx, n.left, symtab, left);
          const logicId = ctx.ifLabelCounter++;
          const rightLabel = `.L_logic_right_${logicId}`;
          const useLeftLabel = `.L_logic_left_${logicId}`;
          const doneLabel = `.L_logic_done_${logicId}`;
          // JS semantics: `and` returns left if falsy, otherwise right; `or`
          // returns left if truthy, otherwise right.
          ctx.asm.jumpIfNonZero(leftTruthy, n.op === "and" ? rightLabel : useLeftLabel);
          if (leftTruthy !== left) ctx.asm.releaseTemp(leftTruthy);
          const out = ctx.asm.isTempPoolReg(left) ? left : ctx.asm.temp();

          if (n.op === "and") {
            if (out !== left) ctx.asm.mov(out, left);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(rightLabel);
            const right = emitExpr(n.right, symtab);
            if (out !== right) ctx.asm.mov(out, right);
            if (right !== out) ctx.asm.releaseTemp(right);
          } else {
            const right = emitExpr(n.right, symtab);
            if (out !== right) ctx.asm.mov(out, right);
            if (right !== out) ctx.asm.releaseTemp(right);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(useLeftLabel);
            if (out !== left) ctx.asm.mov(out, left);
          }

          ctx.asm.emitLabel(doneLabel);
          if (left !== out) ctx.asm.releaseTemp(left);
          return out;
        }

        if (n.op === "instanceOf") {
          return emitInstanceOf(n.left, n.right, symtab);
        }

        if (
          n.op === "eq" ||
          n.op === "strictEq" ||
          n.op === "ne" ||
          n.op === "strictNe"
        ) {
          // `x === undefined` / `x !== null` (e loose `== null`): compara o imediato
          // inline — sem chamada de runtime, sem push/pop, 2 temps. Alem de mais
          // rapido, no armv7 (4 temps) a chamada estourava o pool dentro de
          // helpers pequenos (__ntsc_string_byte_at_api clobberava a string).
          const nullishLit = (node: IRNode): "undefined" | "null" | null =>
            node.kind === "UndefinedLiteral" || (node.kind === "Identifier" && node.name === "undefined" && !symtab.get("undefined"))
              ? "undefined"
              : node.kind === "NullLiteral"
                ? "null"
                : null;
          const litSide = nullishLit(n.right) ?? nullishLit(n.left);
          if (litSide !== null) {
            const other = nullishLit(n.right) ? n.left : n.right;
            const valueReg = emitExpr(other, symtab);
            const out = ctx.asm.temp();
            const negate = n.op === "ne" || n.op === "strictNe";
            if (n.op === "eq" || n.op === "ne") {
              ctx.asm.isNullishValue(out, valueReg);
              if (negate) ctx.asm.xorImm(out, out, 1);
            } else {
              ctx.asm.movImm(out, litSide === "undefined" ? VALUE_UNDEFINED : VALUE_NULL);
              ctx.asm.cmp(out, valueReg, out, negate ? "strictNe" : "strictEq");
            }
            ctx.asm.boxBoolValue(out, out);
            ctx.asm.releaseTemp(valueReg);
            return out;
          }
          const leftKind = inferComparableKind(n.left, symtab);
          const rightKind = inferComparableKind(n.right, symtab);
          const hasStringOperand = leftKind === "string" || rightKind === "string";

          if (hasStringOperand) {
            // Keep string comparisons on the runtime helper path.
            // The type pipeline can misclassify string-producing calls as non-string,
            // and a wrong compile-time fold is worse than a slightly slower compare.
            const left = emitExpr(n.left, symtab);
            ctx.asm.pushAligned(left);
            const right = emitExpr(n.right, symtab);
            ctx.asm.popAligned(left);
            const symbol =
              n.op === "ne" || n.op === "strictNe"
                ? "ntsc_value_strict_ne_runtime"
                : "ntsc_value_strict_eq_runtime";
            const out = emitRuntimeValueCall(symbol, [left, right]);
            ctx.asm.releaseTemp(left);
            ctx.asm.releaseTemp(right);
            return out;
          }
        }

        const l = emitExpr(n.left, symtab);
        ctx.asm.push(l);
        ctx.asm.releaseTemp(l);
        const r = emitExpr(n.right, symtab);
        // A nested RHS can exhaust the legacy pool. Neither restoring the LHS
        // nor testing an integer fast-path guard may overwrite that live RHS.
        const dest = allocTempReg([r]).reg;
        const lRestored = allocTempReg([r, dest]).reg;
        ctx.asm.pop(lRestored);
        const leftType = ctx.inferVarType(n.left);
        const rightType = ctx.inferVarType(n.right);
        const useFractionalMath =
          leftType === "fractional-number" ||
          rightType === "fractional-number";
        const useRuntimeNumberMath =
          useFractionalMath ||
          n.op === "div" ||
          n.op === "mod" ||
          leftType === "number" ||
          rightType === "number" ||
          leftType === "unknown" ||
          rightType === "unknown";
        const useRuntimeNumberComparison =
          useRuntimeNumberMath;
        // A relational operator compares the Value words directly only for two
        // booleans (false 0x12 < true 0x1a, the numeric order). Two strings
        // compare their contents, anything else goes through ToNumber — both in
        // the runtime helpers; comparing words ordered strings by address.
        const useRuntimeRelationalComparison =
          useRuntimeNumberComparison ||
          !(leftType === "boolean" && rightType === "boolean");
        // Lane inteira INLINE (ver ./number-fastpath.ts): o Value de inteiro
        // taggeado tem bit 0 ligado e todo o resto (refs 8-alinhadas, imediatos)
        // tem bit 0 zerado, entao `(l & r) & 1` decide os dois operandos de uma
        // vez. Sem isso, TODA conta com tipo desconhecido virava chamada de
        // runtime com spill completo de temps caller-saved.
        const fastPathEnabled = numberFastPathOn && !ctx.rawLaneActive;
        const leftIsTaggedIntLiteral = isTaggedIntLiteral(n.left);
        const rightIsTaggedIntLiteral = isTaggedIntLiteral(n.right);
        switch (n.op) {
          case "add": {
            // Only number, boolean, null and undefined add without looking: a
            // string read through a member (`o.m()`, `mod.sep`) infers as
            // "string" without being isStringLike, and an object may become a
            // string (ToPrimitive) — both take the run-time string check.
            const addsAsNumber = (type: VarType): boolean =>
              type === "number" || type === "fractional-number" || type === "boolean" || type === "null" || type === "undefined";
            const addOperandsNumeric = addsAsNumber(leftType) && addsAsNumber(rightType);
            if (isStringLike(n.left, symtab) || isStringLike(n.right, symtab)) {
              emitStringConcatValues(dest, n.left, n.right, symtab, lRestored, r);
            } else if (useRuntimeNumberMath || !addOperandsNumeric) {
              const needsRuntimeStringCheck =
                leftType === "unknown" || rightType === "unknown" || !addOperandsNumeric;
              const emitRuntimeAdd = (): void => {
                ctx.runtimeNumberHelpersUsed = true;
                const result = emitRuntimeNumberMathCall("ntsc_number_add_runtime", [
                  lRestored,
                  r,
                ]);
                ctx.asm.mov(dest, result);
                ctx.asm.releaseTemp(result);
              };
              const emitSlowAdd = (): void => {
                if (needsRuntimeStringCheck) {
                  // `+` e o UNICO operador polimorfico: com tipo desconhecido a
                  // soma pode ser concatenacao. O teste de string so roda aqui —
                  // no caminho rapido os dois operandos ja sao inteiros.
                  const concatLabel = `.L_add_dynamic_string_${ctx.ifLabelCounter++}`;
                  const doneLabel = `${concatLabel}_done`;
                  emitBranchIfValueIsString(lRestored, concatLabel, [r, dest]);
                  emitBranchIfValueIsString(r, concatLabel, [lRestored, dest]);
                  emitRuntimeAdd();
                  ctx.asm.jump(doneLabel);
                  ctx.asm.emitLabel(concatLabel);
                  emitStringConcatValues(dest, n.left, n.right, symtab, lRestored, r);
                  ctx.asm.emitLabel(doneLabel);
                } else {
                  emitRuntimeAdd();
                }
              };
              if (fastPathEnabled) {
                emitBinaryIntFastPath("add", lRestored, r, dest, emitSlowAdd, {
                  leftIsTaggedInt: leftIsTaggedIntLiteral,
                  rightIsTaggedInt: rightIsTaggedIntLiteral,
                });
              } else {
                emitSlowAdd();
              }
            } else {
              const leftRaw = emitUnboxedInt(lRestored, [r]);
              const rightRaw = emitUnboxedInt(r, [leftRaw]);
              ctx.asm.add(dest, leftRaw, rightRaw);
              ctx.asm.boxIntValue(dest, dest);
              ctx.asm.releaseTemp(leftRaw);
              ctx.asm.releaseTemp(rightRaw);
            }
            break;
          }
          case "sub": {
            if (useRuntimeNumberMath) {
              const emitSlowSub = (): void => {
                ctx.runtimeNumberHelpersUsed = true;
                const result = emitRuntimeNumberMathCall("ntsc_number_sub_runtime", [
                  lRestored,
                  r,
                ]);
                ctx.asm.mov(dest, result);
                ctx.asm.releaseTemp(result);
              };
              if (fastPathEnabled) {
                emitBinaryIntFastPath("sub", lRestored, r, dest, emitSlowSub, {
                  leftIsTaggedInt: leftIsTaggedIntLiteral,
                  rightIsTaggedInt: rightIsTaggedIntLiteral,
                });
              } else {
                emitSlowSub();
              }
              break;
            }
            const leftRaw = emitUnboxedInt(lRestored, [r]);
            const rightRaw = emitUnboxedInt(r, [leftRaw]);
            ctx.asm.sub(dest, leftRaw, rightRaw);
            ctx.asm.boxIntValue(dest, dest);
            ctx.asm.releaseTemp(leftRaw);
            ctx.asm.releaseTemp(rightRaw);
            break;
          }
          case "mul": {
            if (useRuntimeNumberMath) {
              ctx.runtimeNumberHelpersUsed = true;
              const result = emitRuntimeNumberMathCall("ntsc_number_mul_runtime", [
                lRestored,
                r,
              ]);
              ctx.asm.mov(dest, result);
              ctx.asm.releaseTemp(result);
              break;
            }
            const leftRaw = emitUnboxedInt(lRestored, [r]);
            const rightRaw = emitUnboxedInt(r, [leftRaw]);
            ctx.asm.mul(dest, leftRaw, rightRaw);
            ctx.asm.boxIntValue(dest, dest);
            ctx.asm.releaseTemp(leftRaw);
            ctx.asm.releaseTemp(rightRaw);
            break;
          }
          case "div": {
            if (useRuntimeNumberMath) {
              ctx.runtimeNumberHelpersUsed = true;
              const result = emitRuntimeNumberMathCall("ntsc_number_div_runtime", [
                lRestored,
                r,
              ]);
              ctx.asm.mov(dest, result);
              ctx.asm.releaseTemp(result);
              break;
            }
            const leftRaw = emitUnboxedInt(lRestored, [r]);
            const rightRaw = emitUnboxedInt(r, [leftRaw]);
            ctx.asm.div(dest, leftRaw, rightRaw);
            ctx.asm.boxIntValue(dest, dest);
            ctx.asm.releaseTemp(leftRaw);
            ctx.asm.releaseTemp(rightRaw);
            break;
          }
          case "mod": {
            if (useRuntimeNumberMath) {
              ctx.runtimeNumberHelpersUsed = true;
              const result = emitRuntimeNumberMathCall("ntsc_number_mod_runtime", [
                lRestored,
                r,
              ]);
              ctx.asm.mov(dest, result);
              ctx.asm.releaseTemp(result);
              break;
            }
            const leftRaw = emitUnboxedInt(lRestored, [r]);
            const rightRaw = emitUnboxedInt(r, [leftRaw]);
            ctx.asm.mod(dest, leftRaw, rightRaw);
            ctx.asm.boxIntValue(dest, dest);
            ctx.asm.releaseTemp(leftRaw);
            ctx.asm.releaseTemp(rightRaw);
            break;
          }
          case "band":
          {
            const left32 = emitValueToInt32Reg(lRestored, [r]);
            const right32 = emitValueToInt32Reg(r, [left32]);
            ctx.asm.and(dest, left32, right32);
            ctx.asm.releaseTemp(left32);
            ctx.asm.releaseTemp(right32);
            const normalized = emitToInt32Reg(dest);
            ctx.asm.mov(dest, normalized);
            ctx.asm.releaseTemp(normalized);
            ctx.asm.boxWordValue(dest, dest, true);
            break;
          }
          case "bor":
          {
            const left32 = emitValueToInt32Reg(lRestored, [r]);
            const right32 = emitValueToInt32Reg(r, [left32]);
            ctx.asm.or(dest, left32, right32);
            ctx.asm.releaseTemp(left32);
            ctx.asm.releaseTemp(right32);
            const normalized = emitToInt32Reg(dest);
            ctx.asm.mov(dest, normalized);
            ctx.asm.releaseTemp(normalized);
            ctx.asm.boxWordValue(dest, dest, true);
            break;
          }
          case "bxor":
          {
            const left32 = emitValueToInt32Reg(lRestored, [r]);
            const right32 = emitValueToInt32Reg(r, [left32]);
            ctx.asm.xor(dest, left32, right32);
            ctx.asm.releaseTemp(left32);
            ctx.asm.releaseTemp(right32);
            const normalized = emitToInt32Reg(dest);
            ctx.asm.mov(dest, normalized);
            ctx.asm.releaseTemp(normalized);
            ctx.asm.boxWordValue(dest, dest, true);
            break;
          }
          case "shl":
          {
            const left32 = emitValueToInt32Reg(lRestored, [r]);
            const right32 = emitValueToUint32Reg(r, [left32]);
            const shift = emitMaskShiftCountReg(right32, [left32]);
            ctx.asm.shl(dest, left32, shift);
            ctx.asm.releaseTemp(shift);
            ctx.asm.releaseTemp(right32);
            ctx.asm.releaseTemp(left32);
            const normalized = emitToInt32Reg(dest);
            ctx.asm.mov(dest, normalized);
            ctx.asm.releaseTemp(normalized);
            ctx.asm.boxWordValue(dest, dest, true);
            break;
          }
          case "shr":
          {
            const left32 = emitValueToInt32Reg(lRestored, [r]);
            const right32 = emitValueToUint32Reg(r, [left32]);
            const shift = emitMaskShiftCountReg(right32, [left32]);
            ctx.asm.shr(dest, left32, shift);
            ctx.asm.releaseTemp(shift);
            ctx.asm.releaseTemp(right32);
            ctx.asm.releaseTemp(left32);
            const normalized = emitToInt32Reg(dest);
            ctx.asm.mov(dest, normalized);
            ctx.asm.releaseTemp(normalized);
            ctx.asm.boxWordValue(dest, dest, true);
            break;
          }
          case "ushr":
          {
            const left32 = emitValueToUint32Reg(lRestored, [r]);
            const right32 = emitValueToUint32Reg(r, [left32]);
            const shift = emitMaskShiftCountReg(right32, [left32]);
            ctx.asm.ushr(dest, left32, shift);
            ctx.asm.releaseTemp(shift);
            ctx.asm.releaseTemp(right32);
            ctx.asm.releaseTemp(left32);
            const normalized = emitToUint32Reg(dest);
            ctx.asm.mov(dest, normalized);
            ctx.asm.releaseTemp(normalized);
            ctx.asm.boxWordValue(dest, dest);
            break;
          }
          case "eq":
          case "strictEq":
          case "ne":
          case "strictNe": {
            if (useRuntimeNumberComparison) {
              const emitSlowEq = (): void => {
                ctx.runtimeNumberHelpersUsed = true;
                const result = emitRuntimeValueCall(
                  n.op === "eq" || n.op === "strictEq"
                    ? "ntsc_value_strict_eq_runtime"
                    : "ntsc_value_strict_ne_runtime",
                  [lRestored, r],
                );
                ctx.asm.mov(dest, result);
                ctx.asm.releaseTemp(result);
              };
              if (fastPathEnabled) {
                // Dois inteiros taggeados: a igualdade de Value E a igualdade da
                // palavra. NaN nao entra aqui (imediato 0x22, bit 0 zerado), e
                // string/numero boxeado tambem nao — esses continuam no helper,
                // que compara conteudo.
                emitCompareIntFastPath(n.op, lRestored, r, dest, emitSlowEq, {
                  leftIsTaggedInt: leftIsTaggedIntLiteral,
                  rightIsTaggedInt: rightIsTaggedIntLiteral,
                });
              } else {
                emitSlowEq();
              }
              break;
            }
            const nanImm = allocTempReg([dest, lRestored, r]);
            const cmpId = ctx.ifLabelCounter++;
            const nanLabel = `.L_eq_nan_${cmpId}`;
            const doneLabel = `.L_eq_nan_done_${cmpId}`;
            ctx.asm.movImm(nanImm.reg, VALUE_NAN);
            ctx.asm.cmp(dest, lRestored, nanImm.reg, "strictEq");
            ctx.asm.jumpIfNonZero(dest, nanLabel);
            ctx.asm.cmp(dest, r, nanImm.reg, "strictEq");
            ctx.asm.jumpIfNonZero(dest, nanLabel);
            ctx.asm.cmp(dest, lRestored, r, n.op);
            ctx.asm.boxBoolValue(dest, dest);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(nanLabel);
            if (n.op === "ne" || n.op === "strictNe") {
              ctx.asm.movImm(dest, 1);
            } else {
              ctx.asm.movImm(dest, 0);
            }
            ctx.asm.boxBoolValue(dest, dest);
            ctx.asm.emitLabel(doneLabel);
            ctx.asm.releaseTemp(nanImm.reg);
            releaseSkippedTemps(nanImm.extras);
            break;
          }
          case "lt":
          case "le":
          case "gt":
          case "ge": {
            if (useRuntimeRelationalComparison) {
              const cmpSymbol = {
                lt: "ntsc_number_lt_runtime",
                le: "ntsc_number_le_runtime",
                gt: "ntsc_number_gt_runtime",
                ge: "ntsc_number_ge_runtime",
              }[n.op];
              const comparisonOp = n.op;
              const emitSlowCmp = (): void => {
                ctx.runtimeNumberHelpersUsed = true;
                const result = emitRuntimeValueCall(cmpSymbol, [lRestored, r]);
                ctx.asm.mov(dest, result);
                ctx.asm.releaseTemp(result);
              };
              if (fastPathEnabled) {
                emitCompareIntFastPath(comparisonOp, lRestored, r, dest, emitSlowCmp, {
                  leftIsTaggedInt: leftIsTaggedIntLiteral,
                  rightIsTaggedInt: rightIsTaggedIntLiteral,
                });
              } else {
                emitSlowCmp();
              }
              break;
            }
            const nanImm = allocTempReg([dest, lRestored, r]);
            const cmpId = ctx.ifLabelCounter++;
            const nanLabel = `.L_cmp_nan_${cmpId}`;
            const doneLabel = `.L_cmp_nan_done_${cmpId}`;
            ctx.asm.movImm(nanImm.reg, VALUE_NAN);
            ctx.asm.cmp(dest, lRestored, nanImm.reg, "strictEq");
            ctx.asm.jumpIfNonZero(dest, nanLabel);
            ctx.asm.cmp(dest, r, nanImm.reg, "strictEq");
            ctx.asm.jumpIfNonZero(dest, nanLabel);
            ctx.asm.cmp(dest, lRestored, r, n.op);
            ctx.asm.boxBoolValue(dest, dest);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(nanLabel);
            if (n.op === "ne" || n.op === "strictNe") {
              ctx.asm.movImm(dest, 1);
            } else {
              ctx.asm.movImm(dest, 0);
            }
            ctx.asm.boxBoolValue(dest, dest);
            ctx.asm.emitLabel(doneLabel);
            ctx.asm.releaseTemp(nanImm.reg);
            releaseSkippedTemps(nanImm.extras);
            break;
          }
          default:
            // Any other operator took a path above: adding in its place would be a wrong number, with nothing said.
            throw new Error(`[emit] operador binário sem emissão: ${n.op}`);
        }
        ctx.asm.releaseTemp(lRestored);
        ctx.asm.releaseTemp(r);
        return dest;
      }
      case "Unary": {
        if (ctx.rawLaneActive) {
          // Palavra crua: `!x` = (x == 0), `~x` = not, `-x` = 0 - x, `+x` = x.
          if (n.op === "typeof") {
            throw new Error(
              `[emit] lane raw: typeof nao e suportado em modulo "use raw" (${rawLaneLoc(n.loc)})`,
            );
          }
          const v = emitExpr(n.operand, symtab);
          const out = ctx.asm.temp();
          if (n.op === "not") {
            ctx.asm.movImm(out, 0);
            ctx.asm.cmp(out, v, out, "strictEq");
          } else if (n.op === "bnot") {
            ctx.asm.not(out, v);
          } else if (n.op === "neg") {
            ctx.asm.movImm(out, 0);
            ctx.asm.sub(out, out, v);
          } else {
            ctx.asm.mov(out, v);
          }
          ctx.asm.releaseTemp(v);
          return out;
        }
        if (n.op === "typeof") {
          const staticResult = inferStaticTypeofResult(n.operand, symtab);
          if (staticResult !== null) {
            return emitConstString(staticResult);
          }
          const value = emitExpr(n.operand, symtab);
          const out = emitTypeOfValue(value);
          ctx.asm.releaseTemp(value);
          return out;
        }
        if (n.op === "neg") {
          const laneResult = tryEmitNumberLane(ctx, n, symtab);
          if (laneResult !== null) return laneResult;
        }
        if (isDecision(ctx, n)) return conditions.value(n, symtab);
        const o = emitExpr(n.operand, symtab);
        const dest = ctx.asm.temp();
        if (n.op === "neg") {
          ctx.runtimeNumberHelpersUsed = true;
          const zero = ctx.asm.temp();
          ctx.asm.movImm(zero, 0);
          ctx.asm.boxIntValue(zero, zero);
          const zeroLabel = `.L_num_neg_zero_${ctx.labelCounter++}`;
          const doneLabel = `.L_num_neg_done_${ctx.labelCounter++}`;
          ctx.asm.cmp(dest, o, zero, "strictEq");
          ctx.asm.jumpIfNonZero(dest, zeroLabel);
          if (numberFastPathOn && !ctx.rawLaneActive) {
            // Nonzero tagged integers use subtraction; zero must retain its sign.
            emitBinaryIntFastPath("sub", zero, o, dest, () => {
              const slowResult = emitRuntimeValueCall("ntsc_number_neg_runtime", [o]);
              ctx.asm.mov(dest, slowResult);
              ctx.asm.releaseTemp(slowResult);
            }, { leftIsTaggedInt: true, rightIsTaggedInt: false });
          } else {
            const result = emitRuntimeValueCall("ntsc_number_neg_runtime", [o]);
            ctx.asm.mov(dest, result);
            ctx.asm.releaseTemp(result);
          }
          ctx.asm.jump(doneLabel);
          ctx.asm.emitLabel(zeroLabel);
          const negativeZero = emitBoxedFloatImmediate(-0);
          ctx.asm.mov(dest, negativeZero);
          ctx.asm.releaseTemp(negativeZero);
          ctx.asm.emitLabel(doneLabel);
          ctx.asm.releaseTemp(zero);
        } else if (n.op === "not") {
          const truthy = emitTruthyFlag(ctx, n.operand, symtab, o);
          const zero = ctx.asm.temp();
          ctx.asm.movImm(zero, 0);
          ctx.asm.cmp(dest, truthy, zero, "strictEq");
          ctx.asm.boxBoolValue(dest, dest);
          ctx.asm.releaseTemp(zero);
          ctx.asm.releaseTemp(truthy);
        } else if (n.op === "bnot") {
          const int32 = emitValueToInt32Reg(o);
          const raw = ctx.asm.temp();
          ctx.asm.not(raw, int32);
          const normalized = emitToInt32Reg(raw);
          ctx.asm.mov(dest, normalized);
          ctx.asm.releaseTemp(normalized);
          ctx.asm.releaseTemp(raw);
          ctx.asm.releaseTemp(int32);
          ctx.asm.boxIntValue(dest, dest);
        } else {
          ctx.asm.mov(dest, o);
        }
        ctx.asm.releaseTemp(o);
        return dest;
      }
      case "Assignment": {
        if (n.text === "seal" && n.target.kind === "Identifier") {
          const text = emitExpr(n.target, symtab);
          ctx.asm.mov(ctx.asm.arg(0), text);
          ctx.runtimeStringAppendUsed = true;
          ctx.asm.call(RUNTIME_CORE_SYMBOLS.stringSettle);
          ctx.asm.mov(text, ctx.asm.returnReg);
          return text;
        }
        if (ctx.rawLaneActive && n.target.kind === "Identifier" && (
          n.op === "addAssign" || n.op === "subAssign" ||
          n.op === "mulAssign" || n.op === "divAssign" || n.op === "modAssign"
        )) {
          const slot = symtab.get(n.target.name);
          if (slot == null) {
            throw new Error(`o compilador não achou a variável \`${n.target.name}\`, e isso é um defeito dele, não do programa: avise, e enquanto isso escreva \`x = x + …\` at ${rawLaneLoc(n.loc)}`);
          }
          const result = emitRawLaneBinary({
            kind: "Binary",
            op: compoundBinaryOp(n.op),
            left: n.target,
            right: n.value,
            loc: n.loc,
          }, symtab, emitExpr);
          storeSlot(ctx, slot, result);
          return result;
        }
        if (n.target.kind === "MemberAccess" && n.op !== "assign") {
          return emitMemberCompoundAssignment(n, symtab);
        }
        if (n.target.kind === "Identifier" && (
          n.op === "bandAssign" || n.op === "borAssign" || n.op === "bxorAssign" ||
          n.op === "shlAssign" || n.op === "shrAssign" || n.op === "ushrAssign" ||
          n.op === "modAssign" || n.op === "powAssign" ||
          // `x += 1 + (f() % 2)`: o lado esquerdo e lido ANTES do rhs (como no JS) e os dois esperam em slots do frame,
          // nao em temporarios do pool (caller-saved e esgotados pelo rhs; KNOWN_ISSUES 335).
          ((n.op === "addAssign" || n.op === "subAssign" || n.op === "mulAssign" || n.op === "divAssign") &&
            ctx.inferVarType(n.target) !== "string" && !isStringLike(n.value, symtab) && exhaustsTempPool(n.value)) ||
          // Of what `x` holds nothing is known: `+` may join texts, which the binary one looks at.
          (n.op === "addAssign" && !ctx.rawLaneActive && ctx.inferVarType(n.target) === "unknown" && !isStringLike(n.value, symtab))
        )) {
          const slot = symtab.get(n.target.name);
          if (slot == null) return emitExpr(n.value, symtab);
          const oldSlot = allocFrameSlot(ctx);
          const rhsSlot = allocFrameSlot(ctx);
          const current = ctx.asm.temp();
          loadSlot(ctx, current, slot);
          storeSlot(ctx, oldSlot, current);
          ctx.asm.releaseTemp(current);
          const rhs = emitExpr(n.value, symtab);
          storeSlot(ctx, rhsSlot, rhs);
          ctx.asm.releaseTemp(rhs);
          const result = emitStagedCompoundBinary(n.op, oldSlot, rhsSlot, symtab);
          storeSlot(ctx, slot, result);
          return result;
        }
        if (n.target.kind === "MemberAccess" && orderShows(n, (name) => frameSlotOffset(ctx, symtab.get(name) ?? "") !== null)) {
          const { receiverSlot, keySlot } = stageMember(n.target, symtab);
          const resultSlot = allocFrameSlot(ctx);
          const value = emitExpr(n.value, symtab);
          storeSlot(ctx, resultSlot, value);
          ctx.asm.releaseTemp(value);
          return writeStagedMember(n.target, receiverSlot, keySlot, resultSlot, symtab);
        }
        const valueReg = emitExpr(n.value, symtab);
        if (n.target.kind === "Identifier") {
          const slot = symtab.get(n.target.name);
          if (slot != null) {
            if (n.op === "assign") {
              storeSlot(ctx, slot, valueReg);
            } else {
              const current = ctx.asm.temp();
              loadSlot(ctx, current, slot);
              const result = ctx.asm.temp();
              if (n.op === "addAssign" && (ctx.inferVarType(n.target) === "string" || isStringLike(n.value, symtab))) {
                emitStringConcatValues(result, n.target, n.value, symtab, current, valueReg, n.text === "append");
              } else if (n.op === "addAssign" || n.op === "subAssign" || n.op === "mulAssign" || n.op === "divAssign") {
                const targetType = ctx.inferVarType(n.target);
                const valueType = ctx.inferVarType(n.value);
                const useRuntimeNumberAssignment =
                  n.op === "divAssign" ||
                  targetType === "number" ||
                  targetType === "fractional-number" ||
                  targetType === "unknown" ||
                  valueType === "number" ||
                  valueType === "fractional-number" ||
                  valueType === "unknown";
                if (useRuntimeNumberAssignment) {
                  ctx.runtimeNumberHelpersUsed = true;
                  const symbol =
                    n.op === "addAssign"
                      ? "ntsc_number_add_runtime"
                      : n.op === "subAssign"
                        ? "ntsc_number_sub_runtime"
                        : n.op === "mulAssign"
                          ? "ntsc_number_mul_runtime"
                          : "ntsc_number_div_runtime";
                  const emitSlowAssign = (): void => {
                    const runtimeResult = emitRuntimeNumberMathCall(symbol, [current, valueReg]);
                    ctx.asm.mov(result, runtimeResult);
                    ctx.asm.releaseTemp(runtimeResult);
                  };
                  // `x += 1` num laco e um dos sitios mais quentes do render:
                  // 280 mil chamadas por quadro do pos-poc chegavam ao helper com
                  // OS DOIS operandos ja inteiros taggeados.
                  const assignFastOp =
                    n.op === "addAssign" ? "add" : n.op === "subAssign" ? "sub" : null;
                  if (numberFastPathOn && !ctx.rawLaneActive && assignFastOp !== null) {
                    emitBinaryIntFastPath(assignFastOp, current, valueReg, result, emitSlowAssign, {
                      leftIsTaggedInt: false,
                      rightIsTaggedInt: isTaggedIntLiteral(n.value),
                    });
                  } else {
                    emitSlowAssign();
                  }
                } else {
                  const leftRaw = emitUnboxedInt(current, [valueReg]);
                  const rightRaw = emitUnboxedInt(valueReg, [leftRaw]);
                  if (n.op === "addAssign") ctx.asm.add(result, leftRaw, rightRaw);
                  else if (n.op === "subAssign") ctx.asm.sub(result, leftRaw, rightRaw);
                  else if (n.op === "mulAssign") ctx.asm.mul(result, leftRaw, rightRaw);
                  else ctx.asm.div(result, leftRaw, rightRaw);
                  ctx.asm.boxIntValue(result, result);
                  ctx.asm.releaseTemp(rightRaw);
                  ctx.asm.releaseTemp(leftRaw);
                }
              } else ctx.asm.mov(result, valueReg);
              storeSlot(ctx, slot, result);
              // `(x += v)` is the new x, not v (KNOWN_ISSUES §108).
              ctx.asm.mov(valueReg, result);
              ctx.asm.releaseTemp(result);
              ctx.asm.releaseTemp(current);
            }
          }
        } else if (n.target.kind === "MemberAccess") {
          ctx.asm.pushAligned(valueReg);
          emitPropertyWrite(
            ctx,
            n.target,
            n.target.object,
            n.target.property,
            symtab,
            valueReg,
          );
          ctx.asm.popAligned(valueReg);
        }
        return valueReg;
      }
      case "PrefixIncDec": {
        if (n.target.kind === "MemberAccess") return emitPropertyIncDec(n, symtab);
        const slot = symtab.get(n.target.name);
        if (!slot) {
          const reg = ctx.asm.temp();
          ctx.asm.emitUndefinedValue(reg);
          return reg;
        }
        const current = ctx.asm.temp();
        loadSlot(ctx, current, slot);
        if (ctx.rawLaneActive) {
          const one = ctx.asm.temp();
          const updated = ctx.asm.temp();
          ctx.asm.movImm(one, 1);
          if (n.op === "inc") ctx.asm.add(updated, current, one);
          else ctx.asm.sub(updated, current, one);
          storeSlot(ctx, slot, updated);
          ctx.asm.releaseTemp(current);
          ctx.asm.releaseTemp(one);
          return updated;
        }
        ctx.asm.releaseTemp(current);
        const updated = emitExpr(steppedIdentifier(n), symtab);
        storeSlot(ctx, slot, updated);
        return updated;
      }
      case "PostfixIncDec": {
        if (n.target.kind === "MemberAccess") return emitPropertyIncDec(n, symtab);
        const slot = symtab.get(n.target.name);
        if (!slot) {
          const reg = ctx.asm.temp();
          ctx.asm.emitUndefinedValue(reg);
          return reg;
        }
        const oldReg = ctx.asm.temp();
        loadSlot(ctx, oldReg, slot);
        if (ctx.rawLaneActive) {
          const one = ctx.asm.temp();
          const updated = ctx.asm.temp();
          ctx.asm.movImm(one, 1);
          if (n.op === "inc") ctx.asm.add(updated, oldReg, one);
          else ctx.asm.sub(updated, oldReg, one);
          storeSlot(ctx, slot, updated);
          ctx.asm.releaseTemp(updated);
          ctx.asm.releaseTemp(one);
          return oldReg;
        }
        // The arithmetic may call a helper, so the old value waits in the frame.
        const oldSlot = allocFrameSlot(ctx);
        storeSlot(ctx, oldSlot, oldReg);
        ctx.asm.releaseTemp(oldReg);
        const updated = emitExpr(steppedIdentifier(n), symtab);
        storeSlot(ctx, slot, updated);
        loadSlot(ctx, updated, oldSlot);
        return updated;
      }
      case "ObjectLiteral": {
        if (isClassLiteral(n)) {
          return emitClassObjectAlloc(n, symtab);
        }
        return emitObjectAlloc(ctx, n, symtab);
      }
      case "ArrayLiteral": {
        return emitArrayAlloc(ctx, n, symtab);
      }
      case "Call": {
        if (n.callee.kind === "Identifier" && (n.callee.name.startsWith("__ntsc_math_") || ctx.f64Wrappers.has(n.callee.name))) {
          const laneResult = tryEmitNumberLane(ctx, n, symtab);
          if (laneResult !== null) return laneResult;
        }
        if (n.callee.kind === "Identifier" && n.callee.name === NATIVE_LOGICAL_MEMBER_INTRINSIC) return emitLogicalMember(ctx, n, symtab);
        const typedElement = tryEmitTypedElement(ctx, n, symtab);
        if (typedElement !== null) return typedElement;
        const classConstruct = emitConstructClassInstance(n, symtab);
        if (classConstruct) {
          return classConstruct;
        }

        if (n.callee.kind === "Identifier") {
          if (n.callee.name === F64_SLOT_INTRINSIC || n.callee.name === F64_SET_INTRINSIC) {
            return emitF64SlotIntrinsic(n, symtab);
          }
          if (n.callee.name === NATIVE_CALL_THIS_INTRINSIC) {
            return emitCallThisIntrinsic();
          }
          if (n.callee.name === NATIVE_CALL_ARGC_INTRINSIC) {
            return emitCallArgcIntrinsic();
          }
          if (n.callee.name === NATIVE_CALL_STACK_ARG_INTRINSIC) {
            return emitCallStackArgIntrinsic(n.args[0]!, symtab);
          }
          if (n.callee.name === NATIVE_SEQUENCE_INTRINSIC) {
            // Each value in order; the last one is the result.
            for (let index = 0; index < n.args.length - 1; index++) {
              ctx.asm.releaseTemp(emitExpr(n.args[index]!, symtab));
            }
            if (n.args.length === 0) {
              const out = ctx.asm.temp();
              ctx.asm.emitUndefinedValue(out);
              return out;
            }
            return emitExpr(n.args[n.args.length - 1]!, symtab);
          }
          if (n.callee.name === NATIVE_TS_ASYNC_INTRINSICS.allocFrame) {
            return emitAsyncAllocFrame(ctx, n.args);
          }
          if (n.callee.name === NATIVE_TS_ASYNC_INTRINSICS.frameLoad) {
            return emitAsyncFrameLoad(ctx, n.args, symtab);
          }
          if (n.callee.name === NATIVE_TS_ASYNC_INTRINSICS.frameStore) {
            return emitAsyncFrameStore(ctx, n.args, symtab);
          }
          if (n.callee.name === NATIVE_TS_ASYNC_INTRINSICS.isTask || n.callee.name === NATIVE_TS_ARRAY_INTRINSICS.isArray) {
            const kind = n.callee.name === NATIVE_TS_ARRAY_INTRINSICS.isArray ? HeapKind.Array : HeapKind.AsyncFrame;
            const value = emitExpr(n.args[0]!, symtab);
            const flag = allocTempReg([value]);
            const id = ctx.ifLabelCounter++;
            const refLabel = `.L_heap_kind_test_ref_${id}`;
            const noLabel = `.L_heap_kind_test_no_${id}`;
            const doneLabel = `.L_heap_kind_test_done_${id}`;
            ctx.asm.isRefValue(flag.reg, value);
            ctx.asm.jumpIfNonZero(flag.reg, refLabel);
            ctx.asm.jump(noLabel);
            ctx.asm.emitLabel(refLabel);
            ctx.asm.loadHeapKind(flag.reg, value);
            ctx.asm.xorImm(flag.reg, flag.reg, kind);
            ctx.asm.jumpIfNonZero(flag.reg, noLabel);
            ctx.asm.movImm(flag.reg, 1);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(noLabel);
            ctx.asm.movImm(flag.reg, 0);
            ctx.asm.emitLabel(doneLabel);
            ctx.asm.releaseTemp(value);
            ctx.asm.boxBoolValue(flag.reg, flag.reg);
            releaseSkippedTemps(flag.extras);
            return flag.reg;
          }

          if (n.callee.name === NATIVE_TS_JSON_INTRINSICS.valueKindApi) {
            ctx.runtimeJsonValueKindUsed = true;
            const value = emitExpr(n.args[0]!, symtab);
            const out = emitRuntimeValueCall(NATIVE_TS_JSON_INTRINSICS.valueKindApi, [value]);
            ctx.asm.releaseTemp(value);
            return out;
          }
          if (n.callee.name === NATIVE_TS_JSON_INTRINSICS.objectKeysApi) {
            ctx.runtimeJsonObjectKeysUsed = true;
            const value = emitExpr(n.args[0]!, symtab);
            const out = emitRuntimeValueCall(NATIVE_TS_JSON_INTRINSICS.objectKeysApi, [value]);
            ctx.asm.releaseTemp(value);
            return out;
          }
          if (n.callee.name === NATIVE_TS_JSON_INTRINSICS.parseTypedNative) {
            const args = n.args.map((arg) => emitExpr(arg, symtab));
            const out = emitRuntimeValueCall(NATIVE_TS_JSON_INTRINSICS.parseTypedNative, args);
            for (const arg of args) ctx.asm.releaseTemp(arg);
            return out;
          }
          if (n.callee.name === NATIVE_TS_JSON_INTRINSICS.plainGetPropertyApi) {
            return emitPropertyRead(ctx, null, n.args[0]!, n.args[1]!, symtab, {
              forceStringKey: true,
            });
          }
          if (n.callee.name === NATIVE_TS_JSON_INTRINSICS.plainGetIndexApi) {
            return emitPropertyRead(ctx, null, n.args[0]!, n.args[1]!, symtab);
          }
          if (n.callee.name === NATIVE_TS_JSON_INTRINSICS.plainSetPropertyApi) {
            const valueReg = emitExpr(n.args[2]!, symtab);
            emitPropertyWrite(ctx, null, n.args[0]!, n.args[1]!, symtab, valueReg, {
              forceStringKey: true,
            });
            return valueReg;
          }

          if (n.callee.name === NATIVE_LAYOUT_IS_INTRINSIC) {
            if (!n.layoutShape) throw new Error(`[compile] [emit] ${NATIVE_LAYOUT_IS_INTRINSIC} sem layout resolvido`);
            const val = emitExpr(n.args[0]!, symtab);
            const flag = emitTypedLayoutShapeMatch(ctx, val, n.layoutShape.keys, n.layoutShape.presence);
            ctx.asm.releaseTemp(val);
            if (!ctx.rawLaneActive) ctx.asm.boxBoolValue(flag, flag);
            return flag;
          }

          if (n.callee.name === NATIVE_TS_MEM_INTRINSICS.valueAddressNative) {
            // A heap ref Value is its address; box it as a tagged int (userspace
            // addresses fit the 61-bit lane).
            const val = emitExpr(n.args[0]!, symtab);
            const out = ctx.asm.temp();
            ctx.asm.mov(out, val);
            ctx.asm.releaseTemp(val);
            if (!ctx.rawLaneActive) ctx.asm.boxIntValue(out, out);
            return out;
          }

          if (n.callee.name === NATIVE_TS_MEM_INTRINSICS.heapBlockNative) {
            const bytes = emitExpr(n.args[0]!, symtab);
            if (ctx.rawLaneActive) ctx.asm.mov(ctx.asm.arg(0), bytes);
            else ctx.asm.unboxIntValue(ctx.asm.arg(0), bytes);
            ctx.asm.releaseTemp(bytes);
            ctx.asm.call("ntsc_alloc_heap");
            const out = ctx.asm.temp();
            ctx.asm.mov(out, ctx.asm.returnReg);
            return out;
          }

          if (n.callee.name === NATIVE_TS_MEM_INTRINSICS.wordBytesNative) {
            const out = ctx.asm.temp();
            ctx.asm.movImm(out, ctx.asm.wordSize);
            if (!ctx.rawLaneActive) ctx.asm.boxIntValue(out, out);
            return out;
          }

          if (n.callee.name === NATIVE_TS_MEM_INTRINSICS.addrNative) {
            // mem.addr(p): raw address of a pointer Value as a tagged int.
            const val = emitExpr(n.args[0]!, symtab);
            // Lane raw: o operando ja e palavra crua e o resultado fica cru — sem a
            // maquina de estados de tag e sem box. `mem.addr(p)` em raw e identidade.
            if (ctx.rawLaneActive) return val;
            const raw = emitForeignPointerToRaw(ctx, val);
            ctx.asm.releaseTemp(val);
            ctx.asm.boxWordValue(raw, raw);
            return raw;
          }

          if (Object.values(NATIVE_TS_U32_INTRINSICS).includes(n.callee.name as typeof NATIVE_TS_U32_INTRINSICS[keyof typeof NATIVE_TS_U32_INTRINSICS])) {
            return emitU32Intrinsic(n.callee.name, n.args, symtab);
          }

          if (CRYPTO_INTRINSICS.has(n.callee.name)) {
            return emitCryptoIntrinsic(n.callee.name, n.args, symtab);
          }

          if (n.callee.name === NATIVE_TS_ERROR_INTRINSICS.withMessage) {
            // new Error(expr): String(expr) as the message, evaluated exactly once;
            // an undefined message is the empty string, as in JavaScript.
            const nameNode = n.args[1];
            const name = nameNode?.kind === "StringLiteral" ? nameNode.value : "Error";
            const value = emitExpr(n.args[0]!, symtab);
            const messageSlot = allocFrameSlot(ctx);
            const id = ctx.ifLabelCounter++;
            const emptyLabel = `.L_error_message_empty_${id}`;
            const doneLabel = `.L_error_message_done_${id}`;
            const isUndefined = ctx.asm.temp();
            const undefinedValue = ctx.asm.temp();
            ctx.asm.emitUndefinedValue(undefinedValue);
            ctx.asm.cmp(isUndefined, value, undefinedValue, "strictEq");
            ctx.asm.releaseTemp(undefinedValue);
            ctx.asm.jumpIfNonZero(isUndefined, emptyLabel);
            ctx.asm.releaseTemp(isUndefined);
            const text = emitToStringReg(n.args[0]!, symtab, value);
            storeSlot(ctx, messageSlot, text.reg);
            if (text.owned) ctx.asm.releaseTemp(text.reg);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(emptyLabel);
            const empty = emitStaticStringValue(ctx, "");
            storeSlot(ctx, messageSlot, empty);
            ctx.asm.releaseTemp(empty);
            ctx.asm.emitLabel(doneLabel);
            ctx.asm.releaseTemp(value);
            return emitErrorAllocWithMessageSlot(ctx, messageSlot, name);
          }

          const typedElementWrite = tryEmitTypedElementWrite(ctx, n, symtab);
          if (typedElementWrite !== null) return typedElementWrite;

          const memOp = MEM_INTRINSICS.get(n.callee.name);
          if (memOp) {
            return emitMemIntrinsic(memOp, n.args, symtab, emitExpr);
          }

          if (
            n.callee.name === NATIVE_TS_FOREIGN_INTRINSICS.addressOfNative ||
            n.callee.name === NATIVE_TS_FOREIGN_INTRINSICS.symbolAddressNative
          ) {
            // foreign.addressOf(fn) / foreign.symbolAddress("name"): the resolve
            // pass has already reduced the argument to a StringLiteral holding the
            // symbol name. Load its address and box it as a tagged int. Userspace
            // code/data addresses are < 2^48, well within the 61-bit tagged range,
            // so this stays allocation-free, compares by value (=== works), and
            // unwraps back to the raw address via emitForeignPointerToRaw at FFI
            // call sites (tagged-int path).
            const symNode = n.args[0]!;
            if (symNode.kind !== "StringLiteral") {
              throw new Error(
                "foreign.addressOf/symbolAddress: símbolo não resolvido para StringLiteral",
              );
            }
            const addr = ctx.asm.temp();
            if (
              n.callee.name === NATIVE_TS_FOREIGN_INTRINSICS.addressOfNative &&
              ctx.rawAbiFunctionNames.has(symNode.value)
            ) {
              ctx.asm.loadHostFunctionAddress(addr, symNode.value);
            } else {
              ctx.asm.loadGlobalAddress(addr, symNode.value);
            }
            // Lane raw: o endereco fica CRU. E o site exato do SIGSEGV do P2
            // (kernel.ts:952, `foreign.symbolAddress("_ntsc_gc_cycles")` = 0x889e4bf0):
            // boxado numa palavra de 32 bits virava 0x089e4bf0.
            if (!ctx.rawLaneActive) ctx.asm.boxWordValue(addr, addr);
            return addr;
          }

          const timerRuntimeSymbol = (() => {
            switch (n.callee.name) {
              case NATIVE_TS_TIMER_INTRINSICS.reserveNative:
                return "ntsc_timer_reserve_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.armNative:
                return "ntsc_timer_arm_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.cancelNative:
                return "ntsc_timer_cancel_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.refreshNative:
                return "ntsc_timer_refresh_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.popReadyNative:
                return "ntsc_timer_pop_ready_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.waitReadyOrEmptyNative:
                return "ntsc_timer_wait_ready_or_empty_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.activeCountNative:
                return "ntsc_timer_active_count_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.clockNative:
                return "ntsc_timer_clock_runtime";
              case NATIVE_TS_TIMER_INTRINSICS.shutdownNative:
                return "ntsc_timer_shutdown_runtime";
              default:
                return null;
            }
          })();
          if (timerRuntimeSymbol) {
            const args = emitOperandsAcrossCalls(ctx, n.args, symtab);
            const out = emitRuntimeValueCall(timerRuntimeSymbol, args);
            for (const arg of args) ctx.asm.releaseTemp(arg);
            return out;
          }

          const numberRuntimeSymbol = (() => {
            switch (n.callee.name) {
              case NATIVE_TS_NUMBER_INTRINSICS.addNative:
                return "ntsc_number_add_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.subNative:
                return "ntsc_number_sub_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.mulNative:
                return "ntsc_number_mul_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.divNative:
                return "ntsc_number_div_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.ltNative:
                return "ntsc_number_lt_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.leNative:
                return "ntsc_number_le_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.gtNative:
                return "ntsc_number_gt_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.geNative:
                return "ntsc_number_ge_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.normalizeIntNative:
                return "ntsc_number_normalize_int_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.strictEqNative:
                return "ntsc_value_strict_eq_runtime";
              case NATIVE_TS_NUMBER_INTRINSICS.strictNeNative:
                return "ntsc_value_strict_ne_runtime";
              default:
                return null;
            }
          })();
          if (numberRuntimeSymbol) {
            ctx.runtimeNumberHelpersUsed = true;
            const args = emitOperandsAcrossCalls(ctx, n.args, symtab);
            // Os intrinsicos de `native:number` sao o caminho MAIS quente do
            // render: o framework os importa sob alias (`__ntui_web_number_add_raw`,
            // `layoutNumberAddRaw`, ...) e cada alias vira uma funcao propria que
            // so chamava o helper. Medido no pos-poc: os tres primeiros alias
            // respondiam por ~30% de todas as chamadas a ntsc_number_add_runtime.
            const intrinsicFast = numberFastPathOn && !ctx.rawLaneActive && args.length === 2
              ? numberIntrinsicFastKind(n.callee.name)
              : null;
            if (intrinsicFast !== null) {
              const left = args[0]!;
              const right = args[1]!;
              const outSlot = allocTempReg([left, right]);
              releaseSkippedTemps(outSlot.extras);
              const out = outSlot.reg;
              const emitSlowIntrinsic = (): void => {
                const result = emitRuntimeValueCall(numberRuntimeSymbol, args);
                ctx.asm.mov(out, result);
                ctx.asm.releaseTemp(result);
              };
              const known = {
                leftIsTaggedInt: isTaggedIntLiteral(n.args[0]!),
                rightIsTaggedInt: isTaggedIntLiteral(n.args[1]!),
              };
              if (intrinsicFast === "add" || intrinsicFast === "sub") {
                emitBinaryIntFastPath(intrinsicFast, left, right, out, emitSlowIntrinsic, known);
              } else {
                emitCompareIntFastPath(intrinsicFast, left, right, out, emitSlowIntrinsic, known);
              }
              for (const arg of args) ctx.asm.releaseTemp(arg);
              return out;
            }
            const out = emitRuntimeValueCall(numberRuntimeSymbol, args);
            for (const arg of args) ctx.asm.releaseTemp(arg);
            return out;
          }
          if (n.callee.name === NATIVE_TS_NUMBER_INTRINSICS.toStringNative) {
            const valueReg = emitExpr(n.args[0]!, symtab);
            const { reg, owned } = emitToStringReg(n.args[0]!, symtab, valueReg);
            if (owned) {
              ctx.asm.releaseTemp(valueReg);
              return reg;
            }
            const out = ctx.asm.temp();
            ctx.asm.mov(out, reg);
            ctx.asm.releaseTemp(valueReg);
            return out;
          }
        }

        const nativeStringCall = emitNativeStringIntrinsicCall(n, symtab);
        if (nativeStringCall) {
          return nativeStringCall;
        }

        const nativeArrayCall = emitNativeArrayIntrinsicCall(n, symtab);
        if (nativeArrayCall) {
          return nativeArrayCall;
        }

        const nativeDateCall = emitNativeDateIntrinsicCall(n, symtab);
        if (nativeDateCall) {
          return nativeDateCall;
        }

        const nativeNumberStaticCall = emitNativeNumberStaticCall(n, symtab);
        if (nativeNumberStaticCall) {
          return nativeNumberStaticCall;
        }

        if (
          n.callee.kind === "Identifier" &&
          n.callee.name === "__ntsc_perf_now_native"
        ) {
          return emitNativePerformanceNow();
        }
        if (
          n.callee.kind === "Identifier" &&
          n.callee.name === "__ntsc_perf_time_origin_native"
        ) {
          return emitNativePerformanceTimeOrigin();
        }
        if (
          n.callee.kind === "Identifier" &&
          n.callee.name === "__ntsc_number_sub_native"
        ) {
          ctx.runtimeNumberHelpersUsed = true;
          const left = emitExpr(n.args[0]!, symtab);
          const right = emitExpr(n.args[1]!, symtab);
          const out = emitRuntimeValueCall("ntsc_number_sub_runtime", [left, right]);
          ctx.asm.releaseTemp(right);
          ctx.asm.releaseTemp(left);
          return out;
        }
        if (
          n.callee.kind === "Identifier" &&
          n.callee.name === "__ntsc_number_ge_native"
        ) {
          ctx.runtimeNumberHelpersUsed = true;
          const left = emitExpr(n.args[0]!, symtab);
          const right = emitExpr(n.args[1]!, symtab);
          const out = emitRuntimeValueCall("ntsc_number_ge_runtime", [left, right]);
          ctx.asm.releaseTemp(right);
          ctx.asm.releaseTemp(left);
          return out;
        }

        const nativePerformanceCall = resolveNativePerformanceCallSymbol(n.callee);
        if (nativePerformanceCall) {
          // The call goes straight to the function: what it leaves out is `undefined`, not what the register had.
          const given: IRNode[] = [...n.args];
          while (given.length < (NATIVE_PERFORMANCE_ARITY[nativePerformanceCall] ?? 0)) given.push({ kind: "UndefinedLiteral", loc: n.loc });
          const args = emitOperandsAcrossCalls(ctx, given, symtab);
          const out = emitDirectHelperFunctionCall(nativePerformanceCall, args);
          for (const arg of args) {
            ctx.asm.releaseTemp(arg);
          }
          return out;
        }

        const expectToBe = ctx.getExpectToBeArgs(n);
        if (expectToBe) {
          const actualReg = emitExpr(expectToBe.actual, symtab);
          const expectedReg = emitExpr(expectToBe.expected, symtab);
          const comparisonReg = emitRuntimeValueCall(
            "ntsc_value_strict_eq_runtime",
            [actualReg, expectedReg],
          );
          const passed = ctx.asm.temp();
          ctx.asm.emitTruthyValueFlag(passed, comparisonReg);
          ctx.asm.releaseTemp(expectedReg);
          ctx.asm.releaseTemp(actualReg);

          const checkId = ctx.ifLabelCounter++;
          const failLabel = `.L_expect_tobe_fail_${checkId}`;
          const doneLabel = `.L_expect_tobe_done_${checkId}`;

          ctx.asm.jumpIfNonZero(passed, doneLabel);
          ctx.asm.jump(failLabel);

          ctx.asm.emitLabel(failLabel);
          if (
            ctx.disableExpectToBeFallback &&
            ctx.functionNames.has("__ntsc_test_mark_failure")
          ) {
            const failCall = emitExpr({
              kind: "Call",
              callee: { kind: "Identifier", name: "__ntsc_test_mark_failure" },
              args: [
                {
                  kind: "StringLiteral",
                  value: "Assertion failed: Expected values to be equal",
                  loc: n.loc,
                },
              ],
              loc: n.loc,
            }, symtab);
            ctx.asm.releaseTemp(failCall);
          } else {
            ctx.writeStdoutSafe(
              ctx.asm.addData("Assertion failed: Expected values to be equal\n"),
            );
          }
          ctx.asm.emitLabel(doneLabel);
          ctx.asm.releaseTemp(passed);
          ctx.asm.releaseTemp(comparisonReg);
          const out = ctx.asm.temp();
          ctx.asm.emitUndefinedValue(out);
          return out;
        }

        if (ctx.isConsoleLog(n)) {
          ctx.emitConsoleCall(n, symtab);
          const out = ctx.asm.temp();
          ctx.asm.emitUndefinedValue(out);
          return out;
        }
        // `fn.call(t, ...)`: args[0] is the `this`, the rest are the arguments.
        const callArgs = n.explicitThis ? n.args.slice(1) : n.args;
        let optionalMethodSkipLabel: string | undefined;
        let optionalMethodDoneLabel: string | undefined;
        // A run-time argument list goes through the function value (closure path).
        // A binding in scope (local, parameter, captured) shadows a function
        // declaration of the same name, as on a read of the identifier: the call
        // then goes through that value, not to the declaration.
        if (
          n.callee.kind === "Identifier" &&
          ctx.functionNames.has(n.callee.name) &&
          symtab.get(n.callee.name) == null &&
          !n.spreadArgs
        ) {
          const f64Entry = n.explicitThis === true ? undefined : ctx.f64Abi.get(n.callee.name);
          const f64Callee = f64Entry !== undefined && (f64Entry.fpParams.length > 0 || f64Entry.returnsFp) ? f64Entry : undefined;
          if (f64Callee !== undefined) {
            emitDirectF64Call(n, symtab);
            if (!f64Callee.returnsFp) {
              const out = ctx.asm.temp();
              if (out !== ctx.asm.returnReg) ctx.asm.mov(out, ctx.asm.returnReg);
              return out;
            }
            // Retorno FP em d0: resultado descartado nao aloca nada; em Value boxa uma vez (so se fracionario).
            if (ctx.discardedExpr === n) {
              const out = ctx.asm.temp();
              ctx.asm.emitUndefinedValue(out);
              return out;
            }
            return emitBoxD0(ctx);
          }
          registerDirectCallHints(n, n.callee.name, callArgs, symtab);

          // `fn.call(t, ...)`: `t` is evaluated before the arguments.
          const directThisSlot = emitCallThisValue(n, symtab);
          const argSlots = prepareCallArgumentSlots(
            callArgs,
            symtab,
            knownFunctionParamCount(n.callee.name),
          );
          const calleeName = n.callee.name;
          emitPreparedTsCall(
            argSlots,
            () => ctx.asm.emitNullValue(ctx.asm.arg(0)),
            () => ctx.asm.call(ctx.programSymbol(calleeName)),
            false,
            ctx.functionReadsCallInfo(calleeName) ? { thisSlot: directThisSlot, argc: callArgs.length } : undefined,
          );
        } else {
          // Closure calls always reference the non-function trap, even when
          // the source has no property access or exception runtime to enable it.
          ctx.runtimeCapabilities.dynamic.heapCore = true;
          let calleeReg: string;
          let receiverReg: string | undefined = undefined;
          // `super.m(...)` calls with the calling method's own `this`: read into
          // a frame slot now, before any temp is live (reading `_env.this` may
          // call the runtime, and pool temps do not survive a call).
          let superThisSlot: string | null = null;
          if (n.thisArg && isLoweredSuperAccess(n.thisArg)) {
            superThisSlot = allocFrameSlot(ctx);
            const self = ctx.emitExpr(superAccessThis(n.thisArg), symtab);
            storeSlot(ctx, superThisSlot, self);
            ctx.asm.releaseTemp(self);
          }
          if (
            n.thisArg &&
            (
              n.callee.kind === "MemberAccess" ||
              n.callee.kind === "LoadField"
            )
          ) {
            receiverReg = ctx.emitExpr(n.thisArg, symtab);
            if (n.callee.kind === "LoadField") {
              calleeReg = emitLoadFieldFromObjectReg(n.callee, receiverReg, symtab);
            } else {
              ctx.asm.push(receiverReg);
              calleeReg = emitPropertyRead(
                ctx,
                n.callee,
                n.thisArg,
                n.callee.property,
                symtab,
                { objectReg: receiverReg },
              );
              const stableReceiverReg = ctx.asm.temp();
              ctx.asm.pop(stableReceiverReg);
              ctx.asm.releaseTemp(receiverReg);
              receiverReg = stableReceiverReg;
            }
          } else {
            calleeReg = emitExpr(n.callee, symtab);
          }
          // The receiver and its property can be independently optional.
          // Resolve each once, and skip binding, spread and argument effects.
          const builtin = receiverReg === undefined ? undefined : n.builtin;
          if (n.optionalCall) {
            if (optionalMethodSkipLabel === undefined) {
              const id = ctx.ifLabelCounter++;
              optionalMethodSkipLabel = `.L_optional_method_skip_${id}`;
              optionalMethodDoneLabel = `.L_optional_method_done_${id}`;
            }
            const absent = emitNullishFlag(ctx, n.callee, symtab, calleeReg, {
              skipStaticInference: true,
            });
            if (builtin !== undefined && receiverReg !== undefined) {
              // No property: absent, or a method of a value that keeps none (`IRCall.builtin`).
              const presentLabel = `.L_optional_method_present_${ctx.ifLabelCounter++}`, receiverSlot = allocFrameSlot(ctx);
              ctx.asm.jumpIfZero(absent, presentLabel);
              storeSlot(ctx, receiverSlot, receiverReg);
              emitUnlessBuiltin(builtin.test, receiverSlot, optionalMethodSkipLabel, symtab);
              loadSlot(ctx, receiverReg, receiverSlot);
              ctx.asm.emitUndefinedValue(calleeReg);
              ctx.asm.emitLabel(presentLabel);
            } else {
              ctx.asm.jumpIfNonZero(absent, optionalMethodSkipLabel);
            }
            ctx.asm.releaseTemp(absent);
          }
          // A method call passes its receiver as `this` to a function that reads it.
          let closureThisSlot: string | null = null;
          if (ctx.callInfoUsed && receiverReg !== undefined) {
            if (superThisSlot !== null) {
              closureThisSlot = superThisSlot;
            } else {
              closureThisSlot = allocFrameSlot(ctx);
              storeSlot(ctx, closureThisSlot, receiverReg);
            }
          }
          // Both values must survive argument evaluation, including another
          // call that replaces the receiver's property.
          const closureSlot = allocFrameSlot(ctx);
          storeSlot(ctx, closureSlot, calleeReg);
          const methodEnvSlot = receiverReg === undefined
            ? null
            : emitMethodCallEnvironment(calleeReg, receiverReg, superThisSlot, builtin !== undefined);
          ctx.asm.releaseTemp(calleeReg);
          closureThisSlot = emitCallThisValue(n, symtab) ?? closureThisSlot;
          // Only a program with class methods can call one as a value.
          if (receiverReg === undefined && programHasClassMethods()) {
            emitBindUnboundClassMethod(closureSlot, n.explicitThis ? closureThisSlot : null, symtab);
          }
          // `f(...xs)` / `fn.apply(t, xs)`: the only argument is the list.
          let spreadListSlot: string | null = null;
          if (n.spreadArgs) {
            const list = emitExpr(callArgs[0]!, symtab);
            spreadListSlot = allocFrameSlot(ctx);
            storeSlot(ctx, spreadListSlot, list);
            ctx.asm.releaseTemp(list);
          }
          const argSlots = n.spreadArgs ? [] : prepareCallArgumentSlots(callArgs, symtab, callArgs.length);
          const closurePtr = ctx.asm.allocVarReg();
          loadSlot(ctx, closurePtr, closureSlot);
          const envPtr = ctx.asm.arg(0);
          const callId = ctx.ifLabelCounter++;
          const callLabel = `.L_rtcore_call_ok_${callId}`;
          const doneLabel = `.L_rtcore_call_done_${callId}`;
          ctx.asm.jumpIfKind(closurePtr, HeapKind.Function, callLabel);

          // No function, and a value that keeps no method: what it answers (`IRCall.builtin`).
          if (builtin !== undefined && methodEnvSlot !== null) {
            const noneLabel = `.L_rtcore_call_none_${callId}`;
            emitUnlessBuiltin(builtin.test, methodEnvSlot, noneLabel, symtab);
            emitBuiltinCall(builtin.call, [methodEnvSlot, ...(spreadListSlot === null ? argSlots : [spreadListSlot])]);
            ctx.asm.jump(doneLabel);
            ctx.asm.emitLabel(noneLabel);
          }

          // Invariant: a call of a non-function never returns. The trap throws a
          // TypeError (or aborts when the program has no try/throw); the message
          // is a static string, only built on this cold path.
          if (ctx.currentJmpBufBssAdded) {
            const messageReg = emitStaticStringValue(ctx, `${describeCallee(n.callee)} is not a function`);
            ctx.asm.mov(ctx.asm.arg(0), messageReg);
            ctx.asm.releaseTemp(messageReg);
          }
          ctx.asm.call(RUNTIME_CORE_SYMBOLS.trapNotFunction);
          ctx.asm.jump(doneLabel);
          ctx.asm.emitLabel(callLabel);
          const codeAddr = ctx.asm.allocVarReg();
          ctx.asm.loadHeapSlot(codeAddr, closurePtr, 0);
          const loadEnvironment = (target: string): void => {
            if (methodEnvSlot === null) ctx.asm.loadHeapSlot(target, closurePtr, 1);
            else loadSlot(ctx, target, methodEnvSlot);
          };
          if (spreadListSlot !== null) {
            // ntsc_apply_call(code, env, this, list) places the list at run time.
            ctx.runtimeApplyCallUsed = true;
            loadSlot(ctx, ctx.asm.arg(3), spreadListSlot);
            if (closureThisSlot !== null) loadSlot(ctx, ctx.asm.arg(2), closureThisSlot);
            else ctx.asm.emitUndefinedValue(ctx.asm.arg(2));
            loadEnvironment(ctx.asm.arg(1));
            ctx.asm.mov(ctx.asm.arg(0), codeAddr);
            ctx.asm.call(RUNTIME_APPLY_CALL_SYMBOL);
          } else {
            emitPreparedTsCall(
              argSlots,
              () => loadEnvironment(envPtr),
              () => ctx.asm.callReg(codeAddr),
              true,
              ctx.callInfoUsed ? { thisSlot: closureThisSlot, argc: callArgs.length } : undefined,
            );
          }
          ctx.asm.releaseTemp(codeAddr);
          ctx.asm.emitLabel(doneLabel);
          ctx.asm.releaseTemp(closurePtr);
        }
        const retReg = ctx.asm.returnReg;
        const outReg = ctx.asm.temp();
        if (outReg !== retReg) ctx.asm.mov(outReg, retReg);
        if (optionalMethodSkipLabel && optionalMethodDoneLabel) {
          ctx.asm.jump(optionalMethodDoneLabel);
          ctx.asm.emitLabel(optionalMethodSkipLabel);
          ctx.asm.emitUndefinedValue(outReg);
          ctx.asm.emitLabel(optionalMethodDoneLabel);
        }
        return outReg;
      }
      case "LoadField": {
        const objectReg = emitExpr(n.object, symtab);
        const out = emitLoadFieldFromObjectReg(n, objectReg, symtab);
        ctx.asm.releaseTemp(objectReg);
        return out;
      }
      case "StoreField": {
        const evaluatedObjectReg = emitExpr(n.object, symtab);
        ctx.asm.pushAligned(evaluatedObjectReg);
        const valueReg = emitExpr(n.value, symtab);
        // The receiver sits in a pool temp while the value is evaluated. When the
        // value's own temps wrap the pool (a constructor argument such as
        // `b.f = new Foo(m * 4)` burns enough of them), `valueReg` is handed out
        // as the receiver's register and the pop below would restore the receiver
        // over the value. The receiver is then reloaded into a register that is
        // not the value's (same rule as emitPropertyWrite).
        let objectReg = evaluatedObjectReg;
        let objectExtras: string[] = [];
        if (evaluatedObjectReg === valueReg) {
          const reloaded = allocTempReg([valueReg]);
          objectReg = reloaded.reg;
          objectExtras = reloaded.extras;
        }
        ctx.asm.popAligned(objectReg);
        releaseSkippedTemps(objectExtras);
        const slot = n.object.kind === "Identifier" ? symtab.get(n.object.name) : null;
        if (slot && ctx.dynamicShapeSlots.has(slot)) {
          emitPropertyWrite(ctx, null, n.object, n.field, symtab, valueReg, {
            objectReg,
            forceStringKey: true,
          });
        } else if (n.shapeKeys && n.shapeKeys.length > 0) {
          // Structural type: the fixed offset only for this layout's shape (KNOWN_ISSUES §178).
          const { fastLabel, doneLabel } = branchOnFieldShape(objectReg, n.shapeKeys, n.shapePresence ?? [], "store");
          emitPropertyWrite(ctx, null, n.object, n.field, symtab, valueReg, {
            objectReg,
            forceStringKey: true,
          });
          ctx.asm.jump(doneLabel);
          ctx.asm.emitLabel(fastLabel);
          ctx.asm.storeFieldSlot(objectReg, n.fieldOffset, valueReg);
          if (n.optional && typeof n.presenceWordOffset === "number" && typeof n.presenceBit === "number") {
            ctx.asm.setPresenceBit(objectReg, n.presenceWordOffset, n.presenceBit);
          }
          ctx.asm.emitLabel(doneLabel);
        } else {
          ctx.asm.storeFieldSlot(objectReg, n.fieldOffset, valueReg);
          if (n.optional && typeof n.presenceWordOffset === "number" && typeof n.presenceBit === "number") {
            ctx.asm.setPresenceBit(objectReg, n.presenceWordOffset, n.presenceBit);
          }
        }
        const out = ctx.asm.temp();
        if (out !== valueReg) ctx.asm.mov(out, valueReg);
        ctx.asm.releaseTemp(valueReg);
        ctx.asm.releaseTemp(objectReg);
        return out;
      }
      case "CheckPresence": {
        const objectReg = emitExpr(n.object, symtab);
        const present = ctx.asm.temp();
        if (typeof n.presenceWordOffset === "number" && typeof n.presenceBit === "number") {
          ctx.asm.testPresenceBit(
            present,
            objectReg,
            n.presenceWordOffset,
            n.presenceBit,
          );
        } else {
          ctx.asm.movImm(present, 1);
        }
        const out = ctx.asm.temp();
        ctx.asm.boxBoolValue(out, present);
        ctx.asm.releaseTemp(present);
        ctx.asm.releaseTemp(objectReg);
        return out;
      }
      case "SetPresence": {
        const objectReg = emitExpr(n.object, symtab);
        if (typeof n.presenceWordOffset === "number" && typeof n.presenceBit === "number") {
          ctx.asm.setPresenceBit(objectReg, n.presenceWordOffset, n.presenceBit);
        }
        const out = emitBoxedBooleanLiteral(true);
        ctx.asm.releaseTemp(objectReg);
        return out;
      }
      case "ClearPresence": {
        const objectReg = emitExpr(n.object, symtab);
        if (typeof n.presenceWordOffset === "number" && typeof n.presenceBit === "number") {
          ctx.asm.clearPresenceBit(objectReg, n.presenceWordOffset, n.presenceBit);
        }
        if (n.clearSlotToUndefined) {
          const undef = ctx.asm.temp();
          ctx.asm.emitUndefinedValue(undef);
          ctx.asm.storeFieldSlot(objectReg, n.fieldOffset, undef);
          ctx.asm.releaseTemp(undef);
        }
        const out = emitBoxedBooleanLiteral(true);
        ctx.asm.releaseTemp(objectReg);
        return out;
      }
      case "MemberAccess": {
        return emitPropertyRead(ctx, n, n.object, n.property, symtab);
      }
      case "Closure": {
        registerFunctionEnvShapeHint(ctx, n.functionName, n.environment, symtab);
        const env = emitExpr(n.environment, symtab);
        const flags = (n.functionName.startsWith("__class_method_") ? FunctionHeapFlags.ClassMethod : 0) |
          (ctx.receiverMembers.has(n.functionName) ? FunctionHeapFlags.ReceiverEnvironment : 0);
        const reg = emitFunctionAlloc(ctx, n.functionName, env, flags);
        ctx.asm.releaseTemp(env);
        if (n.selfSlot === true) {
          // Its own record `{ "0": undefined, outer }` (IRClosure.selfSlot):
          // slot 0 gets the closure. The record is read back from the closure.
          const record = ctx.asm.temp();
          ctx.asm.loadHeapSlot(record, reg, 1);
          ctx.asm.storeHeapSlot(record, 0, reg);
          ctx.asm.releaseTemp(record);
        }
        return reg;
      }
      case "NewError": {
        return emitErrorAlloc(ctx, n.message, n.name ?? "Error");
      }
      case "TaggedTemplate": {
        const raw: IRNode = { kind: "ArrayLiteral", elements: n.raw.map((value) => ({ kind: "StringLiteral", value })) };
        const cookedObj: IRNode = {
          kind: "ObjectLiteral",
          properties: [
            ...n.quasis.map((piece, i) => ({
              key: String(i),
              value: { kind: "StringLiteral" as const, value: piece },
            })),
            {
              key: "length",
              value: { kind: "Literal" as const, value: n.quasis.length },
            },
            { key: "raw", value: raw },
          ],
        };
        const taggedCall: IRNode = {
          kind: "Call",
          callee: n.tag,
          args: [cookedObj, ...n.expressions],
          loc: n.loc,
        };
        return emitExpr(taggedCall, symtab);
      }
      case "NullishCoalescing": {
        const state = inferStaticNullish(ctx, n.left, symtab);
        if (state === "nullish") {
          return emitExpr(n.right, symtab);
        }
        if (state === "nonNullish") {
          return emitExpr(n.left, symtab);
        }

        const left = emitExpr(n.left, symtab);
        const leftIsNullish = emitNullishFlag(ctx, n.left, symtab, left);
        const out = ctx.asm.temp();
        const id = ctx.ifLabelCounter++;
        const useRightLabel = `.L_nullish_right_${id}`;
        const useLeftLabel = `.L_nullish_left_${id}`;
        const doneLabel = `.L_nullish_done_${id}`;

        // Runtime fallback for unknown types relies on canonical Value nullish checks.
        ctx.asm.jumpIfNonZero(leftIsNullish, useRightLabel);
        ctx.asm.jump(useLeftLabel);
        ctx.asm.emitLabel(useRightLabel);
        const right = emitExpr(n.right, symtab);
        if (out !== right) ctx.asm.mov(out, right);
        if (right !== out) ctx.asm.releaseTemp(right);
        ctx.asm.jump(doneLabel);

        ctx.asm.emitLabel(useLeftLabel);
        if (out !== left) ctx.asm.mov(out, left);
        ctx.asm.emitLabel(doneLabel);

        ctx.asm.releaseTemp(leftIsNullish);
        if (left !== out) ctx.asm.releaseTemp(left);
        return out;
      }
      case "Conditional": {
        if (!ctx.rawLaneActive && ctx.asm.wordSize === 8) {
          const id = ctx.ifLabelCounter++, thenLabel = `.L_cond_then_${id}`, doneLabel = `.L_cond_done_${id}`;
          conditions.branch(n.condition, symtab, thenLabel, true);
          const alternate = emitExpr(n.alternate, symtab);
          const out = ctx.asm.isTempPoolReg(alternate) ? alternate : ctx.asm.temp();
          if (out !== alternate) ctx.asm.mov(out, alternate);
          ctx.asm.jump(doneLabel);
          ctx.asm.emitLabel(thenLabel);
          const consequent = emitExpr(n.consequent, symtab);
          if (out !== consequent) ctx.asm.mov(out, consequent);
          if (consequent !== out) ctx.asm.releaseTemp(consequent);
          ctx.asm.emitLabel(doneLabel);
          if (alternate !== out) ctx.asm.releaseTemp(alternate);
          return out;
        }
        // `out` ANTES da condicao: cond + flag da truthiness ficam acima dele no
        // pool LIFO e sao liberados antes dos ramos; com 4 temps (armv7) alocar
        // `out` depois deles caia no wrap e reusava o registrador da condicao
        // (`m.f = c ? a : b` gravava o objeto no campo — NaN no flex shrink do P2).
        const cond = emitExpr(n.condition, symtab);
        const condTruthy = emitTruthyFlag(ctx, n.condition, symtab, cond);
        const id = ctx.ifLabelCounter++;
        const thenLabel = `.L_cond_then_${id}`;
        const doneLabel = `.L_cond_done_${id}`;

        ctx.asm.jumpIfNonZero(condTruthy, thenLabel);
        // Pool estreito (armv7: 4 temps): cond e flag morrem no salto — libera-los
        // ANTES de alocar `out` deixa so `out` vivo durante os ramos; com os dois
        // ainda no pool o wrap reusava o registrador da condicao e
        // `m.f = c ? a : b` gravava o objeto no campo. Em pools largos a ordem
        // legada fica (a renomeacao de registradores expunha um use-after-release
        // latente no stringify do native:json no arm64 — "\u00" sem os digitos).
        const narrowPool = ctx.asm.tempPoolSize <= 4;
        if (narrowPool) {
          if (condTruthy !== cond) ctx.asm.releaseTemp(condTruthy);
          ctx.asm.releaseTemp(cond);
        }
        const out = ctx.asm.temp();
        const alt = emitExpr(n.alternate, symtab);
        if (out !== alt) ctx.asm.mov(out, alt);
        if (alt !== out) ctx.asm.releaseTemp(alt);
        ctx.asm.jump(doneLabel);

        ctx.asm.emitLabel(thenLabel);
        const cons = emitExpr(n.consequent, symtab);
        if (out !== cons) ctx.asm.mov(out, cons);
        if (cons !== out) ctx.asm.releaseTemp(cons);
        ctx.asm.emitLabel(doneLabel);
        if (!narrowPool) {
          ctx.asm.releaseTemp(condTruthy);
          if (cond !== out) ctx.asm.releaseTemp(cond);
        }
        return out;
      }
      default: {
        const reg = ctx.asm.temp();
        ctx.asm.emitUndefinedValue(reg);
        return reg;
      }
    }
  }
  const conditions = createConditionEmitter(ctx, { callValue: emitRuntimeValueCall, staticTypeof: inferStaticTypeofResult, isTaggedIntLiteral, intsInPlace: numberFastPathOn });
  ctx.emitBranch = conditions.branch;
  ctx.emitRawBranchUnless = emitRawBranchUnless;
  ctx.emitF64Call = emitDirectF64Call;
  ctx.emitMemAddress = (args, symtab) => emitMemAddress(args, symtab, emitExpr);
  return emitExpr;
}
