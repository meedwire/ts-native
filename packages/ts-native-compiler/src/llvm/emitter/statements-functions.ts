/**
 * Function declaration and function-body statement emission.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { type AbsentListExit, emitAbsentListExit } from "./absent-list.ts";
import type {
  IRFunctionDeclaration,
  IRNode,
  IRRawJniAbiKind,
  TopLevelStmt,
} from "../../ir/nodes.ts";
import { restoreCurrentJmpBufForExit } from "./statements-exceptions.ts";
import {
  NATIVE_CALL_ARGC_INTRINSIC,
  NATIVE_CALL_STACK_ARG_INTRINSIC,
  NATIVE_TS_ARRAY_INTRINSICS,
} from "../../features/ts/catalog.ts";
import { declaredFunctionParamCount, type EmitterContext } from "./context.ts";
import { ScopeStack } from "./scope.ts";
import { emitExprToD0 } from "./number-lane.ts";
import { emitWords } from "./numeric/words.ts";
import { estimateFunctionLocalSlotBudget, SYNTHESIZED_SLOT_GUARD } from "./frame-planner.ts";
import {
  emitNormalizeRawJniStringParam,
  emitNormalizeRawJniStringReturn,
} from "./jni-strings.ts";
import { allocFrameSlot, CALL_INFO_ARGC_SLOT, CALL_INFO_THIS_SLOT, loadSlot, makeFrameSlot, storeSlot } from "./slots.ts";
import { emitBoxForeignPointerValue, emitFfiWrapperFunction, emitForeignPointerToRaw } from "./ffi.ts";
import type { Machine } from "./numeric/machine.ts";
import { keepsParamShape } from "./param-callers.ts";
import { RECEIVER_NAME } from "./receiver-members.ts";
import {
  VALUE_FALSE,
  VALUE_NULL,
  VALUE_TRUE,
  VALUE_UNDEFINED,
} from "../../runtime/value-core.ts";

function shouldEmitRawJniEntry(fn: IRFunctionDeclaration): boolean {
  if (fn.ffi) return false;
  return (
    fn.rawAbi === "jni" ||
    fn.rawAbi === "c" ||
    fn.rawJniParamAbiKinds !== undefined ||
    fn.rawJniReturnAbiKind !== undefined ||
    fn.rawJniReturnKind !== undefined
  );
}

function nodeHasFractionalLiteral(node: IRNode): boolean {
  switch (node.kind) {
    case "Literal":
      return !Number.isInteger(node.value);
    case "Unary":
      return nodeHasFractionalLiteral(node.operand);
    case "Binary":
    case "NullishCoalescing":
      return nodeHasFractionalLiteral(node.left) || nodeHasFractionalLiteral(node.right);
    case "Conditional":
      return nodeHasFractionalLiteral(node.condition) ||
        nodeHasFractionalLiteral(node.consequent) ||
        nodeHasFractionalLiteral(node.alternate);
    case "TemplateLiteral":
      return node.expressions.some(nodeHasFractionalLiteral);
    case "TaggedTemplate":
      return nodeHasFractionalLiteral(node.tag) ||
        node.expressions.some(nodeHasFractionalLiteral);
    case "ObjectLiteral":
      return node.properties.some((property) => nodeHasFractionalLiteral(property.value));
    case "ArrayLiteral":
      return node.elements.some(nodeHasFractionalLiteral);
    case "Call":
      return nodeHasFractionalLiteral(node.callee) || node.args.some(nodeHasFractionalLiteral);
    case "MemberAccess":
      return nodeHasFractionalLiteral(node.object) ||
        (typeof node.property === "string" ? false : nodeHasFractionalLiteral(node.property));
    case "Assignment":
      return nodeHasFractionalLiteral(node.value) ||
        (node.target.kind === "Identifier"
          ? false
          : nodeHasFractionalLiteral(node.target.object) ||
            (typeof node.target.property === "string" ? false : nodeHasFractionalLiteral(node.target.property)));
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node.target.kind === "Identifier"
        ? false
        : nodeHasFractionalLiteral(node.target.object) ||
          (typeof node.target.property === "string" ? false : nodeHasFractionalLiteral(node.target.property));
    case "Closure":
      return nodeHasFractionalLiteral(node.environment);
    case "AwaitExpression":
      return nodeHasFractionalLiteral(node.operand);
    case "LoadField":
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return nodeHasFractionalLiteral(node.object);
    case "StoreField":
      return nodeHasFractionalLiteral(node.object) || nodeHasFractionalLiteral(node.value);
    default:
      return false;
  }
}

function statementHasFractionalLiteral(stmt: TopLevelStmt): boolean {
  switch (stmt.kind) {
    case "decl":
      return nodeHasFractionalLiteral(stmt.initializer);
    case "expr":
      return nodeHasFractionalLiteral(stmt.ir);
    case "return":
      return stmt.value !== undefined && nodeHasFractionalLiteral(stmt.value);
    case "throw":
      return nodeHasFractionalLiteral(stmt.expression);
    case "if":
      return nodeHasFractionalLiteral(stmt.condition) ||
        stmt.then.some(statementHasFractionalLiteral) ||
        (stmt.else?.some(statementHasFractionalLiteral) ?? false);
    case "for":
      return stmt.init.some(statementHasFractionalLiteral) ||
        nodeHasFractionalLiteral(stmt.condition) ||
        (stmt.update !== null && nodeHasFractionalLiteral(stmt.update)) ||
        stmt.body.some(statementHasFractionalLiteral);
    case "while":
    case "doWhile":
      return nodeHasFractionalLiteral(stmt.condition) || stmt.body.some(statementHasFractionalLiteral);
    case "forIn":
      return nodeHasFractionalLiteral(stmt.object) || stmt.body.some(statementHasFractionalLiteral);
    case "forOf":
      return nodeHasFractionalLiteral(stmt.iterable) || stmt.body.some(statementHasFractionalLiteral);
    case "switch":
      return nodeHasFractionalLiteral(stmt.discriminant) ||
        stmt.clauses.some((clause) =>
          (clause.type === "case" && nodeHasFractionalLiteral(clause.value)) ||
          clause.body.some(statementHasFractionalLiteral)
        );
    case "try":
      return stmt.tryBody.some(statementHasFractionalLiteral) ||
        (stmt.catchClause?.body.some(statementHasFractionalLiteral) ?? false) ||
        (stmt.finallyBlock?.some(statementHasFractionalLiteral) ?? false);
    case "function":
      return stmt.body.some(statementHasFractionalLiteral);
    default:
      return false;
  }
}

function nodeContainsIdentifier(node: IRNode, name: string): boolean {
  switch (node.kind) {
    case "Identifier":
      return node.name === name;
    case "Unary":
      return nodeContainsIdentifier(node.operand, name);
    case "Binary":
    case "NullishCoalescing":
      return nodeContainsIdentifier(node.left, name) || nodeContainsIdentifier(node.right, name);
    case "Conditional":
      return nodeContainsIdentifier(node.condition, name) ||
        nodeContainsIdentifier(node.consequent, name) ||
        nodeContainsIdentifier(node.alternate, name);
    case "TemplateLiteral":
      return node.expressions.some((expression) => nodeContainsIdentifier(expression, name));
    case "TaggedTemplate":
      return nodeContainsIdentifier(node.tag, name) ||
        node.expressions.some((expression) => nodeContainsIdentifier(expression, name));
    case "ObjectLiteral":
      return node.properties.some((property) => nodeContainsIdentifier(property.value, name));
    case "ArrayLiteral":
      return node.elements.some((element) => nodeContainsIdentifier(element, name));
    case "Call":
      return nodeContainsIdentifier(node.callee, name) ||
        node.args.some((arg) => nodeContainsIdentifier(arg, name)) ||
        (node.thisArg !== undefined && nodeContainsIdentifier(node.thisArg, name));
    case "MemberAccess":
      return nodeContainsIdentifier(node.object, name) ||
        (typeof node.property === "string" ? false : nodeContainsIdentifier(node.property, name));
    case "Assignment":
      return nodeContainsIdentifier(node.value, name) ||
        (node.target.kind === "Identifier"
          ? node.target.name === name
          : nodeContainsIdentifier(node.target.object, name) ||
            (typeof node.target.property === "string" ? false : nodeContainsIdentifier(node.target.property, name)));
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node.target.kind === "Identifier"
        ? node.target.name === name
        : nodeContainsIdentifier(node.target.object, name) ||
          (typeof node.target.property === "string" ? false : nodeContainsIdentifier(node.target.property, name));
    case "Closure":
      return nodeContainsIdentifier(node.environment, name);
    case "AwaitExpression":
      return nodeContainsIdentifier(node.operand, name);
    case "LoadField":
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return nodeContainsIdentifier(node.object, name);
    case "StoreField":
      return nodeContainsIdentifier(node.object, name) || nodeContainsIdentifier(node.value, name);
    default:
      return false;
  }
}

function nodeHasStringLikeOperand(node: IRNode): boolean {
  switch (node.kind) {
    case "StringLiteral":
    case "TemplateLiteral":
      return true;
    case "Binary":
      return nodeHasStringLikeOperand(node.left) || nodeHasStringLikeOperand(node.right);
    case "Conditional":
      return nodeHasStringLikeOperand(node.consequent) || nodeHasStringLikeOperand(node.alternate);
    case "NullishCoalescing":
      return nodeHasStringLikeOperand(node.left) || nodeHasStringLikeOperand(node.right);
    default:
      return false;
  }
}

function nodeUsesIdentifierInNumberOperation(node: IRNode, name: string): boolean {
  switch (node.kind) {
    case "Binary": {
      const isNumericOperator =
        node.op === "sub" ||
        node.op === "mul" ||
        node.op === "div" ||
        node.op === "lt" ||
        node.op === "le" ||
        node.op === "gt" ||
        node.op === "ge" ||
        (node.op === "add" && !nodeHasStringLikeOperand(node));
      if (
        isNumericOperator &&
        (nodeContainsIdentifier(node.left, name) || nodeContainsIdentifier(node.right, name))
      ) {
        return true;
      }
      return nodeUsesIdentifierInNumberOperation(node.left, name) ||
        nodeUsesIdentifierInNumberOperation(node.right, name);
    }
    case "Unary":
      return nodeUsesIdentifierInNumberOperation(node.operand, name);
    case "NullishCoalescing":
      return nodeUsesIdentifierInNumberOperation(node.left, name) ||
        nodeUsesIdentifierInNumberOperation(node.right, name);
    case "Conditional":
      return nodeUsesIdentifierInNumberOperation(node.condition, name) ||
        nodeUsesIdentifierInNumberOperation(node.consequent, name) ||
        nodeUsesIdentifierInNumberOperation(node.alternate, name);
    case "TemplateLiteral":
      return node.expressions.some((expression) => nodeUsesIdentifierInNumberOperation(expression, name));
    case "TaggedTemplate":
      return nodeUsesIdentifierInNumberOperation(node.tag, name) ||
        node.expressions.some((expression) => nodeUsesIdentifierInNumberOperation(expression, name));
    case "ObjectLiteral":
      return node.properties.some((property) => nodeUsesIdentifierInNumberOperation(property.value, name));
    case "ArrayLiteral":
      return node.elements.some((element) => nodeUsesIdentifierInNumberOperation(element, name));
    case "Call":
      return nodeUsesIdentifierInNumberOperation(node.callee, name) ||
        node.args.some((arg) => nodeUsesIdentifierInNumberOperation(arg, name)) ||
        (node.thisArg !== undefined && nodeUsesIdentifierInNumberOperation(node.thisArg, name));
    case "MemberAccess":
      return nodeUsesIdentifierInNumberOperation(node.object, name) ||
        (typeof node.property === "string" ? false : nodeUsesIdentifierInNumberOperation(node.property, name));
    case "Assignment":
      return nodeUsesIdentifierInNumberOperation(node.value, name) ||
        (node.target.kind === "Identifier"
          ? false
          : nodeUsesIdentifierInNumberOperation(node.target.object, name) ||
            (typeof node.target.property === "string" ? false : nodeUsesIdentifierInNumberOperation(node.target.property, name)));
    case "PrefixIncDec":
    case "PostfixIncDec":
      return node.target.kind === "Identifier"
        ? node.target.name === name
        : nodeUsesIdentifierInNumberOperation(node.target.object, name) ||
          (typeof node.target.property === "string" ? false : nodeUsesIdentifierInNumberOperation(node.target.property, name));
    case "Closure":
      return nodeUsesIdentifierInNumberOperation(node.environment, name);
    case "AwaitExpression":
      return nodeUsesIdentifierInNumberOperation(node.operand, name);
    case "LoadField":
    case "CheckPresence":
    case "SetPresence":
    case "ClearPresence":
      return nodeUsesIdentifierInNumberOperation(node.object, name);
    case "StoreField":
      return nodeUsesIdentifierInNumberOperation(node.object, name) ||
        nodeUsesIdentifierInNumberOperation(node.value, name);
    default:
      return false;
  }
}

function statementUsesIdentifierInNumberOperation(stmt: TopLevelStmt, name: string): boolean {
  switch (stmt.kind) {
    case "decl":
      return nodeUsesIdentifierInNumberOperation(stmt.initializer, name);
    case "expr":
      return nodeUsesIdentifierInNumberOperation(stmt.ir, name);
    case "return":
      return stmt.value !== undefined && nodeUsesIdentifierInNumberOperation(stmt.value, name);
    case "throw":
      return nodeUsesIdentifierInNumberOperation(stmt.expression, name);
    case "if":
      return nodeUsesIdentifierInNumberOperation(stmt.condition, name) ||
        stmt.then.some((child) => statementUsesIdentifierInNumberOperation(child, name)) ||
        (stmt.else?.some((child) => statementUsesIdentifierInNumberOperation(child, name)) ?? false);
    case "for":
      return stmt.init.some((child) => statementUsesIdentifierInNumberOperation(child, name)) ||
        nodeUsesIdentifierInNumberOperation(stmt.condition, name) ||
        (stmt.update !== null && nodeUsesIdentifierInNumberOperation(stmt.update, name)) ||
        stmt.body.some((child) => statementUsesIdentifierInNumberOperation(child, name));
    case "while":
    case "doWhile":
      return nodeUsesIdentifierInNumberOperation(stmt.condition, name) ||
        stmt.body.some((child) => statementUsesIdentifierInNumberOperation(child, name));
    case "forIn":
      return nodeUsesIdentifierInNumberOperation(stmt.object, name) ||
        stmt.body.some((child) => statementUsesIdentifierInNumberOperation(child, name));
    case "forOf":
      return nodeUsesIdentifierInNumberOperation(stmt.iterable, name) ||
        stmt.body.some((child) => statementUsesIdentifierInNumberOperation(child, name));
    case "switch":
      return nodeUsesIdentifierInNumberOperation(stmt.discriminant, name) ||
        stmt.clauses.some((clause) =>
          (clause.type === "case" && nodeUsesIdentifierInNumberOperation(clause.value, name)) ||
          clause.body.some((child) => statementUsesIdentifierInNumberOperation(child, name))
        );
    case "try":
      return stmt.tryBody.some((child) => statementUsesIdentifierInNumberOperation(child, name)) ||
        (stmt.catchClause?.body.some((child) => statementUsesIdentifierInNumberOperation(child, name)) ?? false) ||
        (stmt.finallyBlock?.some((child) => statementUsesIdentifierInNumberOperation(child, name)) ?? false);
    case "function":
      return stmt.body.some((child) => statementUsesIdentifierInNumberOperation(child, name));
    default:
      return false;
  }
}

function getRawJniAbiParamCount(fn: IRFunctionDeclaration): number {
  return fn.rawJniParamAbiKinds?.length ?? fn.params.length;
}

function getRawJniImplicitParamCount(fn: IRFunctionDeclaration): number {
  const abiParamCount = getRawJniAbiParamCount(fn);
  if (abiParamCount < fn.params.length) {
    throw new Error(
      `[emit] JNI raw entry ${fn.name} has fewer ABI params than lowered function params`,
    );
  }
  return abiParamCount - fn.params.length;
}

function getRawJniAbiKindForBodyParam(
  fn: IRFunctionDeclaration,
  bodyParamIndex: number,
): IRRawJniAbiKind | undefined {
  const implicitParamCount = getRawJniImplicitParamCount(fn);
  return fn.rawJniParamAbiKinds?.[implicitParamCount + bodyParamIndex];
}

function isRawJniFloatAbiKind(
  abiKind: IRRawJniAbiKind | undefined,
): abiKind is "jfloat" | "jdouble" {
  return abiKind === "jfloat" || abiKind === "jdouble";
}

function rawJniFloatBitWidth(abiKind: "jfloat" | "jdouble"): 32 | 64 {
  return abiKind === "jfloat" ? 32 : 64;
}

const FOREIGN_HANDLE_HEAP_KIND = 8;
const FOREIGN_I64_HEAP_KIND = 9;

type RawJniReturnKind =
  | NonNullable<IRFunctionDeclaration["rawJniReturnKind"]>
  | "string";

function inferStrictRawJniReturnKindFromNode(
  ctx: EmitterContext,
  node: IRNode,
): RawJniReturnKind | null {
  switch (node.kind) {
    case "Literal":
      return "number";
    case "BooleanLiteral":
      return "boolean";
    case "StringLiteral":
    case "TemplateLiteral":
      return "string";
    case "UndefinedLiteral":
      return "void";
    case "Call":
      if (node.callee.kind !== "Identifier") return null;
      switch (ctx.functionReturnTypes.get(node.callee.name)) {
        case "number":
          return "number";
        case "boolean":
          return "boolean";
        case "string":
          return "string";
        case "undefined":
          return "void";
        default:
          return null;
      }
    default:
      return null;
  }
}

function mergeStrictRawJniReturnKinds(
  current: RawJniReturnKind | null,
  next: RawJniReturnKind | null,
): RawJniReturnKind | null {
  if (!next) return current;
  if (!current) return next;
  return current === next ? current : null;
}

function inferStrictRawJniReturnKindFromBody(
  ctx: EmitterContext,
  statements: TopLevelStmt[],
): RawJniReturnKind | null {
  let kind: RawJniReturnKind | null = null;
  for (const stmt of statements) {
    if (stmt.kind === "return") {
      const next = stmt.value
        ? inferStrictRawJniReturnKindFromNode(ctx, stmt.value)
        : "void";
      kind = mergeStrictRawJniReturnKinds(kind, next);
      if (stmt.value && !next) return null;
      continue;
    }
    if (stmt.kind === "if") {
      kind = mergeStrictRawJniReturnKinds(
        kind,
        inferStrictRawJniReturnKindFromBody(ctx, stmt.then),
      );
      if (stmt.else?.length) {
        kind = mergeStrictRawJniReturnKinds(
          kind,
          inferStrictRawJniReturnKindFromBody(ctx, stmt.else),
        );
      }
      continue;
    }
    if (
      stmt.kind === "for" ||
      stmt.kind === "while" ||
      stmt.kind === "doWhile" ||
      stmt.kind === "forIn" ||
      stmt.kind === "forOf"
    ) {
      kind = mergeStrictRawJniReturnKinds(
        kind,
        inferStrictRawJniReturnKindFromBody(ctx, stmt.body),
      );
      continue;
    }
    if (stmt.kind === "switch") {
      for (const clause of stmt.clauses) {
        kind = mergeStrictRawJniReturnKinds(
          kind,
          inferStrictRawJniReturnKindFromBody(ctx, clause.body),
        );
      }
      continue;
    }
    if (stmt.kind === "try") {
      kind = mergeStrictRawJniReturnKinds(
        kind,
        inferStrictRawJniReturnKindFromBody(ctx, stmt.tryBody),
      );
      if (stmt.catchClause) {
        kind = mergeStrictRawJniReturnKinds(
          kind,
          inferStrictRawJniReturnKindFromBody(ctx, stmt.catchClause.body),
        );
      }
      if (stmt.finallyBlock?.length) {
        kind = mergeStrictRawJniReturnKinds(
          kind,
          inferStrictRawJniReturnKindFromBody(ctx, stmt.finallyBlock),
        );
      }
    }
  }
  return kind;
}

function resolveRawJniReturnKind(
  ctx: EmitterContext,
  fn: IRFunctionDeclaration,
): RawJniReturnKind {
  if (fn.rawJniReturnAbiKind === "jstring") {
    return "string";
  }
  if (fn.rawJniReturnKind && fn.rawJniReturnKind !== "opaque") {
    return fn.rawJniReturnKind;
  }
  const strictInferred = inferStrictRawJniReturnKindFromBody(ctx, fn.body);
  if (strictInferred) return strictInferred;
  if (fn.rawJniReturnKind) return fn.rawJniReturnKind;
  const inferred = ctx.functionReturnTypes.get(fn.name);
  if (inferred === "number") return "number";
  if (inferred === "boolean") return "boolean";
  if (inferred === "string") return "string";
  if (inferred === "undefined") return "void";
  return "opaque";
}

function emitRawJniReturnNormalization(
  ctx: EmitterContext,
  kind: RawJniReturnKind,
  abiKind: IRRawJniAbiKind | undefined,
  envRawReg: string,
  stringScratch: { slotA: number; slotB: number; slotC: number },
): void {
  // Typed i32 returns need one conversion, not a live set of boolean/tag temps.
  // The return register may itself belong to the architecture's temporary pool.
  if (abiKind === "jint") {
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.mov(ctx.asm.arg(0), ctx.asm.returnReg);
    ctx.asm.call("ntsc_value_to_i32_runtime");
    return;
  }
  // Typed foreign floating returns use the FP return register, not a tagged GP Value.
  if (isRawJniFloatAbiKind(abiKind)) {
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.mov(ctx.asm.arg(0), ctx.asm.returnReg);
    ctx.asm.call("ntsc_value_to_double");
    const bits = rawJniFloatBitWidth(abiKind);
    ctx.asm.storeFloatReturn(ctx.asm.frameReg, stringScratch.slotA, bits);
    ctx.asm.loadFloatArg(0, ctx.asm.frameReg, stringScratch.slotA, bits);
    return;
  }
  // Everything below reads the Value from `value`, a var reg: on x86_64 the
  // return register is itself a pool temp. One flag and one scratch answer every
  // test and constants go straight into the return register. The former eleven
  // live temps outnumbered the pool (9 on ARM64, 4 on x86_64/ARMv7): a later test
  // landed on `zero`, so a C or JNI `false` came back as 1.
  const value = ctx.asm.allocVarReg();
  ctx.asm.mov(value, ctx.asm.returnReg);
  const flag = ctx.asm.temp();
  const scratch = ctx.asm.temp();
  const caseId = ctx.ifLabelCounter++;
  const returnZeroLabel = `.L_jni_raw_ret_zero_${caseId}`;
  const doneLabel = `.L_jni_raw_ret_done_${caseId}`;
  const branchIfValue = (immediate: number, label: string): void => {
    ctx.asm.movImm(scratch, immediate);
    ctx.asm.cmp(flag, value, scratch, "strictEq");
    ctx.asm.jumpIfNonZero(flag, label);
  };
  const branchIfHeapKind = (heapKind: number, label: string): void => {
    ctx.asm.loadHeapKind(scratch, value);
    ctx.asm.movImm(flag, heapKind);
    ctx.asm.cmp(flag, scratch, flag, "strictEq");
    ctx.asm.jumpIfNonZero(flag, label);
  };
  const finish = (): void => {
    ctx.asm.emitLabel(doneLabel);
    ctx.asm.releaseTemp(scratch);
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(value);
  };
  branchIfValue(VALUE_NULL, returnZeroLabel);
  branchIfValue(VALUE_UNDEFINED, returnZeroLabel);

  if (kind === "void") {
    ctx.asm.emitLabel(returnZeroLabel);
    ctx.asm.movImm(ctx.asm.returnReg, 0);
    finish();
    return;
  }

  // `jstring` is the ABI source of truth for raw JNI exports. Lowering may
  // still classify the high-level return as `opaque` (for example `string`
  // aliases or cloned decorator metadata), but the wrapper must preserve the
  // JNI object-return contract and normalize through NewStringUTF.
  if (abiKind === "jstring" || kind === "string") {
    const normalizeLabel = `.L_jni_raw_ret_string_${caseId}`;
    ctx.asm.jump(normalizeLabel);
    ctx.asm.emitLabel(returnZeroLabel);
    ctx.asm.movImm(ctx.asm.returnReg, 0);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(normalizeLabel);
    emitNormalizeRawJniStringReturn(ctx, envRawReg, value, stringScratch);
    finish();
    return;
  }

  if (abiKind === "jlong") {
    const intLabel = `.L_jni_raw_ret_i64_int_${caseId}`;
    const inspectLabel = `.L_jni_raw_ret_i64_inspect_${caseId}`;
    const unwrapLabel = `.L_jni_raw_ret_i64_unwrap_${caseId}`;
    ctx.asm.isIntValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, intLabel);
    ctx.asm.isRefValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, inspectLabel);
    ctx.asm.emitLabel(returnZeroLabel);
    ctx.asm.movImm(ctx.asm.returnReg, 0);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(intLabel);
    ctx.asm.unboxIntValue(ctx.asm.returnReg, value);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(inspectLabel);
    branchIfHeapKind(FOREIGN_I64_HEAP_KIND, unwrapLabel);
    ctx.asm.jump(returnZeroLabel);
    ctx.asm.emitLabel(unwrapLabel);
    ctx.asm.loadHeapSlot(ctx.asm.returnReg, value, 0);
    finish();
    return;
  }

  if (kind === "opaque") {
    const inspectLabel = `.L_jni_raw_ret_inspect_${caseId}`;
    const unwrapLabel = `.L_jni_raw_ret_unwrap_${caseId}`;
    const intLabel = `.L_jni_raw_ret_int_${caseId}`;
    ctx.asm.isIntValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, intLabel);
    ctx.asm.isRefValue(flag, value);
    ctx.asm.jumpIfNonZero(flag, inspectLabel);
    ctx.asm.mov(ctx.asm.returnReg, value);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(intLabel);
    ctx.asm.unboxIntValue(ctx.asm.returnReg, value);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(returnZeroLabel);
    ctx.asm.movImm(ctx.asm.returnReg, 0);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(inspectLabel);
    branchIfHeapKind(8, unwrapLabel);
    ctx.asm.mov(ctx.asm.returnReg, value);
    ctx.asm.jump(doneLabel);
    ctx.asm.emitLabel(unwrapLabel);
    ctx.asm.loadHeapSlot(ctx.asm.returnReg, value, 0);
    finish();
    return;
  }

  const trueLabel = `.L_jni_raw_ret_true_${caseId}`;
  const intLabel = `.L_jni_raw_ret_int_${caseId}`;
  branchIfValue(VALUE_TRUE, trueLabel);
  branchIfValue(VALUE_FALSE, returnZeroLabel);
  ctx.asm.isIntValue(flag, value);
  ctx.asm.jumpIfNonZero(flag, intLabel);
  ctx.asm.mov(ctx.asm.returnReg, value);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(trueLabel);
  ctx.asm.movImm(ctx.asm.returnReg, 1);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(intLabel);
  ctx.asm.unboxIntValue(ctx.asm.returnReg, value);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(returnZeroLabel);
  ctx.asm.movImm(ctx.asm.returnReg, 0);
  finish();
}

function emitNormalizeRawJniParam(
  ctx: EmitterContext,
  rawReg: string,
  hint: IRFunctionDeclaration["paramTypes"] extends Array<infer T> ? T : never,
  abiKind: IRRawJniAbiKind | undefined,
  envRawReg: string,
  stringScratch: { slotA: number; slotB: number; slotC: number },
  rawOffset: number,
): string {
  if (abiKind === "jstring" && hint === "string") {
    return emitNormalizeRawJniStringParam(ctx, envRawReg, rawReg, stringScratch);
  }
  if (isRawJniFloatAbiKind(abiKind)) {
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.loadFloatArg(0, ctx.asm.frameReg, rawOffset, rawJniFloatBitWidth(abiKind));
    if (abiKind === "jfloat") {
      ctx.asm.promoteFloatReturnF32ToF64();
    }
    ctx.asm.call("ntsc_number_from_f64");
    const boxed = ctx.asm.temp();
    if (boxed !== ctx.asm.returnReg) {
      ctx.asm.mov(boxed, ctx.asm.returnReg);
    }
    return boxed;
  }
  if (abiKind === "jlong") {
    const boxed = ctx.asm.temp();
    const rawStable = ctx.asm.allocVarReg();
    ctx.asm.mov(rawStable, rawReg);
    ctx.asm.allocHeap(boxed, 8);
    ctx.asm.initHeapHeader(boxed, FOREIGN_I64_HEAP_KIND, 0, null, 1);
    ctx.asm.storeHeapSlot(boxed, 0, rawStable);
    ctx.asm.releaseTemp(rawStable);
    return boxed;
  }
  if (hint === "number" || abiKind === "jint" || abiKind === "juint") {
    // A raw word is boxed as a word: a tagged int holds 29 bits on ARMv7, so a
    // pointer, u32 or i32 past 2^28 becomes a Number instead of losing its top
    // bits (a pthread worker got `arg & 0x1fffffff` and wrote to unmapped
    // memory). On 64-bit targets boxWordValue is the same shift-and-tag.
    if (ctx.asm.wordSize === 4) ctx.runtimeNumberHelpersUsed = true;
    const boxed = ctx.asm.temp();
    if (abiKind === "jint") {
      const signedRaw = ctx.asm.temp();
      ctx.asm.toInt32(signedRaw, rawReg);
      ctx.asm.boxWordValue(boxed, signedRaw, true);
      ctx.asm.releaseTemp(signedRaw);
    } else if (abiKind === "juint") {
      const narrowed = ctx.asm.temp();
      ctx.asm.toUint32(narrowed, rawReg);
      ctx.asm.boxWordValue(boxed, narrowed);
      ctx.asm.releaseTemp(narrowed);
    } else {
      ctx.asm.boxWordValue(boxed, rawReg);
    }
    return boxed;
  }
  if (hint === "boolean") {
    const zero = ctx.asm.temp();
    const flag = ctx.asm.temp();
    const boxed = ctx.asm.temp();
    ctx.asm.movImm(zero, 0);
    ctx.asm.cmp(flag, rawReg, zero, "strictNe");
    ctx.asm.boxBoolValue(boxed, flag);
    ctx.asm.releaseTemp(flag);
    ctx.asm.releaseTemp(zero);
    return boxed;
  }
  if (hint === "string") {
    return emitNormalizeRawJniStringParam(ctx, envRawReg, rawReg, stringScratch);
  }
  return emitBoxForeignPointerValue(ctx, rawReg);
}

/**
 * Entry wrapper for @abi("value") functions: the runtime-value ABI used by
 * emitRuntimeValueCall (tagged Values in x0..xN, no TS env, return Value in x0).
 * Params pass through to the body unchanged (the body reserves arg0 for env), and
 * the body's Value return is returned as-is — no boxing/normalization. This is
 * how the self-hosted timer/GC runtime functions (e.g. ntsc_timer_reserve_runtime)
 * are called by generated code.
 */
function emitValueAbiEntryWrapper(
  ctx: EmitterContext,
  fn: IRFunctionDeclaration,
  bodyStartLabel: string,
): void {
  const regLimit = ctx.asm.argRegCount - 1;
  const paramCount = fn.params.length;
  if (paramCount > regLimit) {
    throw new Error(
      `[emit] @abi("value") ${fn.name} excede o limite de ${regLimit} parâmetros em registradores`,
    );
  }
  ctx.asm.emitGlobalFunction(fn.name);
  const extraSlots = 2;
  const localBytes = Math.max(
    16,
    Math.ceil(((paramCount + extraSlots) * 8) / 16) * 16,
  );
  const rawOffset = (index: number) => -8 * (index + 1);
  ctx.asm.enterFrame(localBytes);
  // Spill incoming Value args to the frame, then reload shifted by one so the
  // body receives env=null in arg0 and the Values in arg1..argN. The round-trip
  // avoids clobbering an arg register before it is read.
  for (let i = 0; i < paramCount; i++) {
    ctx.asm.storeToReg(ctx.asm.frameReg, rawOffset(i), ctx.asm.arg(i));
  }
  for (let i = 0; i < paramCount; i++) {
    const dest = ctx.asm.arg(i + 1);
    const src = ctx.asm.temp();
    ctx.asm.loadFromReg(src, ctx.asm.frameReg, rawOffset(i));
    if (src !== dest) ctx.asm.mov(dest, src);
    ctx.asm.releaseTemp(src);
  }
  ctx.asm.emitNullValue(ctx.asm.arg(0));
  ctx.asm.call(bodyStartLabel);
  // Return Value already sits in returnReg — pass through unchanged, unless
  // "raw-return" asked for it untagged into a raw C integer (tagged-int >> 3).
  //
  // Corpo em lane raw (modulo "use raw"): o retorno JA e palavra crua — o untag seria
  // um `asr #3` destrutivo. E os parametros tambem chegaram crus ao corpo (o wrapper
  // nao converteu nada), que e exatamente o contrato de "raw-param". Ou seja: num
  // modulo raw, raw-return/raw-param sao satisfeitos por construcao.
  const bodyIsRaw = ctx.rawLaneEnabled && fn.rawLane === true;
  if (fn.rawAbiRawReturn === true && !bodyIsRaw) {
    ctx.asm.unboxIntValue(ctx.asm.returnReg, ctx.asm.returnReg);
  }
  if (fn.rawAbiRawParams === true && !bodyIsRaw) {
    throw new Error(
      `[emit] @abi("value","raw-param") em '${fn.name}' exige corpo em lane raw (modulo "use raw"): fora dele o corpo trataria a palavra crua como Value taggeado`,
    );
  }
  ctx.asm.leaveFrame();
  ctx.asm.ret();
}

function emitRawJniEntryWrapper(
  ctx: EmitterContext,
  fn: IRFunctionDeclaration,
  bodyStartLabel: string,
): void {
  const regLimit = ctx.asm.argRegCount - 1;
  const abiParamCount = getRawJniAbiParamCount(fn);
  const bodyParamCount = fn.params.length;
  const implicitParamCount = getRawJniImplicitParamCount(fn);
  // A C entry in a `"use raw"` module already speaks machine words on both
  // sides of the body call. The Value-lane JNI/C wrapper below must not box its
  // arguments or interpret its raw result as a tagged Value.
  const rawC = ctx.rawLaneEnabled && fn.rawLane === true && fn.rawAbi === "c";
  if (rawC && (
    implicitParamCount !== 0 ||
    fn.rawJniParamAbiKinds?.some((kind) => isRawJniFloatAbiKind(kind) || kind === "jstring") ||
    isRawJniFloatAbiKind(fn.rawJniReturnAbiKind) || fn.rawJniReturnAbiKind === "jstring"
  )) {
    throw new Error(`[emit] abi.c '${fn.name}' em lane raw aceita somente palavras escalares inteiras/ponteiros`);
  }

  ctx.asm.emitHostAbiEntry(fn.name, Array.from({ length: abiParamCount }, (_, index) => {
    const kind = fn.rawJniParamAbiKinds?.[index];
    return kind === "jfloat" ? "f32" : kind === "jdouble" ? "f64" : "integer";
  }));
  ctx.asm.emitGlobalFunction(fn.name);
  const slotCount = abiParamCount + bodyParamCount;
  const extraSlots = 4;
  const localBytes = Math.max(
    16,
    Math.ceil(((slotCount + extraSlots) * 8) / 16) * 16,
  );
  const rawOffset = (index: number) => -8 * (index + 1);
  const boxedOffset = (index: number) => -8 * (abiParamCount + index + 1);
  const stringScratch = {
    slotA: -8 * (slotCount + 1),
    slotB: -8 * (slotCount + 2),
    slotC: -8 * (slotCount + 3),
  };
  ctx.asm.enterFrame(localBytes);

  let gpIndex = 0;
  let fpIndex = 0;
  for (let i = 0; i < abiParamCount; i++) {
    const abiKind = fn.rawJniParamAbiKinds?.[i];
    if (isRawJniFloatAbiKind(abiKind)) {
      ctx.asm.storeFloatArg(
        fpIndex,
        ctx.asm.frameReg,
        rawOffset(i),
        rawJniFloatBitWidth(abiKind),
      );
      fpIndex++;
      continue;
    }
    if (gpIndex < ctx.asm.argRegCount) {
      ctx.asm.storeToReg(ctx.asm.frameReg, rawOffset(i), ctx.asm.arg(gpIndex));
    } else {
      // Alem dos registradores de argumento o valor veio pela PILHA do chamador.
      // Em arm64 sao 8 e nenhuma entrada JNI chegava aqui; em ARM32 sao 4, e
      // `nativeOnSurfaceChanged(env, this, surface, w, h)` ja transborda.
      const stackArg = ctx.asm.temp();
      ctx.asm.loadIncomingStackArg(stackArg, gpIndex - ctx.asm.argRegCount);
      ctx.asm.storeToReg(ctx.asm.frameReg, rawOffset(i), stackArg);
      ctx.asm.releaseTemp(stackArg);
    }
    gpIndex++;
  }
  ctx.asm.countHostEntry();

  for (let i = 0; i < bodyParamCount; i++) {
    const rawReg = ctx.asm.temp();
    ctx.asm.loadFromReg(rawReg, ctx.asm.frameReg, rawOffset(implicitParamCount + i));
    if (rawC) {
      ctx.asm.storeToReg(ctx.asm.frameReg, boxedOffset(i), rawReg);
      ctx.asm.releaseTemp(rawReg);
      continue;
    }
    const envRawReg = ctx.asm.temp();
    ctx.asm.loadFromReg(envRawReg, ctx.asm.frameReg, rawOffset(0));
    const abiKind = getRawJniAbiKindForBodyParam(fn, i);
    // JNIEnv* is opaque even when its TS alias infers a numeric hint.
    // A tagged integer loses high bits of a tagged Android pointer.
    const explicitEnv = implicitParamCount === 0 && i === 0 && abiKind === "jopaque";
    const boxed = emitNormalizeRawJniParam(
      ctx,
      rawReg,
      explicitEnv ? undefined : fn.paramTypes?.[i],
      abiKind,
      envRawReg,
      stringScratch,
      rawOffset(implicitParamCount + i),
    );
    ctx.asm.storeToReg(ctx.asm.frameReg, boxedOffset(i), boxed);
    ctx.asm.releaseTemp(rawReg);
    ctx.asm.releaseTemp(envRawReg);
    ctx.asm.releaseTemp(boxed);
  }

  // Parametros alem dos registradores de argumento vao pela PILHA. arg(0) fica com o
  // env do closure, entao cabem argRegCount-1: sete em arm64 (nunca transborda) e
  // TRES em ARM32, onde nativeOnSurfaceChanged ja passa disso. Os offsets boxados sao
  // relativos ao frame, entao mover sp aqui e seguro.
  const bodyStackSlots = Math.max(0, bodyParamCount - regLimit);
  ctx.asm.reserveOutgoingStackArgs(bodyStackSlots);
  for (let i = 0; i < bodyParamCount; i++) {
    const src = ctx.asm.temp();
    ctx.asm.loadFromReg(src, ctx.asm.frameReg, boxedOffset(i));
    if (i < regLimit) {
      const dest = ctx.asm.arg(i + 1);
      if (src !== dest) {
        ctx.asm.mov(dest, src);
      }
    } else {
      ctx.asm.storeOutgoingStackArg(i - regLimit, src);
    }
    ctx.asm.releaseTemp(src);
  }
  ctx.asm.emitNullValue(ctx.asm.arg(0));
  ctx.asm.call(bodyStartLabel);
  ctx.asm.releaseOutgoingStackArgs(bodyStackSlots);
  if (rawC) {
    ctx.asm.leaveFrame();
    ctx.asm.ret();
    return;
  }
  const returnKind = resolveRawJniReturnKind(ctx, fn);
  if (fn.rawAbi === "c" && (fn.rawJniReturnAbiKind === "jopaque" || fn.rawJniReturnAbiKind === "jword") &&
    (returnKind === "opaque" || returnKind === "number")) {
    // A C word return (usize/isize/pointer) converts like a foreign pointer
    // argument: nullish 0, int untagged, foreign handle unwrapped, a Number that
    // held a word too wide for a tagged int converted back. The opaque path
    // below returned the tagged bits, and on x86_64 its temps overwrote %rax
    // (the return register is a pool temp there) before reading it.
    const raw = emitForeignPointerToRaw(ctx, ctx.asm.returnReg);
    ctx.asm.mov(ctx.asm.returnReg, raw);
    ctx.asm.releaseTemp(raw);
    ctx.asm.leaveFrame();
    ctx.asm.ret();
    return;
  }
  // Argument registers are outside the temp pool; allocating a temp here could
  // hand out returnReg and destroy the freshly returned Value before conversion.
  const envRawReg = ctx.asm.arg(1);
  ctx.asm.loadFromReg(envRawReg, ctx.asm.frameReg, rawOffset(0));
  emitRawJniReturnNormalization(
    ctx,
    returnKind,
    fn.rawJniReturnAbiKind,
    envRawReg,
    stringScratch,
  );
  ctx.asm.leaveFrame();
  ctx.asm.ret();
}

function restRegisterName(index: number): string {
  return `__ntsc_rest_reg_${index}`;
}

/**
 * `function f(a, ...rest)`: replaces the parameter at `restIndex` with an array
 * of exactly the arguments the call passed from there on — the registers saved
 * by the prologue, then the stack arguments, up to the call's argument count.
 */
function restParameterPrologue(fn: IRFunctionDeclaration, restIndex: number, regLimit: number): TopLevelStmt[] {
  const list = "__ntsc_rest_list";
  const counter = "__ntsc_rest_index";
  const restName = fn.params[restIndex]!;
  const argc: IRNode = { kind: "Call", callee: { kind: "Identifier", name: NATIVE_CALL_ARGC_INTRINSIC }, args: [] };
  const int = (value: number): IRNode => ({ kind: "Literal", value });
  const push = (value: IRNode): TopLevelStmt => ({
    kind: "expr",
    ir: { kind: "Call", callee: { kind: "Identifier", name: NATIVE_TS_ARRAY_INTRINSICS.pushNative }, args: [{ kind: "Identifier", name: list }, value] },
  });
  const out: TopLevelStmt[] = [{ kind: "decl", name: list, initializer: { kind: "ArrayLiteral", elements: [] } }];
  for (let index = restIndex; index < regLimit; index++) {
    const value: IRNode = { kind: "Identifier", name: index === restIndex ? restName : restRegisterName(index) };
    out.push({
      kind: "if",
      condition: { kind: "Binary", op: "gt", left: argc, right: int(index) },
      then: [push(value)],
    });
  }
  out.push({
    kind: "for",
    init: [{ kind: "decl", name: counter, initializer: int(Math.max(restIndex, regLimit)) }],
    condition: { kind: "Binary", op: "lt", left: { kind: "Identifier", name: counter }, right: argc },
    update: {
      kind: "Assignment",
      op: "assign",
      target: { kind: "Identifier", name: counter },
      value: { kind: "Binary", op: "add", left: { kind: "Identifier", name: counter }, right: int(1) },
    },
    body: [push({
      kind: "Call",
      callee: { kind: "Identifier", name: NATIVE_CALL_STACK_ARG_INTRINSIC },
      args: [{ kind: "Binary", op: "sub", left: { kind: "Identifier", name: counter }, right: int(regLimit) }],
    })],
  });
  out.push({
    kind: "expr",
    ir: { kind: "Assignment", op: "assign", target: { kind: "Identifier", name: restName }, value: { kind: "Identifier", name: list } },
  });
  return out;
}

/** The body with its words in registers; null when it needs the general emission. */
function wordFunction(ctx: EmitterContext, machine: Machine, fn: IRFunctionDeclaration, prefix: string, entry: boolean): readonly string[] | null {
  const { asm } = ctx, body = emitWords(fn, entry, prefix, asm.spellSymbol("x") !== "x", {
    name: (name) => {
      const label = ctx.scope.get(name);
      if (label === undefined || label === null) return null;
      const value = ctx.rawConstantBySlot.get(label);
      return value === undefined ? { kind: "variable", label } : { kind: "constant", value };
    },
    function: (name) => ctx.functionDecls.find((other) => other.name === name),
    symbol: (name) => asm.spellSymbol(ctx.programSymbol(name)),
    external: (name) => name,
    host: (label, callee, integers) => asm.hostCallLines(label, callee, integers),
  }, machine);
  if (typeof body === "string") {
    if (process.env.NTSC_NUM_LANE_STATS === "1") console.error(`[numeric] raw ${fn.name}: ${body}`);
    return null;
  }
  return body;
}

export function emitFunction(
  ctx: EmitterContext,
  fn: IRFunctionDeclaration,
  /** One with `@abi("value")` again, as the program calls it: with the environment before its arguments. */
  forProgram = false,
): void {
  if (fn.ffi) {
    emitFfiWrapperFunction(ctx, fn);
    return;
  }
  ctx.asm.resetRegisterState();
  const fnId = ctx.labelCounter++;
  const epilogueLabel = `.L_fn_epilogue_${fnId}`;
  const paramCount = fn.params.length;
  const paramOffsets = new Map<string, number>();
  const frameSlotKey = `fn${fnId}`;
  paramOffsets.set("_env", 8);
  for (let i = 0; i < paramCount; i++) {
    paramOffsets.set(fn.params[i]!, (i + 2) * 8);
  }
  const readsCallInfo = fn.bindsThis === true || fn.restIndex !== undefined;
  if (readsCallInfo) {
    // An entry from C (abi.c, value ABI, JNI) passes no call-info block.
    if (fn.rawAbi !== undefined || shouldEmitRawJniEntry(fn)) {
      throw new Error(`[emit] '${fn.name}': uma função exportada para C não pode usar this nem parâmetro rest`);
    }
    paramOffsets.set(CALL_INFO_THIS_SLOT, (paramCount + 2) * 8);
    paramOffsets.set(CALL_INFO_ARGC_SLOT, (paramCount + 3) * 8);
  }
  // A rest parameter collects the register arguments after it: the prologue
  // keeps them in their own slots before anything reuses the registers.
  const argRegLimit = ctx.asm.argRegCount - 1;
  const restRegisterSaves: number[] = [];
  if (fn.restIndex !== undefined) {
    for (let index = fn.restIndex + 1; index < argRegLimit; index++) {
      restRegisterSaves.push(index);
      paramOffsets.set(restRegisterName(index), (paramOffsets.size + 1) * 8);
    }
  }

  const fnScope = new ScopeStack(ctx.scope);
  fnScope.set("_env", makeFrameSlot(ctx, -paramOffsets.get("_env")!, frameSlotKey));
  if (ctx.receiverMembers.has(fn.name)) fnScope.set(RECEIVER_NAME, makeFrameSlot(ctx, -paramOffsets.get("_env")!, frameSlotKey));
  const envHint = ctx.functionEnvShapeHints.get(fn.name);
  if (envHint) {
    const envSlot = fnScope.get("_env");
    if (envSlot) {
      ctx.shapeHintBySlot.set(envSlot, envHint);
    }
  }
  for (const p of fn.params) {
    fnScope.set(p, makeFrameSlot(ctx, -paramOffsets.get(p)!, frameSlotKey));
  }
  for (const index of restRegisterSaves) {
    const name = restRegisterName(index);
    fnScope.set(name, makeFrameSlot(ctx, -paramOffsets.get(name)!, frameSlotKey));
  }
  const f64Abi = ctx.f64Abi.get(fn.name);
  const fpParamIds = new Map<number, number>();
  f64Abi?.fpParams.forEach((paramIndex, k) => fpParamIds.set(paramIndex, k));
  // Locais crus: slots de frame logo depois dos parametros (offset a +-255 do frame), ids depois dos parametros FP.
  const rawLocalSlots = f64Abi?.localSlots ?? 0;
  const rawLocalOffsets: number[] = [];
  for (let k = 0; k < rawLocalSlots; k++) {
    const off = (paramOffsets.size + 1) * 8;
    paramOffsets.set(`__f64_local_${k}`, off);
    rawLocalOffsets.push(off);
  }
  const hasFractionalLiteral = fn.body.some(statementHasFractionalLiteral);
  const inferredReturnType = ctx.functionReturnTypes.get(fn.name);
  const hasFractionalNumberReturn = inferredReturnType === "fractional-number";
  const valueTypeHints = ctx.functionParamValueTypeHints.get(fn.name);
  for (let i = 0; i < fn.params.length; i++) {
    const paramName = fn.params[i]!;
    const slot = fnScope.get(paramName);
    const hintedType = fn.paramTypes?.[i];
    if (!slot || !hintedType || hintedType === "unknown" || fpParamIds.has(i)) continue;
    const hasFractionalArgument =
      valueTypeHints?.get(i) === "fractional-number" &&
      fn.body.some((stmt) => statementUsesIdentifierInNumberOperation(stmt, paramName));
    ctx.varTypes.set(
      slot,
      hintedType === "number" && (hasFractionalLiteral || hasFractionalNumberReturn || hasFractionalArgument)
        ? "fractional-number"
        : hintedType,
    );
  }
  const paramHints = ctx.functionParamShapeHints.get(fn.name);
  if (paramHints) {
    const paramHintConflicts = ctx.functionParamShapeHintConflicts.get(fn.name);
    for (let i = 0; i < fn.params.length; i++) {
      const slot = fnScope.get(fn.params[i]!);
      if (!slot) continue;
      if (paramHintConflicts?.has(i)) {
        ctx.dynamicShapeSlots.add(slot);
        continue;
      }
      const hint = paramHints.get(i);
      if (!hint || !keepsParamShape(ctx.paramCallers, fn.name, i)) continue;
      ctx.shapeHintBySlot.set(slot, hint);
    }
  }

  const estimatedLocalSlots = estimateFunctionLocalSlotBudget(
    fn.body,
    ctx.nativeObjectsGetObjectName,
    (name) => declaredFunctionParamCount(ctx.functionDecls, name),
  );
  const minimumLocalSlots = 16;
  const localSlotBudget = Math.max(
    minimumLocalSlots,
    estimatedLocalSlots + SYNTHESIZED_SLOT_GUARD,
  );
  const totalFrameSlots = paramCount + 1 + (readsCallInfo ? 2 : 0) + restRegisterSaves.length + localSlotBudget + 1 + rawLocalSlots;
  const frameAllocationSize = Math.ceil((totalFrameSlots * 8) / 16) * 16;
  const bodyStartLabel = `.L_fn_body_${fnId}`;
  const valueEntry = fn.rawAbi === "value" && !forProgram;
  const words = ctx.rawMachine && fn.rawLane === true && !readsCallInfo ? wordFunction(ctx, ctx.rawMachine, fn, `raw${fnId}`, valueEntry) : null;
  if (words && valueEntry) {
    // Words come and go as they are: the body itself is the entry.
    ctx.asm.emitGlobalFunction(fn.name);
    ctx.asm.emitLines(words);
    return;
  }
  if (forProgram) {
    ctx.asm.emitGlobalFunction(ctx.programSymbol(fn.name));
  } else if (valueEntry) {
    emitValueAbiEntryWrapper(ctx, fn, bodyStartLabel);
  } else if (shouldEmitRawJniEntry(fn)) {
    emitRawJniEntryWrapper(ctx, fn, bodyStartLabel);
  } else {
    ctx.asm.emitPublicHostEntry(fn.name, paramCount);
    ctx.asm.emitGlobalFunction(ctx.generalSymbol(fn.name));
  }
  ctx.asm.emitLabel(bodyStartLabel);
  if (words) { ctx.asm.emitLines(words); return; }
  ctx.asm.enterFrame(frameAllocationSize);
  if (readsCallInfo) {
    // First thing: the block's address lives in a register the parameter copy below may reuse.
    ctx.asm.stashCallInfo(paramOffsets.get(CALL_INFO_THIS_SLOT)!, paramOffsets.get(CALL_INFO_ARGC_SLOT)!);
  }
  const envSlotOff = paramOffsets.get("_env")!;
  ctx.asm.storeToReg(ctx.asm.frameReg, -envSlotOff, ctx.asm.arg(0));
  const regLimit = ctx.asm.argRegCount - 1;
  const f64SlotOffsets = new Map<number, number>();
  rawLocalOffsets.forEach((off, k) => f64SlotOffsets.set((f64Abi?.fpParams.length ?? 0) + k, -off));
  for (let i = 0; i < paramCount; i++) {
    const pName = fn.params[i]!;
    const off = paramOffsets.get(pName)!;
    const fpId = fpParamIds.get(i);
    if (fpId !== undefined) {
      // Convencao FP: o argumento chegou em d{k}/xmm{k}; nada a copiar do registrador inteiro.
      // O slot guarda os bits do double e so a lane o le (`__ntsc_f64_slot`); o offset fica a +-255 do frame.
      ctx.asm.storeFloatArg(fpId, ctx.asm.frameReg, -off, 64);
      f64SlotOffsets.set(fpId, -off);
      continue;
    }
    if (i < regLimit) {
      ctx.asm.storeToReg(ctx.asm.frameReg, -off, ctx.asm.arg(i + 1));
      continue;
    }
    const incoming = ctx.asm.temp();
    ctx.asm.loadIncomingStackArg(incoming, i - regLimit);
    ctx.asm.storeToReg(ctx.asm.frameReg, -off, incoming);
    ctx.asm.releaseTemp(incoming);
  }
  for (const index of restRegisterSaves) {
    ctx.asm.storeToReg(ctx.asm.frameReg, -paramOffsets.get(restRegisterName(index))!, ctx.asm.arg(index + 1));
  }

  const prevScope = ctx.scope;
  const prevSymtab = ctx.symtab;
  const prevActiveFrame = ctx.activeFrame;
  const prevEmitStatement = ctx.emitStatement;
  const prevFunctionName = ctx.currentFunctionName;
  const prevRawLaneActive = ctx.rawLaneActive;
  const prevScopeExitBaseDepth = ctx.functionScopeExitBaseDepth;
  const prevF64SlotOffsets = ctx.f64SlotOffsets;
  ctx.f64SlotOffsets = f64SlotOffsets;
  const prevAbsentList = ctx.absentList, absentList: AbsentListExit = { label: `.L_absent_list_${ctx.labelCounter++}`, used: false };
  ctx.absentList = absentList;
  ctx.scope = fnScope;
  ctx.symtab = fnScope;
  ctx.activeFrame = {
    paramOffsets,
    nextLocal: 0,
    localBudget: localSlotBudget,
    slotKey: frameSlotKey,
  };
  ctx.currentFunctionName = fn.name;
  ctx.rawLaneActive = ctx.rawLaneEnabled && fn.rawLane === true;
  // Uma funcao emitida INLINE dentro do try de outra (declaracao aninhada) nao
  // pode processar os scope-exits do frame de fora: um `return` dela restauraria
  // jmp_buf alheio e ainda emitiria o finally da funcao externa no corpo errado.
  ctx.functionScopeExitBaseDepth = ctx.scopeExitStack.length;

  function emitFnStatement(stmt: TopLevelStmt): void {
    ctx.asm.resetRegisterState();
    if (stmt.kind === "return" && f64Abi?.returnsFp === true) {
      // Retorno FP: o valor vai em d0 e nada toca em returnReg (sem `try`: o plano garante).
      if (stmt.value === undefined || ctx.scopeExitStack.length > ctx.functionScopeExitBaseDepth) {
        throw new Error(`[emit] '${fn.name}': retorno FP sem valor ou dentro de try`);
      }
      emitExprToD0(ctx, stmt.value, ctx.symtab);
      ctx.asm.jump(epilogueLabel);
      return;
    }
    if (stmt.kind === "return") {
      const retReg = ctx.asm.returnReg;
      // Sair de um `try` por `return` TAMBEM tem que rodar o finally. So o
      // fallthrough caia no bloco; qualquer return no meio pulava direto para o
      // epilogo, entao limpeza escrita em finally vazava em silencio no caminho
      // normal (e so rodava quando havia excecao).
      const pending = ctx.scopeExitStack.slice(ctx.functionScopeExitBaseDepth);
      if (pending.length === 0) {
        if (stmt.value) {
          const reg = ctx.emitExpr(stmt.value, ctx.symtab);
          if (reg !== retReg) ctx.asm.mov(retReg, reg);
        } else {
          ctx.asm.emitUndefinedValue(retReg);
        }
        ctx.asm.jump(epilogueLabel);
        return;
      }
      // O valor de retorno e avaliado ANTES dos exits (semantica de JS) e tem
      // que sobreviver ao restore do handler mesmo sem finally: em x86_64 o
      // temp desse restore pode ser o proprio returnReg (%rax). Um finally
      // tambem pode reaproveitar qualquer var reg. Salvamos antes de ambos.
      const reg = stmt.value ? ctx.emitExpr(stmt.value, ctx.symtab) : retReg;
      if (!stmt.value) ctx.asm.emitUndefinedValue(reg);
      // In the frame, since the `finally` may enter this function again.
      const savedSlot = allocFrameSlot(ctx);
      storeSlot(ctx, savedSlot, reg);
      // Remove one exited frame at a time. Outer frames stay active while an
      // inner finally runs: break/continue there can override this return and
      // must neither re-enter the same finally nor skip an outer one.
      const poppedScopes: typeof ctx.scopeExitStack = [];
      const poppedHandlers: typeof ctx.exceptionHandlerStack = [];
      try {
        for (let index = pending.length - 1; index >= 0; index -= 1) {
          const handler = ctx.scopeExitStack.pop()!;
          poppedScopes.push(handler);
          if (ctx.exceptionHandlerStack.length > ctx.functionScopeExitBaseDepth + index) {
            poppedHandlers.push(ctx.exceptionHandlerStack.pop()!);
          }
          restoreCurrentJmpBufForExit(ctx, handler.oldJmpBufLabel);
          const body = handler.finallyBody;
          if (body !== undefined) {
            for (const inner of body) prevEmitStatement(inner);
          }
        }
      } finally {
        for (let index = poppedHandlers.length - 1; index >= 0; index--) {
          ctx.exceptionHandlerStack.push(poppedHandlers[index]!);
        }
        for (let index = poppedScopes.length - 1; index >= 0; index--) {
          ctx.scopeExitStack.push(poppedScopes[index]!);
        }
      }
      loadSlot(ctx, retReg, savedSlot);
      ctx.asm.jump(epilogueLabel);
      return;
    }

    prevEmitStatement(stmt);
  }

  ctx.emitStatement = emitFnStatement;
  try {
    const prologue = fn.restIndex !== undefined ? restParameterPrologue(fn, fn.restIndex, argRegLimit) : [];
    for (const s of [...prologue, ...fn.body]) emitFnStatement(s);
  } finally {
    ctx.scope = prevScope;
    ctx.symtab = prevSymtab;
    ctx.activeFrame = prevActiveFrame;
    ctx.emitStatement = prevEmitStatement;
    ctx.currentFunctionName = prevFunctionName;
    ctx.rawLaneActive = prevRawLaneActive;
    ctx.functionScopeExitBaseDepth = prevScopeExitBaseDepth;
    ctx.f64SlotOffsets = prevF64SlotOffsets;
    ctx.absentList = prevAbsentList;
  }

  // Only fallthrough reaches this assignment. Explicit returns jump directly
  // to the epilogue with their already evaluated Value.
  ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
  ctx.asm.emitLabel(epilogueLabel);
  ctx.asm.leaveFrame();
  ctx.asm.ret();
  emitAbsentListExit(ctx, absentList);
}
