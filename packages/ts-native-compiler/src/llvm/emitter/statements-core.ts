/**
 * Core statement emission: declarations, expression statements, conditionals and loop control.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { numberProofEnabled } from "./f64-abi.ts";
import type { IRNode, TopLevelStmt } from "../../ir/nodes.ts";
import type { EmitterContext } from "./context.ts";
import { byteLen } from "./runtime-values.ts";
import { allocFrameSlot, allocVarSlot, storeSlot } from "./slots.ts";
import { emitTruthyFlag } from "./value-tags.ts";
import { emitTryExitsForJumpOut } from "./statements-exceptions.ts";
import {
  clearRuntimeValueHints,
  registerArrayLiteralHint,
  registerObjectShapeHint,
  rememberEnvironmentPropertyHint,
} from "./runtime-core.ts";

/** Whether something gives the variable being declared another value, in this function or, for one of the top level, in any. */
function isReassigned(ctx: EmitterContext, name: string): boolean {
  const names = ctx.currentFunctionName === null ? ctx.reassigned.topLevel : ctx.reassigned.byFunction.get(ctx.currentFunctionName);
  return names === undefined || names.has(name);
}
function forgetSlot(ctx: EmitterContext, slot: string): void {
  ctx.functionValueReturnTypesBySlot.delete(slot);
  ctx.varStringData.delete(slot);
  ctx.varStringKnownLength.delete(slot);
  ctx.varStringFromPtrBySlot.delete(slot);
  clearRuntimeValueHints(ctx, slot);
}

export function emitCoreStatement(ctx: EmitterContext, stmt: TopLevelStmt): boolean {
  if (stmt.kind === "decl") {
    const slot = ctx.activeFrame ? allocFrameSlot(ctx) : allocVarSlot(ctx, stmt.name);
    ctx.scope.set(stmt.name, slot);
    const init = stmt.initializer;
    const inferred = ctx.inferVarType(init);
    const numeric = inferred === "number" || inferred === "fractional-number";
    if (!ctx.rawLaneActive && isReassigned(ctx, stmt.name)) {
      // Nothing the initializer shows is true of what comes after it: only what the checker declares.
      ctx.varTypes.set(slot, stmt.numberTyped === true ? (numeric ? inferred : numberProofEnabled(ctx.asm.wordSize) ? "number" : "unknown")
        : stmt.stringTyped === true ? "string" : "unknown");
      forgetSlot(ctx, slot);
      const result = ctx.emitExpr(init, ctx.symtab);
      storeSlot(ctx, slot, result);
      ctx.asm.releaseTemp(result);
      return true;
    }
    // Prova do checker (tipo declarado `number`): vale quando a inferencia pelo inicializador nao chegou la.
    ctx.varTypes.set(slot, stmt.numberTyped === true && !numeric && numberProofEnabled(ctx.asm.wordSize) ? "number" : inferred);
    if (init.kind === "Identifier" && ctx.functionReturnTypes.has(init.name)) {
      ctx.functionValueReturnTypesBySlot.set(
        slot,
        ctx.functionReturnTypes.get(init.name)!,
      );
    } else if (
      init.kind === "Closure" &&
      ctx.functionReturnTypes.has(init.functionName)
    ) {
      ctx.functionValueReturnTypesBySlot.set(
        slot,
        ctx.functionReturnTypes.get(init.functionName)!,
      );
    } else {
      ctx.functionValueReturnTypesBySlot.delete(slot);
    }
    if (init.kind === "StringLiteral") {
      const s = `"${init.value}" `;
      const label = ctx.asm.addData(s);
      ctx.varStringData.set(slot, { label, len: byteLen(s) });
      ctx.varStringKnownLength.set(slot, init.value.length);
    } else if (init.kind === "Identifier") {
      const srcSlot = ctx.scope.get(init.name);
      if (srcSlot) {
        const srcLen = ctx.varStringKnownLength.get(srcSlot);
        if (typeof srcLen === "number") {
          ctx.varStringKnownLength.set(slot, srcLen);
        }
        const srcShapeHint = ctx.shapeHintBySlot.get(srcSlot);
        if (srcShapeHint) {
          ctx.shapeHintBySlot.set(slot, srcShapeHint);
        }
        const srcArrayHint = ctx.arrayLiteralHintBySlot.get(srcSlot);
        if (srcArrayHint) {
          ctx.arrayLiteralHintBySlot.set(slot, srcArrayHint);
        }
      }
    }
    if (init.kind === "ObjectLiteral") {
      registerObjectShapeHint(ctx, slot, init);
    }
    if (init.kind === "ArrayLiteral") {
      registerArrayLiteralHint(ctx, slot, init);
    }
    // `const OutgoingMessage = http.OutgoingMessage`: the alias keeps the hint
    // of the identifier the known object's property holds (a class, so `new`
    // resolves statically).
    if (init.kind === "MemberAccess" && !init.computed && init.object.kind === "Identifier") {
      const holderSlot = ctx.scope.get(init.object.name);
      const holder = holderSlot ? ctx.shapeHintBySlot.get(holderSlot) : undefined;
      const value = holder?.properties.find((property) => property.key === init.property)?.value;
      if (value && value.kind === "Identifier") {
        const targetSlot = ctx.scope.get(value.name);
        const targetHint = targetSlot ? ctx.shapeHintBySlot.get(targetSlot) : undefined;
        if (targetHint) ctx.shapeHintBySlot.set(slot, targetHint);
      }
    }
    const result = ctx.emitExpr(init, ctx.symtab);
    storeSlot(ctx, slot, result);
    ctx.asm.releaseTemp(result);
    // Stored raw by a raw-lane top level, so the literal is exactly the word read back.
    if (ctx.rawLaneActive && init.kind === "Literal" && ctx.rawConstantCandidates.has(stmt)) {
      ctx.rawConstantBySlot.set(slot, init.value);
    }
    return true;
  }

  if (stmt.kind === "if") {
    if (ctx.rawLaneActive) {
      // Raw lane: a comparison branches straight to the else side.
      const id = ctx.ifLabelCounter++;
      const elseLabel = `.L_if_else_${id}`;
      const endLabel = `.L_if_end_${id}`;
      if (ctx.emitRawBranchUnless(stmt.condition, ctx.symtab, elseLabel)) {
        ctx.scope.push();
        for (const s of stmt.then) ctx.emitStatement(s);
        ctx.scope.pop();
        ctx.asm.jump(endLabel);
        ctx.asm.emitLabel(elseLabel);
        if (stmt.else && stmt.else.length > 0) {
          ctx.scope.push();
          for (const s of stmt.else) ctx.emitStatement(s);
          ctx.scope.pop();
        }
        ctx.asm.emitLabel(endLabel);
        return true;
      }
    }
    const id = ctx.ifLabelCounter++;
    const thenLabel = `.L_if_then_${id}`;
    const endLabel = `.L_if_end_${id}`;
    ctx.emitBranch(stmt.condition, ctx.symtab, thenLabel, true);
    if (stmt.else && stmt.else.length > 0) {
      ctx.scope.push();
      for (const s of stmt.else) ctx.emitStatement(s);
      ctx.scope.pop();
    }
    ctx.asm.jump(endLabel);
    ctx.asm.emitLabel(thenLabel);
    ctx.scope.push();
    for (const s of stmt.then) ctx.emitStatement(s);
    ctx.scope.pop();
    ctx.asm.emitLabel(endLabel);
    return true;
  }

  if (stmt.kind === "break") {
    const target = stmt.label
      ? ctx.breakTargets.findLast((t) => t.label === stmt.label)
      : ctx.breakTargets[ctx.breakTargets.length - 1];
    if (!target) {
      throw new Error(
        stmt.label
          ? `break target "${stmt.label}" not found`
          : "break used outside switch or loop",
      );
    }
    // A nonlocal jump exits try/catch frames from inside out, including their
    // finally bodies, before transferring control to the loop/switch target.
    emitTryExitsForJumpOut(ctx, target.handlerDepth);
    ctx.asm.jump(target.endLabel);
    return true;
  }

  if (stmt.kind === "continue") {
    const target = stmt.label
      ? ctx.continueTargets.find((t) => t.label === stmt.label)
      : ctx.continueTargets[ctx.continueTargets.length - 1];
    if (!target) {
      throw new Error(
        stmt.label
          ? `continue target "${stmt.label}" not found`
          : "continue used outside loop",
      );
    }
    emitTryExitsForJumpOut(ctx, target.handlerDepth);
    ctx.asm.jump(target.continueLabel);
    return true;
  }

  if (stmt.kind === "expr") {
    // Nobody reads the old value of a postfix statement.
    const n: IRNode = stmt.ir.kind === "PostfixIncDec" && stmt.ir.target.kind === "Identifier" ? { ...stmt.ir, kind: "PrefixIncDec" } : stmt.ir;
    if (
      n.kind === "Assignment" &&
      n.target.kind === "Identifier" &&
      n.op === "assign"
    ) {
      const slot = ctx.scope.get(n.target.name);
      if (slot && !ctx.rawLaneActive) {
        const type = ctx.varTypes.get(slot);
        if (type === "number" && ctx.inferVarType(n.value) === "fractional-number") ctx.varTypes.set(slot, "fractional-number");
        else if (type !== "number" && type !== "fractional-number" && type !== "string") ctx.varTypes.set(slot, "unknown");
        forgetSlot(ctx, slot);
      } else if (slot) {
        ctx.varTypes.set(slot, ctx.inferVarType(n.value));
        if (
          n.value.kind === "Identifier" &&
          ctx.functionReturnTypes.has(n.value.name)
        ) {
          ctx.functionValueReturnTypesBySlot.set(
            slot,
            ctx.functionReturnTypes.get(n.value.name)!,
          );
        } else if (
          n.value.kind === "Closure" &&
          ctx.functionReturnTypes.has(n.value.functionName)
        ) {
          ctx.functionValueReturnTypesBySlot.set(
            slot,
            ctx.functionReturnTypes.get(n.value.functionName)!,
          );
        } else {
          ctx.functionValueReturnTypesBySlot.delete(slot);
        }
        let keepLiteralHints = false;
        if (n.value.kind === "ObjectLiteral") {
          registerObjectShapeHint(ctx, slot, n.value);
          keepLiteralHints = true;
        }
        if (n.value.kind === "ArrayLiteral") {
          registerArrayLiteralHint(ctx, slot, n.value);
          keepLiteralHints = true;
        }
        if (n.value.kind === "StringLiteral") {
          const s = `"${n.value.value}" `;
          const label = ctx.asm.addData(s);
          ctx.varStringData.set(slot, { label, len: byteLen(s) });
          ctx.varStringKnownLength.set(slot, n.value.value.length);
        } else if (n.value.kind === "Identifier") {
          const srcSlot = ctx.scope.get(n.value.name);
          if (srcSlot) {
            const srcLen = ctx.varStringKnownLength.get(srcSlot);
            if (typeof srcLen === "number") {
              ctx.varStringKnownLength.set(slot, srcLen);
            } else {
              ctx.varStringKnownLength.delete(slot);
            }
            const srcShapeHint = ctx.shapeHintBySlot.get(srcSlot);
            if (srcShapeHint) {
              ctx.shapeHintBySlot.set(slot, srcShapeHint);
            } else {
              ctx.shapeHintBySlot.delete(slot);
            }
            const srcArrayHint = ctx.arrayLiteralHintBySlot.get(srcSlot);
            if (srcArrayHint) {
              ctx.arrayLiteralHintBySlot.set(slot, srcArrayHint);
            } else {
              ctx.arrayLiteralHintBySlot.delete(slot);
            }
          }
        } else if (!keepLiteralHints) {
          ctx.varStringData.delete(slot);
          ctx.varStringKnownLength.delete(slot);
          ctx.varStringFromPtrBySlot.delete(slot);
          clearRuntimeValueHints(ctx, slot);
        }
      }
    }
    ctx.discardedExpr = n;
    ctx.emitExpr(n, ctx.scope);
    ctx.discardedExpr = null;
    if (n.kind === "Assignment" && n.op === "assign") rememberEnvironmentPropertyHint(ctx, n.target, n.value, ctx.scope);
    return true;
  }

  return false;
}
