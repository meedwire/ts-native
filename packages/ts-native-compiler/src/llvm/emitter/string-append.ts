/**
 * See `./README.md` for maintenance contracts and parity rules.
 *
 * The text that only one variable holds (`optimizer/text-append-pass.ts` says which): added to in place, and closed when the
 * variable gives it away.
 */
import { HeapKind, RUNTIME_CORE_SYMBOLS } from "../../runtime/core-types.ts";
import { STRING_FLAG_GROWING, STRING_FLAG_HAS_SURROGATE } from "../../runtime/string-core.ts";
import type { EmitterContext } from "./context.ts";

/** From the data of a text back to the size asked for its block (HDR_OFF_SIZE - HEADER_SIZE of runtime/gc/kernel.ts). */
const BLOCK_SIZE_OFFSET = -48;
const FLAGS_OFFSET = 8;
/** The two slots of a text: its length in UTF-16 units and its data. */
const UNITS_SLOT = 0;
const DATA_SLOT = 1;
/** What a text may keep unused after it is given away. */
const SPARE = 48;

export function emitStringAppendHelpers(ctx: EmitterContext): void {
  if (!ctx.runtimeStringAppendUsed) return;
  emitAppend(ctx);
  emitSettle(ctx);
}

/**
 * ntsc_string_append(left, right): left + right. A `left` marked as growing takes the bytes of `right` at its end, in a block that
 * doubles when it is full, and is the answer. Any other makes a new text of the exact size, marked: a text added to once has nothing to spare.
 */
function emitAppend(ctx: EmitterContext): void {
  const { asm } = ctx, id = ctx.labelCounter++;
  const L = (suffix: string): string => `.L_rtcore_string_append_${id}_${suffix}`;
  const [a0, a1, a2, a3] = [asm.arg(0), asm.arg(1), asm.arg(2), asm.arg(3)];
  const left = -8, right = -16, bytes = -24;
  asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.stringAppend);
  asm.enterFrame(32);
  asm.storeToReg(asm.frameReg, left, a0);
  asm.storeToReg(asm.frameReg, right, a1);
  asm.loadHeapSize(a2, a1);
  asm.jumpIfZero(a2, L("left"));
  asm.loadHeapSize(a2, a0);
  asm.jumpIfZero(a2, L("right"));
  asm.loadHeapFlags(a2, a0);
  asm.loadHeapFlags(a3, a1);
  // Two halves of a pair that meet become one character: ntsc_strcat knows how.
  asm.or(a3, a3, a2);
  asm.andImm(a3, a3, STRING_FLAG_HAS_SURROGATE);
  asm.jumpIfNonZero(a3, L("copy"));
  asm.andImm(a2, a2, STRING_FLAG_GROWING);
  asm.jumpIfZero(a2, L("copy"));

  asm.loadHeapSize(a2, a0);
  asm.loadHeapSize(a3, a1);
  asm.add(a2, a2, a3);
  asm.storeToReg(asm.frameReg, bytes, a2);
  asm.loadStringDataPtr(a1, a0);
  asm.loadFromReg(a1, a1, BLOCK_SIZE_OFFSET);
  // One byte more than the text, for the zero.
  asm.cmp(a3, a2, a1, "lt");
  asm.jumpIfNonZero(a3, L("fits"));
  asm.shlImm(a1, a2, 1);
  asm.addImm(a1, a1, 16);
  asm.allocRawDyn(a0, a1);
  asm.loadFromReg(a1, asm.frameReg, left);
  asm.loadHeapSize(a2, a1);
  asm.loadStringDataPtr(a1, a1);
  asm.call("memcpy");
  asm.mov(a1, asm.returnReg);
  asm.loadFromReg(a0, asm.frameReg, left);
  asm.storeHeapSlot(a0, DATA_SLOT, a1);
  // The collector reads the block to its end: an old address of that memory would keep alive what nobody uses.
  asm.loadStringDataPtr(a3, a0);
  asm.loadHeapSize(a1, a0);
  asm.loadFromReg(a2, asm.frameReg, bytes);
  asm.shlImm(a2, a2, 1);
  asm.addImm(a2, a2, 16);
  asm.sub(a2, a2, a1);
  asm.add(a0, a3, a1);
  asm.movImm(a1, 0);
  asm.call("memset");

  asm.emitLabel(L("fits"));
  asm.loadFromReg(a1, asm.frameReg, left);
  asm.loadHeapSize(a2, a1);
  asm.loadStringDataPtr(a0, a1);
  asm.add(a0, a0, a2);
  asm.loadFromReg(a1, asm.frameReg, right);
  asm.loadHeapSize(a2, a1);
  asm.loadStringDataPtr(a1, a1);
  asm.call("memcpy");
  asm.loadFromReg(a0, asm.frameReg, left);
  asm.loadFromReg(a1, asm.frameReg, right);
  asm.loadStringLength(a1, a1);
  asm.loadStringLength(a2, a0);
  // Two tagged integers.
  asm.add(a1, a1, a2);
  asm.addImm(a1, a1, -1);
  asm.storeHeapSlot(a0, UNITS_SLOT, a1);
  asm.loadFromReg(a2, asm.frameReg, bytes);
  asm.storeHeapSize(a0, a2);
  asm.loadStringDataPtr(a1, a0);
  asm.add(a1, a1, a2);
  asm.movImm(a3, 0);
  asm.storeToRegSized(a1, 0, a3, 1);
  asm.jump(L("left"));

  asm.emitLabel(L("copy"));
  asm.loadFromReg(a0, asm.frameReg, left);
  asm.loadFromReg(a1, asm.frameReg, right);
  // Neither is empty, so this is a new text, of nobody yet.
  asm.call("ntsc_strcat");
  asm.storeToReg(asm.frameReg, left, asm.returnReg);
  asm.loadFromReg(a0, asm.frameReg, left);
  asm.loadHeapFlags(a1, a0);
  asm.xorImm(a1, a1, STRING_FLAG_GROWING);
  asm.storeToReg(a0, FLAGS_OFFSET, a1);
  asm.jump(L("left"));

  asm.emitLabel(L("right"));
  asm.loadFromReg(a0, asm.frameReg, right);
  asm.storeToReg(asm.frameReg, left, a0);
  asm.emitLabel(L("left"));
  asm.loadFromReg(asm.returnReg, asm.frameReg, left);
  asm.leaveFrame();
  asm.ret();
}

/** ntsc_string_settle(text): the same text, no longer growing. One with much to spare moves to a block of its size, and the other goes. */
function emitSettle(ctx: EmitterContext): void {
  const { asm } = ctx, id = ctx.labelCounter++;
  const L = (suffix: string): string => `.L_rtcore_string_settle_${id}_${suffix}`;
  const [a0, a1, a2, a3] = [asm.arg(0), asm.arg(1), asm.arg(2), asm.arg(3)];
  const text = -8;
  asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.stringSettle);
  asm.enterFrame(16);
  asm.storeToReg(asm.frameReg, text, a0);
  // A variable declared a string may hold the `undefined` of a list read past its end.
  asm.isRefValue(a1, a0);
  asm.jumpIfZero(a1, L("done"));
  asm.loadHeapKind(a1, a0);
  asm.xorImm(a1, a1, HeapKind.String);
  asm.jumpIfNonZero(a1, L("done"));
  // Looked at before it is written: a text of the source is in memory that cannot be.
  asm.loadHeapFlags(a1, a0);
  asm.andImm(a2, a1, STRING_FLAG_GROWING);
  asm.jumpIfZero(a2, L("done"));
  asm.xorImm(a1, a1, STRING_FLAG_GROWING);
  asm.storeToReg(a0, FLAGS_OFFSET, a1);

  asm.loadStringDataPtr(a1, a0);
  asm.loadFromReg(a1, a1, BLOCK_SIZE_OFFSET);
  asm.loadHeapSize(a2, a0);
  asm.sub(a1, a1, a2);
  asm.movImm(a3, SPARE);
  asm.cmp(a3, a1, a3, "lt");
  asm.jumpIfNonZero(a3, L("done"));
  asm.shlImm(a1, a1, 2);
  asm.cmp(a3, a1, a2, "lt");
  asm.jumpIfNonZero(a3, L("done"));
  asm.addImm(a1, a2, 1);
  asm.allocRawDyn(a0, a1);
  asm.loadFromReg(a1, asm.frameReg, text);
  asm.loadHeapSize(a2, a1);
  asm.addImm(a2, a2, 1);
  asm.loadStringDataPtr(a1, a1);
  asm.call("memcpy");
  asm.mov(a1, asm.returnReg);
  asm.loadFromReg(a0, asm.frameReg, text);
  asm.storeHeapSlot(a0, DATA_SLOT, a1);
  asm.emitLabel(L("done"));
  asm.loadFromReg(asm.returnReg, asm.frameReg, text);
  asm.leaveFrame();
  asm.ret();
}
