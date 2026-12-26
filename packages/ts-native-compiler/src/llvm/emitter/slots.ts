/**
 * Slot allocation and access helpers for global and frame-backed variables.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { EmitterContext } from "./context.ts";

export function allocVarSlot(ctx: EmitterContext, name: string): string {
  const safe = name.replace(/[^a-zA-Z0-9_]/g, "_");
  const label = `_var_${safe}_${ctx.varBssIndex++}`;
  ctx.asm.addBss(label, 8);
  return label;
}

export function makeFrameSlot(
  ctx: EmitterContext,
  offset: number,
  slotKey?: string,
): string {
  const key = slotKey ?? ctx.activeFrame?.slotKey;
  if (!key) return `${ctx.FRAME_PREFIX}${offset}`;
  return `${ctx.FRAME_PREFIX}${key}:${offset}`;
}

function parseFrameOffset(
  ctx: EmitterContext,
  slot: string,
): number | null {
  if (!slot.startsWith(ctx.FRAME_PREFIX)) return null;
  const encoded = slot.slice(ctx.FRAME_PREFIX.length);
  const lastColon = encoded.lastIndexOf(":");
  const offsetStr = lastColon >= 0 ? encoded.slice(lastColon + 1) : encoded;
  const offset = parseInt(offsetStr, 10);
  return Number.isFinite(offset) ? offset : null;
}

/** Offset fp-relativo de um slot de frame, ou null se o slot e um label BSS. */
export function frameSlotOffset(
  ctx: EmitterContext,
  slot: string,
): number | null {
  return parseFrameOffset(ctx, slot);
}

/**
 * Frame entries of a function that reads its call info (`this`, argument count):
 * the prologue copies the caller's call-info block into them.
 */
export const CALL_INFO_THIS_SLOT = "__ntsc_call_info_this";
export const CALL_INFO_ARGC_SLOT = "__ntsc_call_info_argc";

/** Room in the frame of `main` for the temporaries of one statement of a module: a frame below one page, which needs no probe. */
export const MODULE_FRAME_SLOT_LIMIT = 256;

/**
 * A temporary of a statement at module level lives in the frame of `main`. A static cell is a root of the collector for
 * the whole life of the program: what passed through it once was never collected. The places come back at each statement
 * under a new name, since the hints of types and shapes are kept by the name of the slot.
 */
function allocModuleTemporary(ctx: EmitterContext): string {
  const frame = ctx.moduleFrame;
  if (frame === null || frame.nextLocal >= frame.localBudget) return allocVarSlot(ctx, "_local");
  frame.nextLocal++;
  return makeFrameSlot(ctx, -8 * frame.nextLocal, `module_${frame.statement}`);
}

export function allocFrameSlot(ctx: EmitterContext): string {
  if (!ctx.activeFrame) return allocModuleTemporary(ctx);
  if (ctx.activeFrame.nextLocal >= ctx.activeFrame.localBudget) {
    throw new Error(
      `[emit] Function frame local slot budget exceeded (${ctx.activeFrame.localBudget})` +
        (ctx.currentFunctionName ? ` in ${ctx.currentFunctionName}` : "") + "." +
        " Increase planner budget or adjust function lowering.",
    );
  }
  const offset =
    -8 * (ctx.activeFrame.paramOffsets.size + ctx.activeFrame.nextLocal + 1);
  ctx.activeFrame.nextLocal++;
  return makeFrameSlot(ctx, offset);
}

export function loadSlot(ctx: EmitterContext, reg: string, slot: string): void {
  const frameOffset = parseFrameOffset(ctx, slot);
  if (frameOffset != null) {
    const offset = frameOffset;
    ctx.asm.loadFromReg(reg, ctx.asm.frameReg, offset);
    return;
  }
  if (slot.startsWith("frame_")) {
    const offset = parseInt(slot.slice(6), 10);
    ctx.asm.loadFromReg(reg, ctx.asm.frameReg, -offset);
    return;
  }
  ctx.asm.loadMem(reg, slot);
}

export function storeSlot(ctx: EmitterContext, slot: string, reg: string): void {
  const frameOffset = parseFrameOffset(ctx, slot);
  if (frameOffset != null) {
    const offset = frameOffset;
    ctx.asm.storeToReg(ctx.asm.frameReg, offset, reg);
    return;
  }
  if (slot.startsWith("frame_")) {
    const offset = parseInt(slot.slice(6), 10);
    ctx.asm.storeToReg(ctx.asm.frameReg, -offset, reg);
    return;
  }
  ctx.asm.storeMem(slot, reg);
}
