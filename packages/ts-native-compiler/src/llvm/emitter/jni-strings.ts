/**
 * JNI string helpers for raw JNI exports.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 * This module only handles `jstring <-> string` conversion for raw JNI entry
 * wrappers and does not know about generic FFI lowering.
 */
import { STRING_FLAG_STATIC_UTF8_CSTR } from "../../runtime/string-core.ts";
import { resolveJniTableEntry } from "../../features/ffi/jni-table.ts";
import type { EmitterContext } from "./context.ts";
import { emitNullishFlagFromValue, emitStringOut, emitStringSeal } from "./value-tags.ts";

const JNI_GET_STRING_UTF_CHARS_SLOT = resolveJniTableEntry(
  "GetStringUTFChars",
)?.slot;
const JNI_RELEASE_STRING_UTF_CHARS_SLOT = resolveJniTableEntry(
  "ReleaseStringUTFChars",
)?.slot;
const JNI_NEW_STRING_UTF_SLOT = resolveJniTableEntry("NewStringUTF")?.slot;

if (
  typeof JNI_GET_STRING_UTF_CHARS_SLOT !== "number" ||
  typeof JNI_RELEASE_STRING_UTF_CHARS_SLOT !== "number" ||
  typeof JNI_NEW_STRING_UTF_SLOT !== "number"
) {
  throw new Error("[emit] JNI string helpers require GetStringUTFChars/ReleaseStringUTFChars/NewStringUTF slots");
}

export interface RawJniStringScratchSlots {
  slotA: number;
  slotB: number;
  slotC: number;
}

function emitCallJniSlot(
  ctx: EmitterContext,
  envRawReg: string,
  slot: number,
  argRegs: string[],
): void {
  const envBase = ctx.asm.temp();
  const tableBase = ctx.asm.temp();
  const fnPtr = ctx.asm.temp();
  const stableArgs = argRegs.map((reg) => {
    const stable = ctx.asm.temp();
    ctx.asm.mov(stable, reg);
    return stable;
  });
  ctx.asm.mov(envBase, envRawReg);
  ctx.asm.loadFromReg(tableBase, envBase, 0);
  ctx.asm.loadFromReg(fnPtr, tableBase, slot * 8);
  for (let i = stableArgs.length - 1; i >= 0; i--) {
    const dest = ctx.asm.arg(i);
    const src = stableArgs[i]!;
    if (dest !== src) {
      ctx.asm.mov(dest, src);
    }
  }
  ctx.asm.callReg(fnPtr);
  for (let i = stableArgs.length - 1; i >= 0; i--) {
    ctx.asm.releaseTemp(stableArgs[i]!);
  }
  ctx.asm.releaseTemp(fnPtr);
  ctx.asm.releaseTemp(tableBase);
  ctx.asm.releaseTemp(envBase);
}

export function emitNormalizeRawJniStringParam(
  ctx: EmitterContext,
  envRawReg: string,
  jstringRawReg: string,
  scratch: RawJniStringScratchSlots,
): string {
  const envBase = ctx.asm.allocVarReg();
  const jstringBase = ctx.asm.allocVarReg();
  const out = ctx.asm.allocVarReg();
  const zero = ctx.asm.allocVarReg();
  const one = ctx.asm.temp();
  const isNull = ctx.asm.temp();
  const charsReload = ctx.asm.temp();
  const lenReload = ctx.asm.temp();
  const bufferReload = ctx.asm.temp();
  const allocBytes = ctx.asm.temp();
  const caseId = ctx.ifLabelCounter++;
  const inputNullLabel = `.L_jni_string_param_null_${caseId}`;
  const charsNullLabel = `.L_jni_string_param_chars_null_${caseId}`;
  const doneLabel = `.L_jni_string_param_done_${caseId}`;

  ctx.asm.mov(envBase, envRawReg);
  ctx.asm.mov(jstringBase, jstringRawReg);
  ctx.asm.movImm(zero, 0);
  ctx.asm.cmp(isNull, jstringBase, zero, "strictEq");
  ctx.asm.jumpIfNonZero(isNull, inputNullLabel);

  emitCallJniSlot(ctx, envBase, JNI_GET_STRING_UTF_CHARS_SLOT, [
    envBase,
    jstringBase,
    zero,
  ]);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotA, ctx.asm.returnReg);
  ctx.asm.movImm(zero, 0);
  ctx.asm.cmp(isNull, ctx.asm.returnReg, zero, "strictEq");
  ctx.asm.jumpIfNonZero(isNull, charsNullLabel);

  ctx.asm.mov(ctx.asm.arg(0), ctx.asm.returnReg);
  ctx.asm.call("strlen");
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotB, ctx.asm.returnReg);

  ctx.asm.loadFromReg(charsReload, ctx.asm.frameReg, scratch.slotA);
  ctx.asm.loadFromReg(lenReload, ctx.asm.frameReg, scratch.slotB);
  ctx.asm.addImm(allocBytes, lenReload, 1);
  ctx.asm.movImm(one, 1);
  ctx.asm.allocRawDyn(ctx.asm.returnReg, allocBytes);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotC, ctx.asm.returnReg);
  ctx.asm.loadFromReg(charsReload, ctx.asm.frameReg, scratch.slotA);
  ctx.asm.loadFromReg(lenReload, ctx.asm.frameReg, scratch.slotB);
  ctx.asm.loadFromReg(bufferReload, ctx.asm.frameReg, scratch.slotC);
  ctx.asm.mov(ctx.asm.arg(0), bufferReload);
  ctx.asm.mov(ctx.asm.arg(1), charsReload);
  ctx.asm.mov(ctx.asm.arg(2), lenReload);
  ctx.asm.call("memcpy");
  ctx.asm.loadFromReg(bufferReload, ctx.asm.frameReg, scratch.slotC);
  ctx.asm.loadFromReg(lenReload, ctx.asm.frameReg, scratch.slotB);
  ctx.asm.allocStringObjectFromPtrLen(out, bufferReload, lenReload);
  emitStringSeal(ctx, out);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotB, out);
  ctx.asm.loadFromReg(charsReload, ctx.asm.frameReg, scratch.slotA);
  emitCallJniSlot(ctx, envBase, JNI_RELEASE_STRING_UTF_CHARS_SLOT, [
    envBase,
    jstringBase,
    charsReload,
  ]);
  ctx.asm.loadFromReg(out, ctx.asm.frameReg, scratch.slotB);
  ctx.asm.jump(doneLabel);

  ctx.asm.emitLabel(inputNullLabel);
  ctx.asm.emitNullValue(out);
  ctx.asm.jump(doneLabel);

  ctx.asm.emitLabel(charsNullLabel);
  ctx.asm.emitNullValue(out);

  ctx.asm.emitLabel(doneLabel);
  ctx.asm.releaseTemp(allocBytes);
  ctx.asm.releaseTemp(bufferReload);
  ctx.asm.releaseTemp(lenReload);
  ctx.asm.releaseTemp(charsReload);
  ctx.asm.releaseTemp(isNull);
  ctx.asm.releaseTemp(one);
  ctx.asm.releaseTemp(zero);
  ctx.asm.releaseTemp(jstringBase);
  ctx.asm.releaseTemp(envBase);
  return out;
}

export function emitNormalizeRawJniStringReturn(
  ctx: EmitterContext,
  envRawReg: string,
  valueReg: string,
  scratch: RawJniStringScratchSlots,
): void {
  const envBase = ctx.asm.allocVarReg();
  const valueBase = ctx.asm.allocVarReg();
  const zero = ctx.asm.allocVarReg();
  const returnValue = ctx.asm.allocVarReg();
  ctx.asm.mov(envBase, envRawReg);
  ctx.asm.mov(valueBase, valueReg);
  const nullish = emitNullishFlagFromValue(ctx, valueBase);
  const stringFlags = ctx.asm.temp();
  const hasStaticUtf8Cstr = ctx.asm.temp();
  const dataPtr = ctx.asm.temp();
  const byteLength = ctx.asm.temp();
  const allocBytes = ctx.asm.temp();
  const sourceReload = ctx.asm.temp();
  const byteLengthReload = ctx.asm.temp();
  const bufferReload = ctx.asm.temp();
  const terminatorPtr = ctx.asm.temp();
  const cleanupPtr = ctx.asm.temp();
  const shouldFree = ctx.asm.temp();
  const caseId = ctx.ifLabelCounter++;
  const nullLabel = `.L_jni_string_ret_null_${caseId}`;
  const copyLabel = `.L_jni_string_ret_copy_${caseId}`;
  const staticLabel = `.L_jni_string_ret_static_${caseId}`;
  const callLabel = `.L_jni_string_ret_call_${caseId}`;
  const doneLabel = `.L_jni_string_ret_done_${caseId}`;

  ctx.asm.movImm(zero, 0);
  ctx.asm.mov(returnValue, zero);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotA, zero);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotC, zero);
  ctx.asm.jumpIfNonZero(nullish, nullLabel);

  ctx.asm.loadFromReg(stringFlags, valueBase, 8);
  ctx.asm.andImm(
    hasStaticUtf8Cstr,
    stringFlags,
    STRING_FLAG_STATIC_UTF8_CSTR,
  );
  ctx.asm.jumpIfNonZero(hasStaticUtf8Cstr, staticLabel);

  ctx.asm.emitLabel(copyLabel);
  emitStringOut(ctx, valueBase, valueBase);
  ctx.asm.loadStringDataPtr(dataPtr, valueBase);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotA, dataPtr);
  ctx.asm.loadHeapSize(byteLength, valueBase);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotB, byteLength);
  ctx.asm.addImm(allocBytes, byteLength, 8);
  ctx.asm.mov(ctx.asm.arg(0), allocBytes);
  ctx.asm.call("malloc");
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotC, ctx.asm.returnReg);
  ctx.asm.loadFromReg(sourceReload, ctx.asm.frameReg, scratch.slotA);
  ctx.asm.loadFromReg(byteLengthReload, ctx.asm.frameReg, scratch.slotB);
  ctx.asm.loadFromReg(bufferReload, ctx.asm.frameReg, scratch.slotC);
  ctx.asm.mov(ctx.asm.arg(0), bufferReload);
  ctx.asm.mov(ctx.asm.arg(1), sourceReload);
  ctx.asm.mov(ctx.asm.arg(2), byteLengthReload);
  ctx.asm.call("memcpy");
  ctx.asm.loadFromReg(byteLengthReload, ctx.asm.frameReg, scratch.slotB);
  ctx.asm.loadFromReg(bufferReload, ctx.asm.frameReg, scratch.slotC);
  ctx.asm.add(terminatorPtr, bufferReload, byteLengthReload);
  ctx.asm.movImm(allocBytes, 0);
  ctx.asm.storeToReg(terminatorPtr, 0, allocBytes);
  ctx.asm.jump(callLabel);

  ctx.asm.emitLabel(staticLabel);
  ctx.asm.loadStringDataPtr(bufferReload, valueBase);
  ctx.asm.jump(callLabel);

  ctx.asm.emitLabel(nullLabel);
  ctx.asm.mov(returnValue, zero);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotA, zero);
  ctx.asm.jump(doneLabel);

  ctx.asm.emitLabel(callLabel);
  emitCallJniSlot(ctx, envBase, JNI_NEW_STRING_UTF_SLOT, [
    envBase,
    bufferReload,
  ]);
  ctx.asm.mov(returnValue, ctx.asm.returnReg);
  ctx.asm.storeToReg(ctx.asm.frameReg, scratch.slotA, ctx.asm.returnReg);
  ctx.asm.movImm(zero, 0);
  ctx.asm.loadFromReg(cleanupPtr, ctx.asm.frameReg, scratch.slotC);
  ctx.asm.cmp(shouldFree, cleanupPtr, zero, "strictEq");
  ctx.asm.jumpIfNonZero(shouldFree, doneLabel);
  ctx.asm.mov(ctx.asm.arg(0), cleanupPtr);
  ctx.asm.call("free");

  ctx.asm.emitLabel(doneLabel);
  ctx.asm.loadFromReg(ctx.asm.returnReg, ctx.asm.frameReg, scratch.slotA);
  ctx.asm.releaseTemp(shouldFree);
  ctx.asm.releaseTemp(cleanupPtr);
  ctx.asm.releaseTemp(terminatorPtr);
  ctx.asm.releaseTemp(bufferReload);
  ctx.asm.releaseTemp(byteLengthReload);
  ctx.asm.releaseTemp(sourceReload);
  ctx.asm.releaseTemp(allocBytes);
  ctx.asm.releaseTemp(byteLength);
  ctx.asm.releaseTemp(dataPtr);
  ctx.asm.releaseTemp(hasStaticUtf8Cstr);
  ctx.asm.releaseTemp(stringFlags);
  ctx.asm.releaseTemp(nullish);
  ctx.asm.releaseTemp(returnValue);
  ctx.asm.releaseTemp(zero);
  ctx.asm.releaseTemp(valueBase);
  ctx.asm.releaseTemp(envBase);
}
