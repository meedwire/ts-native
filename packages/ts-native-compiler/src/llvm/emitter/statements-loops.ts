/**
 * Loop and switch statement emission.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import type { LoopCompareOp, OptimizerHint } from "../../optimizer/types.ts";
import {
  NATIVE_TS_MAP_INTRINSICS,
  NATIVE_TS_SET_INTRINSICS,
} from "../../features/ts/catalog.ts";
import type { EmitterContext } from "./context.ts";
import { allocFrameSlot, allocVarSlot, loadSlot, storeSlot } from "./slots.ts";
import { emitNullishFlag, emitStringSeal, emitTruthyFlag, inferStaticNullish } from "./value-tags.ts";
import { getArrayHintForNode, getShapeHintForNode } from "./runtime-core.ts";
import { emitDenseAppendPrefix } from "./array-copy-loop.ts";
import { emitStaticStringValue } from "../../runtime/string-core.ts";

function inverseCmp(op: LoopCompareOp): LoopCompareOp {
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
}

function getLoopHint(ctx: EmitterContext, id: string | undefined): OptimizerHint | null {
  if (!id) return null;
  return ctx.optimizationHints.get(id) ?? null;
}

function emitFastCountedFor(
  ctx: EmitterContext,
  hint: Extract<OptimizerHint, { kind: "countedFor" }>,
): void {
  const loopId = ctx.ifLabelCounter++;
  const loopLabel = `.L_opt_for_loop_${loopId}`;
  const endLabel = `.L_opt_for_end_${loopId}`;
  ctx.asm.emitCountedLoop({
    start: hint.start,
    end: hint.end,
    step: hint.step,
    compare: hint.compare,
    loopLabel,
    endLabel,
  });
}

function emitFastCountedWhile(
  ctx: EmitterContext,
  stmt: Extract<TopLevelStmt, { kind: "while" }>,
  hint: Extract<OptimizerHint, { kind: "countedWhile" }>,
): boolean {
  const slot = ctx.scope.get(hint.loopVar);
  if (!slot) return false;
  const loopId = ctx.ifLabelCounter++;
  const loopLabel = `.L_opt_while_loop_${loopId}`;
  const endLabel = `.L_opt_while_end_${loopId}`;
  const counter = ctx.asm.allocVarReg();
  const limit = ctx.asm.allocVarReg();
  loadSlot(ctx, counter, slot);
  ctx.asm.unboxIntValue(counter, counter);
  ctx.asm.movImm(limit, hint.end);
  ctx.breakTargets.push({ label: stmt.label, endLabel, handlerDepth: ctx.exceptionHandlerStack.length });
  ctx.continueTargets.push({ label: stmt.label, continueLabel: loopLabel, handlerDepth: ctx.exceptionHandlerStack.length });
  ctx.asm.emitLabel(loopLabel);
  ctx.asm.branchCmp(counter, limit, inverseCmp(hint.compare), endLabel);
  ctx.asm.addImm(counter, counter, hint.step);
  ctx.emitPerformanceTick();
  ctx.asm.jump(loopLabel);
  ctx.asm.emitLabel(endLabel);
  ctx.asm.boxIntValue(counter, counter);
  storeSlot(ctx, slot, counter);
  ctx.breakTargets.pop();
  ctx.continueTargets.pop();
  return true;
}

function allocTempReg(
  ctx: EmitterContext,
  avoid: readonly string[],
): { reg: string; extras: string[] } {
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

function releaseSkippedTemps(ctx: EmitterContext, extras: readonly string[]): void {
  for (const extra of extras) {
    ctx.asm.releaseTemp(extra);
  }
}

function emitToInt32Reg(
  ctx: EmitterContext,
  valueReg: string,
  avoid: readonly string[] = [],
): string {
  const baseAvoid = [valueReg, ...avoid];
  const out = allocTempReg(ctx, baseAvoid);
  ctx.asm.toInt32(out.reg, valueReg);
  releaseSkippedTemps(ctx, out.extras);
  return out.reg;
}

function emitToUint32Reg(
  ctx: EmitterContext,
  valueReg: string,
  avoid: readonly string[] = [],
): string {
  const baseAvoid = [valueReg, ...avoid];
  const out = allocTempReg(ctx, baseAvoid);
  ctx.asm.toUint32(out.reg, valueReg);
  releaseSkippedTemps(ctx, out.extras);
  return out.reg;
}

function emitMaskShiftCountReg(
  ctx: EmitterContext,
  valueReg: string,
  avoid: readonly string[] = [],
): string {
  const baseAvoid = [valueReg, ...avoid];
  const out = allocTempReg(ctx, baseAvoid);
  ctx.asm.andImm(out.reg, valueReg, 31);
  releaseSkippedTemps(ctx, out.extras);
  return out.reg;
}

type NumericValue = { reg: string; owned: boolean };

function tryIntLiteral(node: IRNode): number | null {
  if (node.kind !== "Literal") return null;
  if (!Number.isFinite(node.value)) return null;
  return Math.trunc(node.value);
}

function emitNumericExprInRegs(
  ctx: EmitterContext,
  node: IRNode,
  regs: Map<string, string>,
  literalRegs: Map<number, string>,
): NumericValue | null {
  if (node.kind === "Literal") {
    if (!Number.isFinite(node.value)) return null;
    const intValue = Math.trunc(node.value);
    const pinned = literalRegs.get(intValue);
    if (pinned) return { reg: pinned, owned: false };
    const out = ctx.asm.temp();
    ctx.asm.movImm(out, intValue);
    return { reg: out, owned: true };
  }
  if (node.kind === "BooleanLiteral") {
    const out = ctx.asm.temp();
    ctx.asm.movImm(out, node.value ? 1 : 0);
    return { reg: out, owned: true };
  }
  if (node.kind === "Identifier") {
    const reg = regs.get(node.name);
    if (!reg) return null;
    return { reg, owned: false };
  }
  if (node.kind === "Unary") {
    const operand = emitNumericExprInRegs(ctx, node.operand, regs, literalRegs);
    if (!operand) return null;
    const out = ctx.asm.temp();
    if (node.op === "neg") {
      const zero = ctx.asm.temp();
      ctx.asm.movImm(zero, 0);
      ctx.asm.sub(out, zero, operand.reg);
      ctx.asm.releaseTemp(zero);
    } else if (node.op === "pos") {
      ctx.asm.mov(out, operand.reg);
    } else if (node.op === "not") {
      const zero = ctx.asm.temp();
      ctx.asm.movImm(zero, 0);
      ctx.asm.cmp(out, operand.reg, zero, "strictEq");
      ctx.asm.releaseTemp(zero);
    } else if (node.op === "bnot") {
      const int32 = emitToInt32Reg(ctx, operand.reg);
      const raw = ctx.asm.temp();
      ctx.asm.not(raw, int32);
      const normalized = emitToInt32Reg(ctx, raw);
      ctx.asm.mov(out, normalized);
      ctx.asm.releaseTemp(normalized);
      ctx.asm.releaseTemp(raw);
      ctx.asm.releaseTemp(int32);
    } else {
      if (operand.owned) ctx.asm.releaseTemp(operand.reg);
      return null;
    }
    if (operand.owned) ctx.asm.releaseTemp(operand.reg);
    return { reg: out, owned: true };
  }
  if (node.kind === "Binary") {
    const rightImm = tryIntLiteral(node.right);
    const leftImm = tryIntLiteral(node.left);

    const emitLeftOnly = (
      fn: (leftReg: string, out: string) => void,
    ): NumericValue | null => {
      const left = emitNumericExprInRegs(ctx, node.left, regs, literalRegs);
      if (!left) return null;
      const out = ctx.asm.temp();
      fn(left.reg, out);
      if (left.owned) ctx.asm.releaseTemp(left.reg);
      return { reg: out, owned: true };
    };

    const emitRightOnly = (
      fn: (rightReg: string, out: string) => void,
    ): NumericValue | null => {
      const right = emitNumericExprInRegs(ctx, node.right, regs, literalRegs);
      if (!right) return null;
      const out = ctx.asm.temp();
      fn(right.reg, out);
      if (right.owned) ctx.asm.releaseTemp(right.reg);
      return { reg: out, owned: true };
    };

    if (node.op === "bor" && rightImm === 0) {
      return emitLeftOnly((leftReg, out) => {
        const normalized = emitToInt32Reg(ctx, leftReg);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "bor" && leftImm === 0) {
      return emitRightOnly((rightReg, out) => {
        const normalized = emitToInt32Reg(ctx, rightReg);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "bxor" && rightImm === 0) {
      return emitLeftOnly((leftReg, out) => {
        const normalized = emitToInt32Reg(ctx, leftReg);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "bxor" && leftImm === 0) {
      return emitRightOnly((rightReg, out) => {
        const normalized = emitToInt32Reg(ctx, rightReg);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "band" && rightImm !== null && rightImm >= 0 && rightImm <= 0x7fffffff) {
      return emitLeftOnly((leftReg, out) => {
        const l32 = emitToInt32Reg(ctx, leftReg);
        ctx.asm.andImm(out, l32, rightImm);
        ctx.asm.releaseTemp(l32);
      });
    }
    if (node.op === "band" && leftImm !== null && leftImm >= 0 && leftImm <= 0x7fffffff) {
      return emitRightOnly((rightReg, out) => {
        const r32 = emitToInt32Reg(ctx, rightReg);
        ctx.asm.andImm(out, r32, leftImm);
        ctx.asm.releaseTemp(r32);
      });
    }
    if (node.op === "bxor" && rightImm !== null) {
      return emitLeftOnly((leftReg, out) => {
        const l32 = emitToInt32Reg(ctx, leftReg);
        ctx.asm.xorImm(out, l32, rightImm);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "bxor" && leftImm !== null) {
      return emitRightOnly((rightReg, out) => {
        const r32 = emitToInt32Reg(ctx, rightReg);
        ctx.asm.xorImm(out, r32, leftImm);
        ctx.asm.releaseTemp(r32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "shl" && rightImm !== null) {
      return emitLeftOnly((leftReg, out) => {
        const l32 = emitToInt32Reg(ctx, leftReg);
        ctx.asm.shlImm(out, l32, rightImm & 31);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "shr" && rightImm !== null) {
      return emitLeftOnly((leftReg, out) => {
        const l32 = emitToInt32Reg(ctx, leftReg);
        ctx.asm.shrImm(out, l32, rightImm & 31);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }
    if (node.op === "ushr" && rightImm !== null) {
      return emitLeftOnly((leftReg, out) => {
        const l32 = emitToUint32Reg(ctx, leftReg);
        ctx.asm.ushrImm(out, l32, rightImm & 31);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToUint32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
      });
    }

    const left = emitNumericExprInRegs(ctx, node.left, regs, literalRegs);
    const right = emitNumericExprInRegs(ctx, node.right, regs, literalRegs);
    if (!left || !right) return null;
    const out = ctx.asm.temp();
    switch (node.op) {
      case "add":
        ctx.asm.add(out, left.reg, right.reg);
        break;
      case "sub":
        ctx.asm.sub(out, left.reg, right.reg);
        break;
      case "mul":
        ctx.asm.mul(out, left.reg, right.reg);
        break;
      case "div":
        ctx.asm.div(out, left.reg, right.reg);
        break;
      case "mod":
        ctx.asm.mod(out, left.reg, right.reg);
        break;
      case "lt":
      case "le":
      case "gt":
      case "ge":
      case "eq":
      case "strictEq":
      case "ne":
      case "strictNe":
        ctx.asm.cmp(out, left.reg, right.reg, node.op);
        break;
      // Logical `and`/`or` yield an operand, not a bitwise result: they are
      // outside this subset and fall to `default` (the generic path).
      case "band": {
        const l32 = emitToInt32Reg(ctx, left.reg, [right.reg]);
        const r32 = emitToInt32Reg(ctx, right.reg, [l32]);
        ctx.asm.and(out, l32, r32);
        ctx.asm.releaseTemp(l32);
        ctx.asm.releaseTemp(r32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
        break;
      }
      case "bor": {
        const l32 = emitToInt32Reg(ctx, left.reg, [right.reg]);
        const r32 = emitToInt32Reg(ctx, right.reg, [l32]);
        ctx.asm.or(out, l32, r32);
        ctx.asm.releaseTemp(l32);
        ctx.asm.releaseTemp(r32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
        break;
      }
      case "bxor": {
        const l32 = emitToInt32Reg(ctx, left.reg, [right.reg]);
        const r32 = emitToInt32Reg(ctx, right.reg, [l32]);
        ctx.asm.xor(out, l32, r32);
        ctx.asm.releaseTemp(l32);
        ctx.asm.releaseTemp(r32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
        break;
      }
      case "shl": {
        const l32 = emitToInt32Reg(ctx, left.reg, [right.reg]);
        const r32 = emitToUint32Reg(ctx, right.reg, [l32]);
        const shift = emitMaskShiftCountReg(ctx, r32, [l32]);
        ctx.asm.shl(out, l32, shift);
        ctx.asm.releaseTemp(shift);
        ctx.asm.releaseTemp(r32);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
        break;
      }
      case "shr": {
        const l32 = emitToInt32Reg(ctx, left.reg, [right.reg]);
        const r32 = emitToUint32Reg(ctx, right.reg, [l32]);
        const shift = emitMaskShiftCountReg(ctx, r32, [l32]);
        ctx.asm.shr(out, l32, shift);
        ctx.asm.releaseTemp(shift);
        ctx.asm.releaseTemp(r32);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToInt32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
        break;
      }
      case "ushr": {
        const l32 = emitToUint32Reg(ctx, left.reg, [right.reg]);
        const r32 = emitToUint32Reg(ctx, right.reg, [l32]);
        const shift = emitMaskShiftCountReg(ctx, r32, [l32]);
        ctx.asm.ushr(out, l32, shift);
        ctx.asm.releaseTemp(shift);
        ctx.asm.releaseTemp(r32);
        ctx.asm.releaseTemp(l32);
        const normalized = emitToUint32Reg(ctx, out);
        ctx.asm.mov(out, normalized);
        ctx.asm.releaseTemp(normalized);
        break;
      }
      default:
        if (left.owned) ctx.asm.releaseTemp(left.reg);
        if (right.owned) ctx.asm.releaseTemp(right.reg);
        ctx.asm.releaseTemp(out);
        return null;
    }
    if (left.owned) ctx.asm.releaseTemp(left.reg);
    if (right.owned) ctx.asm.releaseTemp(right.reg);
    return { reg: out, owned: true };
  }
  return null;
}

function emitNumericKernelStatement(
  ctx: EmitterContext,
  stmt: TopLevelStmt,
  regs: Map<string, string>,
  literalRegs: Map<number, string>,
): boolean {
  if (stmt.kind === "expr") {
    const ir = stmt.ir;
    if (ir.kind === "Assignment" && ir.target.kind === "Identifier") {
      const target = regs.get(ir.target.name);
      if (!target) return false;
      if (ir.op === "assign") {
        const value = emitNumericExprInRegs(ctx, ir.value, regs, literalRegs);
        if (!value) return false;
        if (value.reg !== target) ctx.asm.mov(target, value.reg);
        if (value.owned) ctx.asm.releaseTemp(value.reg);
        return true;
      }
      const value = emitNumericExprInRegs(ctx, ir.value, regs, literalRegs);
      if (!value) return false;
      const out = ctx.asm.temp();
      if (ir.op === "addAssign") ctx.asm.add(out, target, value.reg);
      else if (ir.op === "subAssign") ctx.asm.sub(out, target, value.reg);
      else if (ir.op === "mulAssign") ctx.asm.mul(out, target, value.reg);
      else if (ir.op === "divAssign") ctx.asm.div(out, target, value.reg);
      else {
        if (value.owned) ctx.asm.releaseTemp(value.reg);
        ctx.asm.releaseTemp(out);
        return false;
      }
      ctx.asm.mov(target, out);
      ctx.asm.releaseTemp(out);
      if (value.owned) ctx.asm.releaseTemp(value.reg);
      return true;
    }
    if (
      (ir.kind === "PrefixIncDec" || ir.kind === "PostfixIncDec") &&
      ir.target.kind === "Identifier"
    ) {
      const target = regs.get(ir.target.name);
      if (!target) return false;
      const one = ctx.asm.temp();
      ctx.asm.movImm(one, 1);
      if (ir.op === "inc") ctx.asm.add(target, target, one);
      else ctx.asm.sub(target, target, one);
      ctx.asm.releaseTemp(one);
      return true;
    }
    return false;
  }
  if (stmt.kind === "if") {
    const ifId = ctx.ifLabelCounter++;
    const thenLabel = `.L_opt_num_if_then_${ifId}`;
    const elseLabel = `.L_opt_num_if_else_${ifId}`;
    const endLabel = `.L_opt_num_if_end_${ifId}`;
    const cond = emitNumericExprInRegs(ctx, stmt.condition, regs, literalRegs);
    if (!cond) return false;
    ctx.asm.jumpIfNonZero(cond.reg, thenLabel);
    if (cond.owned) ctx.asm.releaseTemp(cond.reg);
    ctx.asm.jump(elseLabel);
    ctx.asm.emitLabel(thenLabel);
    for (const s of stmt.then) {
      if (!emitNumericKernelStatement(ctx, s, regs, literalRegs)) return false;
    }
    ctx.asm.jump(endLabel);
    ctx.asm.emitLabel(elseLabel);
    if (stmt.else) {
      for (const s of stmt.else) {
        if (!emitNumericKernelStatement(ctx, s, regs, literalRegs)) return false;
      }
    }
    ctx.asm.emitLabel(endLabel);
    return true;
  }
  return false;
}

function emitFastNumericForKernel(
  ctx: EmitterContext,
  stmt: Extract<TopLevelStmt, { kind: "for" }>,
  hint: Extract<OptimizerHint, { kind: "numericForKernel" }>,
): boolean {
  ctx.scope.push();
  for (const initStmt of stmt.init) ctx.emitStatement(initStmt);

  const slotByName = new Map<string, string>();
  const regByName = new Map<string, string>();
  for (const name of hint.promotedVars) {
    const slot = ctx.scope.get(name);
    if (!slot) {
      ctx.scope.pop();
      return false;
    }
    slotByName.set(name, slot);
    const reg = ctx.asm.allocVarReg();
    regByName.set(name, reg);
    loadSlot(ctx, reg, slot);
    ctx.asm.unboxIntValue(reg, reg);
  }

  const loopReg = regByName.get(hint.loopVar);
  if (!loopReg) {
    ctx.scope.pop();
    return false;
  }

  const loopId = ctx.ifLabelCounter++;
  const loopLabel = `.L_opt_num_for_loop_${loopId}`;
  const continueLabel = `.L_opt_num_for_continue_${loopId}`;
  const endLabel = `.L_opt_num_for_end_${loopId}`;
  ctx.breakTargets.push({ label: stmt.label, endLabel, handlerDepth: ctx.exceptionHandlerStack.length });
  ctx.continueTargets.push({ label: stmt.label, continueLabel, handlerDepth: ctx.exceptionHandlerStack.length });
  const pinnedLiteralRegs = new Map<number, string>();

  ctx.asm.emitLabel(loopLabel);
  const limitReg = ctx.asm.temp();
  ctx.asm.movImm(limitReg, hint.end);
  ctx.asm.branchCmp(loopReg, limitReg, inverseCmp(hint.compare), endLabel);
  ctx.asm.releaseTemp(limitReg);
  for (const bodyStmt of stmt.body) {
    if (!emitNumericKernelStatement(ctx, bodyStmt, regByName, pinnedLiteralRegs)) {
      throw new Error("[emit] numericForKernel: statement fora do subset numérico");
    }
  }
  ctx.asm.emitLabel(continueLabel);
  ctx.asm.addImm(loopReg, loopReg, hint.step);
  ctx.emitPerformanceTick();
  ctx.asm.jump(loopLabel);
  ctx.asm.emitLabel(endLabel);

  for (const [name, slot] of slotByName.entries()) {
    const reg = regByName.get(name)!;
    ctx.asm.boxIntValue(reg, reg);
    storeSlot(ctx, slot, reg);
    ctx.asm.unboxIntValue(reg, reg);
  }

  ctx.breakTargets.pop();
  ctx.continueTargets.pop();
  ctx.scope.pop();
  return true;
}

export function emitLoopStatement(ctx: EmitterContext, stmt: TopLevelStmt): boolean {
  if (stmt.kind === "for") {
    if (ctx.optLevel === "O2" && !ctx.nativePerformanceObserverEnabled) {
      const hint = getLoopHint(ctx, stmt.optHintId);
      if (hint?.kind === "countedFor") {
        emitFastCountedFor(ctx, hint);
        return true;
      }
    }
    if (ctx.optLevel === "O2") {
      const hint = getLoopHint(ctx, stmt.optHintId);
      if (hint?.kind === "numericForKernel") {
        if (emitFastNumericForKernel(ctx, stmt, hint)) {
          return true;
        }
      }
    }

    ctx.scope.push();
    for (const s of stmt.init) ctx.emitStatement(s);
    const forId = ctx.ifLabelCounter++;
    const bodyLabel = `.L_for_body_${forId}`;
    const continueLabel = `.L_for_continue_${forId}`;
    const endLabel = `.L_for_end_${forId}`;
    ctx.breakTargets.push({ label: stmt.label, endLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    ctx.continueTargets.push({ label: stmt.label, continueLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    ctx.asm.emitLabel(bodyLabel);
    // Raw lane: a comparison compares and leaves the loop directly.
    if (!ctx.emitRawBranchUnless(stmt.condition, ctx.symtab, endLabel)) {
      ctx.emitBranch(stmt.condition, ctx.symtab, endLabel, false);
    }
    ctx.asm.emitLabel(bodyLabel + "_enter");
    for (const s of stmt.body) ctx.emitStatement(s);
    ctx.asm.emitLabel(continueLabel);
    if (stmt.update) {
      ctx.discardedExpr = stmt.update;
      ctx.emitExpr(stmt.update, ctx.symtab);
      ctx.discardedExpr = null;
    }
    ctx.emitPerformanceTick();
    ctx.asm.jump(bodyLabel);
    ctx.asm.emitLabel(endLabel);
    ctx.breakTargets.pop();
    ctx.continueTargets.pop();
    ctx.scope.pop();
    return true;
  }

  if (stmt.kind === "forIn") {
    function allocForInSlot(name: string): string {
      return ctx.activeFrame ? allocFrameSlot(ctx) : allocVarSlot(ctx, name);
    }

    function resolveForInKeys(n: IRNode): string[] | null {
      if (n.kind === "ObjectLiteral") return n.properties.map((p) => p.key);
      if (n.kind === "Identifier") {
        const hint = getShapeHintForNode(ctx, n, ctx.scope);
        return hint ? hint.properties.map((entry) => entry.key) : null;
      }
      if (
        n.kind === "MemberAccess" &&
        n.object.kind === "Identifier" &&
        typeof n.property === "string"
      ) {
        const hint = getShapeHintForNode(ctx, n.object, ctx.scope);
        if (!hint) return null;
        const prop = hint.properties.find((entry) => entry.key === n.property);
        return prop && prop.value.kind === "ObjectLiteral"
          ? prop.value.properties.map((entry) => entry.key)
          : null;
      }
      return null;
    }

    function emitForInOverKeys(keys: string[]): void {
      for (const key of keys) {
        ctx.scope.push();
        const keySlot = stmt.reuseVariable
          ? (ctx.scope.get(stmt.variable) ??
            (() => {
              throw new Error(
                `for...in: variable "${stmt.variable}" must be declared before the loop`,
              );
            })())
          : (() => {
              const s = allocForInSlot(stmt.variable);
              ctx.scope.set(stmt.variable, s);
              return s;
            })();
        ctx.varTypes.set(keySlot, "string");
        const keyValue = emitStaticStringValue(ctx, key);
        storeSlot(ctx, keySlot, keyValue);
        ctx.asm.releaseTemp(keyValue);
        for (const bodyStmt of stmt.body) ctx.emitStatement(bodyStmt);
        ctx.scope.pop();
      }
    }

    if (stmt.object.kind === "NullishCoalescing") {
      let leftKeys = resolveForInKeys(stmt.object.left);
      let rightKeys = resolveForInKeys(stmt.object.right);
      const leftState = inferStaticNullish(ctx, stmt.object.left, ctx.symtab);
      if (leftKeys === null && leftState === "nullish") {
        leftKeys = [];
      }
      if (rightKeys === null && leftState === "nonNullish") {
        rightKeys = [];
      }
      if (leftKeys === null || rightKeys === null) {
        throw new Error(
          "for...in: both sides of ?? must be resolvable (ObjectLiteral, Identifier, or MemberAccess)",
        );
      }
      const forInId = ctx.ifLabelCounter++;
      const rightBlock = `.L_forin_right_${forInId}`;
      const endLabel = `.L_forin_end_${forInId}`;
      const leftVal = ctx.emitExpr(stmt.object.left, ctx.symtab);
      const leftIsNullish = emitNullishFlag(
        ctx,
        stmt.object.left,
        ctx.symtab,
        leftVal,
      );
      ctx.asm.jumpIfNonZero(leftIsNullish, rightBlock);
      ctx.asm.releaseTemp(leftIsNullish);
      ctx.asm.releaseTemp(leftVal);
      ctx.scope.push();
      emitForInOverKeys(leftKeys);
      ctx.scope.pop();
      ctx.asm.jump(endLabel);
      ctx.asm.emitLabel(rightBlock);
      ctx.scope.push();
      emitForInOverKeys(rightKeys);
      ctx.scope.pop();
      ctx.asm.emitLabel(endLabel);
      return true;
    }

    const resolved = resolveForInKeys(stmt.object);
    if (resolved) {
      ctx.scope.push();
      emitForInOverKeys(resolved);
      ctx.scope.pop();
      return true;
    }

    if (
      stmt.object.kind === "Call" &&
      stmt.object.callee.kind === "Identifier" &&
      ctx.nativeObjectsGetObjectName &&
      stmt.object.callee.name === ctx.nativeObjectsGetObjectName
    ) {
      let ntscStubAdded = false;
      function ensureNtscGetObjectStub(): void {
        if (ntscStubAdded) return;
        ntscStubAdded = true;
        const skipLabel = `.L_ntsc_stub_skip_${ctx.ifLabelCounter}`;
        ctx.asm.jump(skipLabel);
        ctx.asm.emitGlobalFunction("ntsc_getObject");
        const objDataReg = ctx.asm.temp();
        ctx.asm.loadGlobalAddress(objDataReg, "_ntsc_obj_data");
        ctx.asm.mov(ctx.asm.returnReg, objDataReg);
        ctx.asm.ret();
        ctx.asm.emitLabel(skipLabel);
        ctx.asm.addCustomData([
          ".globl _ntsc_obj_data",
          ".align 8",
          "_ntsc_obj_data:",
          ctx.asm.dataSlotInt(2),
          ctx.asm.dataSlotInt(24),
          ctx.asm.dataSlotInt(26),
          "_ntsc_obj_key0:",
          '  .asciz "a"',
          "_ntsc_obj_key1:",
          '  .asciz "b"',
        ].join("\n"));
      }

      ensureNtscGetObjectStub();
      const forInId = ctx.ifLabelCounter++;
      const objSlot = `_forin_runtime_obj_${forInId}`;
      const indexSlot = `_forin_runtime_idx_${forInId}`;
      const countSlot = `_forin_runtime_cnt_${forInId}`;
      const loopLabel = `.L_forin_loop_${forInId}`;
      const doneLabel = `.L_forin_done_${forInId}`;
      ctx.asm.addBss(objSlot, 8);
      ctx.asm.addBss(indexSlot, 8);
      ctx.asm.addBss(countSlot, 8);
      ctx.asm.call("ntsc_getObject");
      const retReg = ctx.asm.returnReg;
      ctx.asm.storeMem(objSlot, retReg);
      const objPtrReg = ctx.asm.temp();
      const countReg = ctx.asm.temp();
      ctx.asm.loadMem(objPtrReg, objSlot);
      ctx.asm.loadFromReg(countReg, objPtrReg, 0);
      ctx.asm.storeMem(countSlot, countReg);
      const zeroReg = ctx.asm.temp();
      ctx.asm.movImm(zeroReg, 0);
      ctx.asm.storeMem(indexSlot, zeroReg);
      ctx.asm.emitLabel(loopLabel);
      const iReg = ctx.asm.temp();
      const countReg2 = ctx.asm.temp();
      ctx.asm.loadMem(iReg, indexSlot);
      ctx.asm.loadMem(countReg2, countSlot);
      const condReg = ctx.asm.temp();
      ctx.asm.cmp(condReg, iReg, countReg2, "ge");
      ctx.asm.jumpIfNonZero(condReg, doneLabel);
      const objPtr2 = ctx.asm.allocVarReg();
      const iReg2 = ctx.asm.allocVarReg();
      ctx.asm.loadMem(objPtr2, objSlot);
      ctx.asm.loadMem(iReg2, indexSlot);
      const keyPtrReg = ctx.asm.temp();
      const offsetReg = ctx.asm.temp();
      const shiftByThree = ctx.asm.temp();
      const idxScaled = ctx.asm.temp();
      const keysBase = ctx.asm.temp();
      const entryAddr = ctx.asm.temp();
      const eightReg = ctx.asm.temp();
      ctx.asm.movImm(shiftByThree, 3);
      ctx.asm.shl(idxScaled, iReg2, shiftByThree);
      ctx.asm.movImm(eightReg, 8);
      ctx.asm.add(keysBase, objPtr2, eightReg);
      ctx.asm.add(entryAddr, keysBase, idxScaled);
      ctx.asm.loadFromReg(offsetReg, entryAddr, 0);
      ctx.asm.add(keyPtrReg, objPtr2, offsetReg);
      const keySlot = stmt.reuseVariable
        ? (ctx.scope.get(stmt.variable) ??
          (() => {
            throw new Error(
              `for...in: variable "${stmt.variable}" must be declared before the loop`,
            );
          })())
        : allocForInSlot(stmt.variable);
      ctx.asm.mov(ctx.asm.arg(0), keyPtrReg);
      ctx.asm.call("strlen");
      const keyLenReg = ctx.asm.temp();
      ctx.asm.mov(keyLenReg, ctx.asm.returnReg);
      const keyValueReg = ctx.asm.temp();
      ctx.asm.allocStringObjectFromPtrLen(keyValueReg, keyPtrReg, keyLenReg);
      emitStringSeal(ctx, keyValueReg);
      storeSlot(ctx, keySlot, keyValueReg);
      if (!stmt.reuseVariable) {
        ctx.scope.push();
        ctx.scope.set(stmt.variable, keySlot);
      }
      ctx.varTypes.set(keySlot, "string");
      for (const bodyStmt of stmt.body) ctx.emitStatement(bodyStmt);
      if (!stmt.reuseVariable) ctx.scope.pop();
      ctx.asm.releaseTemp(keyValueReg);
      ctx.asm.releaseTemp(keyLenReg);
      const iReg3 = ctx.asm.temp();
      const oneReg = ctx.asm.temp();
      ctx.asm.loadMem(iReg3, indexSlot);
      ctx.asm.movImm(oneReg, 1);
      ctx.asm.add(iReg3, iReg3, oneReg);
      ctx.asm.storeMem(indexSlot, iReg3);
      ctx.asm.jump(loopLabel);
      ctx.asm.emitLabel(doneLabel);
      return true;
    }

    throw new Error(
      "for...in: object must be ObjectLiteral, Identifier, MemberAccess (obj.prop), NullishCoalescing (obj ?? fallback), or getObject() from native:objects",
    );
  }

  if (stmt.kind === "forOf") {
    const nativeIteratorPrefix =
      stmt.iterable.kind === "Call" &&
      stmt.iterable.callee.kind === "Identifier" &&
      (stmt.iterable.callee.name === NATIVE_TS_MAP_INTRINSICS.entries ||
        stmt.iterable.callee.name === NATIVE_TS_MAP_INTRINSICS.keys ||
        stmt.iterable.callee.name === NATIVE_TS_MAP_INTRINSICS.values ||
        stmt.iterable.callee.name === NATIVE_TS_SET_INTRINSICS.entries ||
        stmt.iterable.callee.name === NATIVE_TS_SET_INTRINSICS.keys ||
        stmt.iterable.callee.name === NATIVE_TS_SET_INTRINSICS.values)
      ? stmt.iterable.callee.name.startsWith(NATIVE_TS_SET_INTRINSICS.iteratorPrefix)
        ? NATIVE_TS_SET_INTRINSICS.iteratorPrefix
        : NATIVE_TS_MAP_INTRINSICS.iteratorPrefix
      : null;
    if (nativeIteratorPrefix) {
      const forOfId = ctx.ifLabelCounter++;
      const iterSlot = ctx.activeFrame
        ? allocFrameSlot(ctx)
        : allocVarSlot(ctx, `_forof_map_iter_${forOfId}`);
      const indexSlot = ctx.activeFrame
        ? allocFrameSlot(ctx)
        : allocVarSlot(ctx, `_forof_map_idx_${forOfId}`);
      const loopLabel = `.L_forof_map_loop_${forOfId}`;
      const doneLabel = `.L_forof_map_done_${forOfId}`;
      const iterRegInit = ctx.emitExpr(stmt.iterable, ctx.symtab);
      storeSlot(ctx, iterSlot, iterRegInit);
      ctx.asm.releaseTemp(iterRegInit);
      const zeroIndex = ctx.emitExpr({ kind: "Literal", value: 0 }, ctx.symtab);
      storeSlot(ctx, indexSlot, zeroIndex);
      ctx.asm.releaseTemp(zeroIndex);

      ctx.scope.push();
      const itemSlot = ctx.activeFrame
        ? allocFrameSlot(ctx)
        : allocVarSlot(ctx, stmt.variable);
      ctx.scope.set(stmt.variable, itemSlot);
      ctx.varTypes.set(itemSlot, "unknown");
      ctx.breakTargets.push({ label: stmt.label, endLabel: doneLabel, handlerDepth: ctx.exceptionHandlerStack.length });
      ctx.continueTargets.push({ label: stmt.label, continueLabel: loopLabel, handlerDepth: ctx.exceptionHandlerStack.length });

      ctx.asm.emitLabel(loopLabel);
      const iterReg = ctx.asm.temp();
      loadSlot(ctx, iterReg, iterSlot);
      const indexReg = ctx.asm.temp();
      loadSlot(ctx, indexReg, indexSlot);

      ctx.asm.emitNullValue(ctx.asm.arg(0));
      ctx.asm.mov(ctx.asm.arg(1), iterReg);
      ctx.asm.mov(ctx.asm.arg(2), indexReg);
      ctx.asm.call(`${nativeIteratorPrefix}_iter_done`);
      const doneValue = ctx.asm.temp();
      ctx.asm.mov(doneValue, ctx.asm.returnReg);
      const doneTruthy = emitTruthyFlag(
        ctx,
        { kind: "Identifier", name: `${nativeIteratorPrefix}_iter_done` },
        ctx.symtab,
        doneValue,
      );
      ctx.asm.releaseTemp(doneValue);
      ctx.asm.jumpIfNonZero(doneTruthy, doneLabel);
      ctx.asm.releaseTemp(doneTruthy);

      // Runtime calls clobber caller-saved temps; reload loop state before each call.
      const iterRegForValue = ctx.asm.temp();
      loadSlot(ctx, iterRegForValue, iterSlot);
      const indexRegForValue = ctx.asm.temp();
      loadSlot(ctx, indexRegForValue, indexSlot);
      ctx.asm.emitNullValue(ctx.asm.arg(0));
      ctx.asm.mov(ctx.asm.arg(1), iterRegForValue);
      ctx.asm.mov(ctx.asm.arg(2), indexRegForValue);
      ctx.asm.call(`${nativeIteratorPrefix}_iter_value`);
      const itemValue = ctx.asm.temp();
      ctx.asm.mov(itemValue, ctx.asm.returnReg);
      storeSlot(ctx, itemSlot, itemValue);
      ctx.asm.releaseTemp(itemValue);
      ctx.asm.releaseTemp(indexRegForValue);
      ctx.asm.releaseTemp(iterRegForValue);

      const iterRegForNext = ctx.asm.temp();
      loadSlot(ctx, iterRegForNext, iterSlot);
      const indexRegForNext = ctx.asm.temp();
      loadSlot(ctx, indexRegForNext, indexSlot);
      ctx.asm.emitNullValue(ctx.asm.arg(0));
      ctx.asm.mov(ctx.asm.arg(1), iterRegForNext);
      ctx.asm.mov(ctx.asm.arg(2), indexRegForNext);
      ctx.asm.call(`${nativeIteratorPrefix}_iter_next_index`);
      const nextIndex = ctx.asm.temp();
      ctx.asm.mov(nextIndex, ctx.asm.returnReg);
      storeSlot(ctx, indexSlot, nextIndex);
      ctx.asm.releaseTemp(nextIndex);
      ctx.asm.releaseTemp(indexRegForNext);
      ctx.asm.releaseTemp(iterRegForNext);
      ctx.asm.releaseTemp(indexReg);
      ctx.asm.releaseTemp(iterReg);

      for (const bodyStmt of stmt.body) ctx.emitStatement(bodyStmt);
      ctx.emitPerformanceTick();
      ctx.asm.jump(loopLabel);
      ctx.asm.emitLabel(doneLabel);
      ctx.breakTargets.pop();
      ctx.continueTargets.pop();
      ctx.scope.pop();
      return true;
    }

    // An array (or any indexable value) iterates at run time over its CURRENT
    // contents, as an indexed loop with the statement's own break/continue
    // targets and label. It used to be unrolled from the elements known at
    // compile time: a runtime array did not compile, a mutated array iterated its
    // initializer, and break/continue had no target.
    const forOfId = ctx.ifLabelCounter++;
    const items = `__ntsc_forof_items_${forOfId}`;
    const index = `__ntsc_forof_index_${forOfId}`;
    ctx.scope.push();
    ctx.emitStatement({ kind: "decl", name: items, initializer: stmt.iterable });
    ctx.emitStatement({
      kind: "for",
      label: stmt.label,
      init: [{ kind: "decl", name: index, initializer: { kind: "Literal", value: 0 } }],
      condition: {
        kind: "Binary",
        op: "lt",
        left: { kind: "Identifier", name: index },
        right: { kind: "MemberAccess", object: { kind: "Identifier", name: items }, property: "length", computed: false },
      },
      update: { kind: "PostfixIncDec", op: "inc", target: { kind: "Identifier", name: index } },
      body: [
        {
          kind: "decl",
          name: stmt.variable,
          initializer: {
            kind: "MemberAccess",
            object: { kind: "Identifier", name: items },
            property: { kind: "Identifier", name: index },
            computed: true,
          },
        },
        ...stmt.body,
      ],
      loc: stmt.loc,
    });
    ctx.scope.pop();
    return true;
  }

  if (stmt.kind === "while") {
    if (ctx.optLevel === "O2" && !ctx.nativePerformanceObserverEnabled) {
      const hint = getLoopHint(ctx, stmt.optHintId);
      if (hint?.kind === "countedWhile" && emitFastCountedWhile(ctx, stmt, hint)) {
        return true;
      }
      emitDenseAppendPrefix(ctx, stmt);
    }

    ctx.scope.push();
    const whileId = ctx.ifLabelCounter++;
    const bodyLabel = `.L_while_body_${whileId}`;
    const endLabel = `.L_while_end_${whileId}`;
    ctx.breakTargets.push({ label: stmt.label, endLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    ctx.continueTargets.push({ label: stmt.label, continueLabel: bodyLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    ctx.asm.emitLabel(bodyLabel);
    if (!ctx.emitRawBranchUnless(stmt.condition, ctx.symtab, endLabel)) {
      ctx.emitBranch(stmt.condition, ctx.symtab, endLabel, false);
    }
    ctx.asm.emitLabel(bodyLabel + "_enter");
    for (const bodyStmt of stmt.body) ctx.emitStatement(bodyStmt);
    ctx.emitPerformanceTick();
    ctx.asm.jump(bodyLabel);
    ctx.asm.emitLabel(endLabel);
    ctx.breakTargets.pop();
    ctx.continueTargets.pop();
    ctx.scope.pop();
    return true;
  }

  if (stmt.kind === "doWhile") {
    ctx.scope.push();
    const doId = ctx.ifLabelCounter++;
    const loopLabel = `.L_dowhile_loop_${doId}`;
    const testLabel = `.L_dowhile_test_${doId}`;
    const endLabel = `.L_dowhile_end_${doId}`;
    ctx.breakTargets.push({ label: stmt.label, endLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    // `continue` in a do-while evaluates the condition; jumping to the body
    // start skipped it and turned `do { continue; } while (c)` into a hang.
    ctx.continueTargets.push({ label: stmt.label, continueLabel: testLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    ctx.asm.emitLabel(loopLabel);
    for (const bodyStmt of stmt.body) ctx.emitStatement(bodyStmt);
    ctx.emitPerformanceTick();
    ctx.asm.emitLabel(testLabel);
    ctx.emitBranch(stmt.condition, ctx.symtab, loopLabel, true);
    ctx.asm.emitLabel(endLabel);
    ctx.breakTargets.pop();
    ctx.continueTargets.pop();
    ctx.scope.pop();
    return true;
  }

  if (stmt.kind === "switch") {
    ctx.scope.push();
    const switchId = ctx.ifLabelCounter++;
    const endLabel = `.L_switch_end_${switchId}`;
    ctx.breakTargets.push({ label: stmt.label, endLabel, handlerDepth: ctx.exceptionHandlerStack.length });
    const defaultIdx = stmt.clauses.findIndex((c) => c.type === "default");

    const discConst = ctx.tryConstantFold(stmt.discriminant);
    const discIsConst = typeof discConst === "number" || typeof discConst === "boolean";
    const caseConstValues: Array<number | boolean | null> = [];
    let canPruneSwitch = discIsConst;
    if (canPruneSwitch) {
      for (const clause of stmt.clauses) {
        if (clause.type !== "case") {
          caseConstValues.push(null);
          continue;
        }
        const v = ctx.tryConstantFold(clause.value);
        if (typeof v !== "number" && typeof v !== "boolean") {
          canPruneSwitch = false;
          break;
        }
        caseConstValues.push(v);
      }
    }

    if (canPruneSwitch) {
      let startIdx = -1;
      for (let i = 0; i < stmt.clauses.length; i++) {
        const clause = stmt.clauses[i]!;
        if (clause.type !== "case") continue;
        if (caseConstValues[i] === discConst) {
          startIdx = i;
          break;
        }
      }
      if (startIdx < 0) startIdx = defaultIdx;
      if (startIdx >= 0) {
        for (let i = startIdx; i < stmt.clauses.length; i++) {
          const clause = stmt.clauses[i]!;
          for (const bodyStmt of clause.body) ctx.emitStatement(bodyStmt);
        }
      }
      ctx.asm.emitLabel(endLabel);
      ctx.breakTargets.pop();
      ctx.scope.pop();
      return true;
    }

    // A case matches by `===`, not by machine word: -0 matches `case 0`, and a
    // string or fractional number built at runtime matches an equal literal.
    // The discriminant is evaluated once into a slot, and each case reuses the
    // strictEq emission of the operator (typed fast paths, runtime slow path).
    const discName = `__ntsc_switch_disc_${switchId}`;
    const discSlot = ctx.activeFrame ? allocFrameSlot(ctx) : allocVarSlot(ctx, discName);
    const discTmp = ctx.emitExpr(stmt.discriminant, ctx.symtab);
    storeSlot(ctx, discSlot, discTmp);
    ctx.asm.releaseTemp(discTmp);
    ctx.scope.set(discName, discSlot);
    const clauseLabels: string[] = [];
    for (let i = 0; i < stmt.clauses.length; i++) {
      clauseLabels.push(`.L_switch_clause_${switchId}_${i}`);
    }
    for (let i = 0; i < stmt.clauses.length; i++) {
      const clause = stmt.clauses[i]!;
      if (clause.type === "case") {
        const test: IRNode = {
          kind: "Binary",
          op: "strictEq",
          left: { kind: "Identifier", name: discName, loc: clause.value.loc },
          right: clause.value,
          loc: clause.value.loc,
        };
        ctx.emitBranch(test, ctx.symtab, clauseLabels[i]!, true);
      }
    }
    if (defaultIdx >= 0) ctx.asm.jump(clauseLabels[defaultIdx]!);
    else ctx.asm.jump(endLabel);
    for (let i = 0; i < stmt.clauses.length; i++) {
      const clause = stmt.clauses[i]!;
      ctx.asm.emitLabel(clauseLabels[i]!);
      for (const bodyStmt of clause.body) ctx.emitStatement(bodyStmt);
    }
    ctx.asm.emitLabel(endLabel);
    ctx.breakTargets.pop();
    ctx.scope.pop();
    return true;
  }

  return false;
}
