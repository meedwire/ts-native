// See `./README.md` for maintenance contracts and parity rules.
import type { TopLevelStmt } from "../../ir/nodes.ts";
import { NATIVE_TS_ARRAY_INTRINSICS } from "../../features/ts/catalog.ts";
import { HeapKind } from "../../runtime/core-types.ts";
import type { EmitterContext } from "./context.ts";
import { F64_SLOT_INTRINSIC } from "./f64-abi.ts";
import { emitFrameF64Load } from "./number-lane.ts";
import { loadSlot, storeSlot } from "./slots.ts";
import { emitNullishFlagFromValue } from "./value-tags.ts";

type WhileStatement = Extract<TopLevelStmt, { kind: "while" }>;

// Match only a direct, discarded push with an unobservable local counter.
// A frame-local limit is stable until the first fallback to the ordinary loop.
function denseAppendSlots(ctx: EmitterContext, stmt: WhileStatement) {
  const { condition, body } = stmt;
  if (body.length !== 2 || condition.kind !== "Binary" || condition.op !== "lt" ||
      condition.left.kind !== "Identifier") return undefined;
  const counter = condition.left.name;
  const bound = condition.right;
  let limit: number | string | undefined;
  if (bound.kind === "Identifier" && bound.name !== counter) {
    const local = ctx.scope.get(bound.name);
    if (local?.startsWith("frame:")) limit = local;
  } else if (bound.kind === "Call" && bound.callee.kind === "Identifier" &&
      bound.callee.name === F64_SLOT_INTRINSIC && bound.args.length === 1) {
    const id = bound.args[0];
    if (id?.kind === "Literal") limit = ctx.f64SlotOffsets.get(id.value);
  }
  const first = body[0];
  const second = body[1];
  if (limit === undefined || first?.kind !== "expr" || second?.kind !== "expr") return undefined;
  const step = second.ir;
  if (step.kind !== "Assignment" || step.op !== "addAssign" || step.target.kind !== "Identifier" ||
      step.target.name !== counter || step.value.kind !== "Literal" || step.value.value !== 1) return undefined;
  const push = first.ir;
  if (push.kind !== "Call" || push.callee.kind !== "Identifier" ||
      push.callee.name !== NATIVE_TS_ARRAY_INTRINSICS.pushNative || push.args.length !== 2 ||
      push.spreadArgs || push.isNew || push.explicitThis || push.thisArg !== undefined) return undefined;
  const destination = push.args[0];
  const value = push.args[1];
  if (destination?.kind !== "Identifier" || value?.kind !== "NullishCoalescing") return undefined;
  const read = value.left;
  if (read.kind !== "MemberAccess" || read.receiverType !== "array" || !read.computed ||
      read.object.kind !== "Identifier" || typeof read.property === "string" ||
      read.property.kind !== "Identifier" || read.property.name !== counter) return undefined;
  const src = ctx.scope.get(read.object.name);
  const dst = ctx.scope.get(destination.name);
  const index = ctx.scope.get(counter);
  if (!src?.startsWith("frame:") || !dst?.startsWith("frame:") || !index?.startsWith("frame:") ||
      src === dst || src === index || dst === index) return undefined;
  return { src, dst, index, limit };
}

export function emitDenseAppendPrefix(ctx: EmitterContext, stmt: WhileStatement): void {
  const asm = ctx.asm;
  if (ctx.rawLaneActive || !asm.hasF64Lane || asm.wordSize !== 8) return;
  const slots = denseAppendSlots(ctx, stmt);
  if (slots === undefined) return;

  const id = ctx.ifLabelCounter++;
  const loop = ".L_dense_append_loop_" + id;
  const finish = ".L_dense_append_finish_" + id;
  const skip = ".L_dense_append_skip_" + id;
  const src = asm.allocVarReg();
  const dst = asm.allocVarReg();
  const index = asm.allocVarReg();
  const size = asm.allocVarReg();
  const flag = asm.temp();
  const value = asm.temp();
  loadSlot(ctx, index, slots.index);
  asm.isIntValue(flag, index);
  asm.jumpIfZero(flag, skip);
  asm.unboxIntValue(index, index);
  asm.movImm(value, 0);
  asm.branchCmp(index, value, "lt", skip);
  if (typeof slots.limit === "number") {
    emitFrameF64Load(ctx, slots.limit);
  } else {
    loadSlot(ctx, value, slots.limit);
    asm.isIntValue(flag, value);
    asm.jumpIfZero(flag, skip);
    asm.unboxIntValue(value, value);
    asm.f64FromGpr(value);
  }
  asm.f64Move01();
  asm.f64FromGpr(index);
  asm.f64Compare(flag, "lt");
  asm.jumpIfZero(flag, skip);
  loadSlot(ctx, src, slots.src);
  loadSlot(ctx, dst, slots.dst);
  asm.branchCmp(src, dst, "strictEq", skip);
  for (const array of [src, dst]) {
    asm.isRefValue(flag, array);
    asm.jumpIfZero(flag, skip);
    asm.loadHeapKind(flag, array);
    asm.movImm(value, HeapKind.Array);
    asm.branchCmp(flag, value, "strictNe", skip);
  }
  // A dense prefix never allocates or calls out. Keep size private until
  // the ordinary loop resumes at the first element requiring JS semantics.
  asm.loadHeapSize(size, dst);
  asm.emitLabel(loop);
  asm.loadHeapSize(flag, src);
  asm.branchCmp(index, flag, "ge", finish);
  asm.loadArrayCapacity(flag, dst);
  asm.branchCmp(size, flag, "ge", finish);
  asm.loadArrayElemDyn(value, src, index);
  const missing = emitNullishFlagFromValue(ctx, value);
  asm.jumpIfNonZero(missing, finish);
  asm.releaseTemp(missing);
  asm.storeArrayElemDyn(dst, size, value);
  asm.addImm(size, size, 1);
  asm.addImm(index, index, 1);
  asm.f64FromGpr(index);
  asm.f64Compare(flag, "lt");
  asm.jumpIfNonZero(flag, loop);
  asm.emitLabel(finish);
  asm.storeFieldSlot(dst, 24, size);
  asm.boxIntValue(index, index);
  storeSlot(ctx, slots.index, index);
  asm.emitLabel(skip);
  for (const reg of [value, flag, size, index, dst, src]) asm.releaseTemp(reg);
}
