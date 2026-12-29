/**
 * See `./README.md` for maintenance contracts and parity rules.
 *
 * `a + "/" + b + "?" + c` and `\`${a}/${b}\``: the pieces of one text, measured together and written once, instead of one text per `+`.
 */
import type { IRNode } from "../../ir/nodes.ts";
import { RUNTIME_CORE_SYMBOLS } from "../../runtime/core-types.ts";
import { STRING_FLAG_HAS_SURROGATE } from "../../runtime/string-core.ts";
import type { EmitterContext } from "./context.ts";

const UNITS_SLOT = 0;
const MOST = 6;

/** How many pieces one call takes: what goes in registers on this processor and system. */
export function piecesOfOneCall(ctx: EmitterContext): number {
  return Math.min(MOST, ctx.asm.argRegCount);
}

/** ARMv7 keeps a value that waits on the machine stack and has few registers: there each `+` makes its text. */
export function joinsTexts(ctx: EmitterContext): boolean {
  return ctx.asm.wordSize === 8;
}

/** The pieces of `((a + b) + c) + d` from left to right, while what is on the left is a text; null for anything that is not such a sum. */
export function piecesOfSum(node: IRNode, isText: (node: IRNode) => boolean): IRNode[] | null {
  const pieces: IRNode[] = [];
  let at = node;
  while (at.kind === "Binary" && at.op === "add" && (isText(at.left) || isText(at.right))) {
    pieces.push(at.right);
    at = at.left;
  }
  if (pieces.length === 0) return null;
  pieces.push(at);
  return mergeLiterals(pieces.reverse(), 2);
}

export function piecesOfTemplate(quasis: readonly string[], expressions: readonly IRNode[]): IRNode[] {
  const pieces: IRNode[] = [{ kind: "StringLiteral", value: quasis[0] ?? "" }];
  expressions.forEach((expression, index) => {
    pieces.push(expression, { kind: "StringLiteral", value: quasis[index + 1] ?? "" });
  });
  return mergeLiterals(pieces, 0);
}

/** Neighbouring literals become one, and an empty one goes, except among the first `kept`: a sum converts its first two operands together. */
function mergeLiterals(pieces: readonly IRNode[], kept: number): IRNode[] {
  const out: IRNode[] = [];
  for (const piece of pieces) {
    const last = out[out.length - 1];
    if (piece.kind === "StringLiteral") {
      if (last?.kind === "StringLiteral") {
        out[out.length - 1] = { ...last, value: last.value + piece.value };
        continue;
      }
      if (piece.value === "" && out.length >= kept) continue;
    }
    out.push(piece);
  }
  return out;
}

/**
 * ntsc_text_join(p0, p1, ...): the pieces one after the other. A register without a piece holds zero, and only the last ones may.
 * One piece that is the whole answer is returned as it is. Halves of a pair may meet: with one of them the pieces go two by two, by ntsc_strcat.
 */
export function emitTextJoinHelper(ctx: EmitterContext): void {
  if (!ctx.runtimeTextJoinUsed) return;
  const { asm } = ctx, id = ctx.labelCounter++, most = piecesOfOneCall(ctx);
  const L = (suffix: string): string => `.L_rtcore_text_join_${id}_${suffix}`;
  const [a0, a1, a2, a3] = [asm.arg(0), asm.arg(1), asm.arg(2), asm.arg(3)];
  const piece = (index: number): number => -8 * (index + 1);
  const bytes = piece(most), data = piece(most + 1), end = piece(most + 2);
  asm.emitGlobalFunction(RUNTIME_CORE_SYMBOLS.textJoin);
  asm.enterFrame(Math.ceil((most + 3) / 2) * 16);
  for (let index = 0; index < most; index += 1) asm.storeToReg(asm.frameReg, piece(index), asm.arg(index));

  asm.movImm(a2, 0);
  asm.movImm(a3, 0);
  for (let index = 0; index < most; index += 1) {
    asm.loadFromReg(a0, asm.frameReg, piece(index));
    // The call is made for two pieces or more.
    if (index > 1) asm.jumpIfZero(a0, L("measured"));
    asm.loadHeapSize(a1, a0);
    asm.add(a2, a2, a1);
    asm.loadHeapFlags(a1, a0);
    asm.or(a3, a3, a1);
  }
  asm.emitLabel(L("measured"));
  asm.storeToReg(asm.frameReg, bytes, a2);
  asm.andImm(a3, a3, STRING_FLAG_HAS_SURROGATE);
  asm.jumpIfNonZero(a3, L("pairs"));
  for (let index = 0; index < most; index += 1) {
    asm.loadFromReg(a0, asm.frameReg, piece(index));
    if (index > 1) asm.jumpIfZero(a0, L("make"));
    asm.loadHeapSize(a1, a0);
    asm.sub(a1, a1, a2);
    asm.jumpIfZero(a1, L("answer"));
  }

  asm.emitLabel(L("make"));
  asm.addImm(a1, a2, 1);
  asm.allocRawDyn(a0, a1);
  asm.storeToReg(asm.frameReg, data, a0);
  asm.storeToReg(asm.frameReg, end, a0);
  for (let index = 0; index < most; index += 1) {
    asm.loadFromReg(a1, asm.frameReg, piece(index));
    if (index > 1) asm.jumpIfZero(a1, L("written"));
    asm.loadHeapSize(a2, a1);
    asm.loadFromReg(a0, asm.frameReg, end);
    asm.add(a3, a0, a2);
    asm.storeToReg(asm.frameReg, end, a3);
    asm.loadStringDataPtr(a1, a1);
    asm.call("memcpy");
  }
  asm.emitLabel(L("written"));
  asm.loadFromReg(a1, asm.frameReg, end);
  asm.movImm(a3, 0);
  asm.storeToRegSized(a1, 0, a3, 1);
  const made = asm.temp(), from = asm.temp(), length = asm.temp();
  asm.loadFromReg(from, asm.frameReg, data);
  asm.loadFromReg(length, asm.frameReg, bytes);
  asm.allocStringObjectFromPtrLen(made, from, length);
  asm.mov(a0, made);
  for (const register of [length, from, made]) asm.releaseTemp(register);
  // Tagged integers: each one after the first brings a tag too many.
  asm.movImm(a2, 1);
  for (let index = 0; index < most; index += 1) {
    asm.loadFromReg(a1, asm.frameReg, piece(index));
    if (index > 1) asm.jumpIfZero(a1, L("counted"));
    asm.loadHeapSlot(a1, a1, UNITS_SLOT);
    asm.add(a2, a2, a1);
    asm.addImm(a2, a2, -1);
  }
  asm.emitLabel(L("counted"));
  asm.storeHeapSlot(a0, UNITS_SLOT, a2);
  asm.jump(L("answer"));

  asm.emitLabel(L("pairs"));
  asm.loadFromReg(a0, asm.frameReg, piece(0));
  for (let index = 1; index < most; index += 1) {
    asm.loadFromReg(a1, asm.frameReg, piece(index));
    if (index > 1) asm.jumpIfZero(a1, L("answer"));
    asm.call("ntsc_strcat");
    if (a0 !== asm.returnReg) asm.mov(a0, asm.returnReg);
  }
  asm.emitLabel(L("answer"));
  if (a0 !== asm.returnReg) asm.mov(asm.returnReg, a0);
  asm.leaveFrame();
  asm.ret();
}
