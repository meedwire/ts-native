/**
 * Exception flow emission (`try` / `throw`) shared across main and function bodies.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRTryStatement, IRThrowStatement, TopLevelStmt } from "../../ir/nodes.ts";
import { RUNTIME_CORE_SYMBOLS } from "../../runtime/core-types.ts";
import type { EmitterContext, Symtab } from "./context.ts";
import { allocFrameSlot, frameSlotOffset, loadSlot, storeSlot } from "./slots.ts";
import { TRY_ACTIVATION_RECORD_SLOTS } from "./frame-planner.ts";

export interface TryStatementHooks {
  emitStatement(stmt: TopLevelStmt): void;
  beforeTryBody(): void;
  afterTryBody(): void;
  beforeCatchBody(): void;
  afterCatchBody(): void;
  bindCatchVariable(name: string): void;
  afterEnd(): void;
}

function emitNonZeroFlag(ctx: EmitterContext, reg: string): string {
  const flag = ctx.asm.temp();
  const zero = ctx.asm.temp();
  ctx.asm.movImm(zero, 0);
  ctx.asm.cmp(flag, reg, zero, "strictNe");
  ctx.asm.releaseTemp(zero);
  return flag;
}

function callLongjmpWithPointer(ctx: EmitterContext, jmpBufPtrReg: string): void {
  // 1 temp alem do ponteiro (era 7: num pool de 4 o `cmp` de validacao recebia o
  // PROPRIO registrador do jmp_buf como destino e o longjmp ia para 0/1 — SIGSEGV
  // em longjmp+8 no P2 em qualquer throw). `flag` e reusado como imediato e
  // destino de cada comparacao (cmp le os operandos antes de escrever o destino).
  const id = ctx.ifLabelCounter++;
  const invalidLabel = `.L_longjmp_invalid_${id}`;
  const doneLabel = `.L_longjmp_done_${id}`;
  const flag = ctx.asm.temp();

  ctx.asm.movImm(flag, 0);
  ctx.asm.cmp(flag, jmpBufPtrReg, flag, "strictEq");
  ctx.asm.jumpIfNonZero(flag, invalidLabel);
  // An address is unsigned: on ARMv7 the stack (where a function's try keeps its
  // jmp_buf) sits above 2^31, and a signed test took it for the null page.
  ctx.asm.movImm(flag, 4096);
  ctx.asm.cmp(flag, jmpBufPtrReg, flag, "ult");
  ctx.asm.jumpIfNonZero(flag, invalidLabel);
  ctx.asm.andImm(flag, jmpBufPtrReg, 7);
  ctx.asm.jumpIfNonZero(flag, invalidLabel);

  ctx.asm.mov(ctx.asm.arg(0), jmpBufPtrReg);
  ctx.asm.movImm(flag, 1);
  ctx.asm.mov(ctx.asm.arg(1), flag);
  ctx.asm.call(ctx.asm.jumpSymbols.long);
  ctx.asm.jump(doneLabel);

  ctx.asm.emitLabel(invalidLabel);
  ctx.asm.call(RUNTIME_CORE_SYMBOLS.trapUncaughtException);
  ctx.asm.emitLabel(doneLabel);
  ctx.asm.releaseTemp(flag);
}

function callLongjmpWithCurrentGlobal(ctx: EmitterContext): void {
  const currentReg = ctx.asm.temp();
  ctx.asm.loadMem(currentReg, "_ntsc_current_jmp_buf");
  callLongjmpWithPointer(ctx, currentReg);
  ctx.asm.releaseTemp(currentReg);
}

/** Throws the value already stored in `_ntsc_exception_value` to the innermost live handler. */
export function emitRaiseStoredException(ctx: EmitterContext): void {
  callLongjmpWithCurrentGlobal(ctx);
}

export function restoreCurrentJmpBufForExit(ctx: EmitterContext, oldJmpBufLabel: string): void {
  restoreCurrentJmpBuf(ctx, oldJmpBufLabel);
}

function restoreCurrentJmpBuf(ctx: EmitterContext, oldJmpBufRef: string): void {
  // O ref pode ser slot de frame (try dentro de funcao) ou label BSS (top-level).
  const oldJmpBuf = ctx.asm.temp();
  loadSlot(ctx, oldJmpBuf, oldJmpBufRef);
  ctx.asm.storeMem("_ntsc_current_jmp_buf", oldJmpBuf);
  ctx.asm.releaseTemp(oldJmpBuf);
}

/**
 * A jump that exits try blocks without flowing through their normal exit
 * (`return`, `break`, `continue`) must restore `_ntsc_current_jmp_buf` to the
 * value saved by the OUTERMOST try being exited; otherwise the global keeps
 * pointing at the jmp_buf of a frame that is about to die, and any later
 * throw longjmps into recycled stack (SIGSEGV in whatever the stale catch path
 * touches). `targetDepth` is the handler-stack depth at the jump target's scope
 * (function entry for `return`, loop/switch entry for `break`/`continue`).
 */
export function emitTryExitsForJumpOut(ctx: EmitterContext, targetDepth: number): void {
  if (ctx.exceptionHandlerStack.length <= targetDepth) return;
  const exited = ctx.exceptionHandlerStack.slice(targetDepth);
  const poppedScopes: typeof ctx.scopeExitStack = [];
  try {
    // Emit exits from inside out. Remove each frame before emitting its
    // finally so an abrupt statement inside that finally does not re-enter it.
    for (let index = exited.length - 1; index >= 0; index--) {
      const handler = ctx.exceptionHandlerStack.pop()!;
      if (ctx.scopeExitStack.length > targetDepth + index) {
        poppedScopes.push(ctx.scopeExitStack.pop()!);
      }
      restoreCurrentJmpBuf(ctx, handler.oldJmpBufLabel);
      if (handler.finallyBody) {
        for (const statement of handler.finallyBody) ctx.emitStatement(statement);
      }
    }
  } finally {
    ctx.exceptionHandlerStack.push(...exited);
    for (let index = poppedScopes.length - 1; index >= 0; index--) {
      ctx.scopeExitStack.push(poppedScopes[index]!);
    }
  }
}

export function emitTryStatement(
  ctx: EmitterContext,
  stmt: IRTryStatement,
  hooks: TryStatementHooks,
): void {
  const id = ctx.ifLabelCounter++;
  const catchLabel = `.L_try_catch_${id}`;
  const catchThrowLabel = `.L_try_catch_throw_${id}`;
  const finallyLabel = `.L_try_finally_${id}`;
  const endLabel = `.L_try_end_${id}`;

  // Registro de ativacao do try. Dentro de funcao, vive no FRAME: jmp_buf/old/
  // ret estaticos por try-site nao sao reentrantes — a recursao (render de
  // filhos no ts-native-ui) re-entrava o MESMO site, clobberava o old salvo e o
  // contexto do setjmp, e um throw posterior ciclava longjmp->rethrow->longjmp
  // para sempre (freeze de 100% CPU no POS). No top-level (sem frame ativo, e
  // sem recursao possivel) o BSS estatico continua correto e mais barato.
  let jmpBufRef: string;
  let oldJmpBufRef: string;
  let setjmpRetRef: string;
  if (ctx.activeFrame) {
    oldJmpBufRef = allocFrameSlot(ctx);
    setjmpRetRef = allocFrameSlot(ctx);
    // 64 slots contiguos (512 bytes); o ponteiro do jmp_buf e o slot MAIS
    // BAIXO do bloco, alocado por ultimo (offsets crescem para baixo).
    let lowest = "";
    for (let i = 0; i < TRY_ACTIVATION_RECORD_SLOTS - 2; i++) {
      lowest = allocFrameSlot(ctx);
    }
    jmpBufRef = lowest;
  } else {
    jmpBufRef = `_ntsc_jmp_buf_${id}`;
    oldJmpBufRef = `_ntsc_old_jmp_buf_${id}`;
    setjmpRetRef = `_ntsc_try_setjmp_ret_${id}`;
    ctx.asm.addBss(jmpBufRef, 512);
    ctx.asm.addBss(oldJmpBufRef, 8);
    ctx.asm.addBss(setjmpRetRef, 8);
  }
  ctx.ensureExceptionRuntimeSlots();

  const oldJmpBuf = ctx.asm.temp();
  ctx.asm.loadMem(oldJmpBuf, "_ntsc_current_jmp_buf");
  storeSlot(ctx, oldJmpBufRef, oldJmpBuf);
  ctx.asm.releaseTemp(oldJmpBuf);

  const newJmpBufPtr = ctx.asm.temp();
  const jmpBufFrameOffset = frameSlotOffset(ctx, jmpBufRef);
  if (jmpBufFrameOffset !== null) {
    ctx.asm.addImm(newJmpBufPtr, ctx.asm.frameReg, jmpBufFrameOffset);
  } else {
    ctx.asm.loadGlobalAddress(newJmpBufPtr, jmpBufRef);
  }
  ctx.asm.storeMem("_ntsc_current_jmp_buf", newJmpBufPtr);

  ctx.asm.mov(ctx.asm.arg(0), newJmpBufPtr);
  ctx.asm.call(ctx.asm.jumpSymbols.set);
  ctx.asm.releaseTemp(newJmpBufPtr);
  const setjmpRet = ctx.asm.temp();
  ctx.asm.mov(setjmpRet, ctx.asm.returnReg);
  storeSlot(ctx, setjmpRetRef, setjmpRet);
  const setjmpNonZero = emitNonZeroFlag(ctx, setjmpRet);
  ctx.asm.jumpIfNonZero(setjmpNonZero, catchLabel);

  // Cobre try E catch: sair de qualquer um por return roda o finally.
  ctx.scopeExitStack.push({
    oldJmpBufLabel: oldJmpBufRef,
    finallyBody: stmt.finallyBlock?.length ? stmt.finallyBlock : undefined,
  });
  const handler = {
    catchLabel,
    hasCatch: !!stmt.catchClause,
    finallyLabel,
    oldJmpBufLabel: oldJmpBufRef,
    finallyBody: stmt.finallyBlock?.length ? stmt.finallyBlock : undefined,
  };
  ctx.exceptionHandlerStack.push(handler);
  hooks.beforeTryBody();
  for (const s of stmt.tryBody) hooks.emitStatement(s);
  hooks.afterTryBody();
  ctx.exceptionHandlerStack.pop();

  restoreCurrentJmpBuf(ctx, oldJmpBufRef);

  ctx.asm.jump(finallyLabel);
  ctx.asm.emitLabel(catchLabel);

  if (stmt.catchClause) {
    // The catch is a separate exception region: a throw from its body (or a
    // callee) must visit this try's finally before reaching the outer handler.
    // Reuse the activation record now that the try body has unwound.
    const catchJmpBufPtr = ctx.asm.temp();
    if (jmpBufFrameOffset !== null) {
      ctx.asm.addImm(catchJmpBufPtr, ctx.asm.frameReg, jmpBufFrameOffset);
    } else {
      ctx.asm.loadGlobalAddress(catchJmpBufPtr, jmpBufRef);
    }
    ctx.asm.storeMem("_ntsc_current_jmp_buf", catchJmpBufPtr);
    ctx.asm.mov(ctx.asm.arg(0), catchJmpBufPtr);
    ctx.asm.call(ctx.asm.jumpSymbols.set);
    ctx.asm.releaseTemp(catchJmpBufPtr);
    const catchSetjmpRet = ctx.asm.temp();
    ctx.asm.mov(catchSetjmpRet, ctx.asm.returnReg);
    storeSlot(ctx, setjmpRetRef, catchSetjmpRet);
    const catchThrew = emitNonZeroFlag(ctx, catchSetjmpRet);
    ctx.asm.jumpIfNonZero(catchThrew, catchThrowLabel);
    ctx.asm.releaseTemp(catchThrew);
    ctx.asm.releaseTemp(catchSetjmpRet);

    // The catch also owns this handler's lifetime. Jumps out of its scope
    // must restore the outer jmp_buf rather than leave this frame installed.
    ctx.exceptionHandlerStack.push(handler);
    hooks.beforeCatchBody();
    if (stmt.catchClause.variable) {
      hooks.bindCatchVariable(stmt.catchClause.variable);
    }
    for (const s of stmt.catchClause.body) hooks.emitStatement(s);
    hooks.afterCatchBody();
    ctx.exceptionHandlerStack.pop();
    ctx.asm.emitLabel(catchThrowLabel);
  }
  restoreCurrentJmpBuf(ctx, oldJmpBufRef);

  ctx.scopeExitStack.pop();
  ctx.asm.emitLabel(finallyLabel);
  if (stmt.finallyBlock?.length) {
    for (const s of stmt.finallyBlock) hooks.emitStatement(s);
  }

  const rethrowLabel = `.L_try_rethrow_${id}`;
  const storedSetjmpRet = ctx.asm.temp();
  loadSlot(ctx, storedSetjmpRet, setjmpRetRef);
  const wasThrown = emitNonZeroFlag(ctx, storedSetjmpRet);
  ctx.asm.jumpIfNonZero(wasThrown, rethrowLabel);
  ctx.asm.jump(endLabel);

  ctx.asm.emitLabel(rethrowLabel);
  // An uncaught try exception or a catch exception propagates after finally.
  // The current handler is the live outer activation record at this point.
  callLongjmpWithCurrentGlobal(ctx);
  ctx.asm.emitLabel(endLabel);
  ctx.asm.releaseTemp(storedSetjmpRet);
  ctx.asm.releaseTemp(setjmpRet);
  hooks.afterEnd();
}

export function emitThrowStatement(
  ctx: EmitterContext,
  stmt: IRThrowStatement,
  symtab: Symtab,
): void {
  ctx.ensureExceptionRuntimeSlots();
  const valReg = ctx.emitExpr(stmt.expression, symtab);
  ctx.asm.storeMem("_ntsc_exception_value", valReg);

  // Sempre via _ntsc_current_jmp_buf: com o registro de ativacao no frame e as
  // saidas de try restaurando o global, ele SEMPRE aponta para o handler vivo
  // mais interno em runtime (o handler de emissao podia ser de outro frame).
  callLongjmpWithCurrentGlobal(ctx);
}
