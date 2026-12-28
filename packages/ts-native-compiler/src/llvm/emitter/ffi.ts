/**
 * Native FFI wrapper emission.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import { VALUE_TRUE } from "../../runtime/value-core.ts";
import { STRING_FLAG_STATIC_UTF8_CSTR } from "../../runtime/string-core.ts";
import type { IRFfiType, IRFunctionDeclaration } from "../../ir/nodes.ts";
import type { EmitterContext } from "./context.ts";
import { emitStringOut } from "./value-tags.ts";

const FOREIGN_HANDLE_HEAP_KIND = 8;
const FOREIGN_I64_HEAP_KIND = 9;
const FOREIGN_U64_HEAP_KIND = 10;

type MarshaledFfiArg = {
  rawReg: string;
  cleanupReg: string;
};

type FfiScratchSlots = {
  utf8DataPtr: number;
  utf8Length: number;
  utf8Buffer: number;
};

function alignTo(value: number, alignment: number): number {
  const remainder = value % alignment;
  return remainder === 0 ? value : value + (alignment - remainder);
}

function isFloatFfiType(type: IRFfiType): type is IRFfiType & { kind: "f32" | "f64" } {
  return type.kind === "f32" || type.kind === "f64";
}

function floatBitWidth(type: IRFfiType & { kind: "f32" | "f64" }): 32 | 64 {
  return type.kind === "f32" ? 32 : 64;
}

function countOutgoingFfiStackSlots(
  ctx: EmitterContext,
  paramTypes: readonly IRFfiType[],
): number {
  let gpIndex = 0;
  let fpIndex = 0;
  let stackSlots = 0;
  if (ctx.asm.softFloatAbi) {
    // AAPCS32 base: floats competem pelos mesmos r0-r3; f64 ocupa um par
    // par-alinhado (pula um registrador/slot impar). Reserva com folga de 1 por
    // f64 (alinhamento na pilha) — superestimar e inofensivo.
    let ncrn = 0;
    for (const paramType of paramTypes) {
      const words = isFloatFfiType(paramType) && floatBitWidth(paramType) === 64 ? 2 : 1;
      if (words === 2 && ncrn % 2 === 1) ncrn++;
      if (ncrn + words > ctx.asm.argRegCount) {
        if (ncrn < ctx.asm.argRegCount) ncrn = ctx.asm.argRegCount;
        stackSlots += words + (words === 2 ? 1 : 0);
      }
      ncrn += words;
    }
    return stackSlots;
  }
  for (const paramType of paramTypes) {
    if (isFloatFfiType(paramType)) {
      if (fpIndex >= ctx.asm.floatArgRegCount) stackSlots++;
      fpIndex++;
      continue;
    }
    if (gpIndex >= ctx.asm.argRegCount) stackSlots++;
    gpIndex++;
  }
  return stackSlots;
}

function bigintHeapKind(type: IRFfiType & { kind: "i64" | "u64" }): number {
  return type.kind === "u64" ? FOREIGN_U64_HEAP_KIND : FOREIGN_I64_HEAP_KIND;
}

function integerAbi(ctx: EmitterContext, type: IRFfiType): { bits: number; signed: boolean } {
  const name = type.typeName ?? "number";
  const bits = name === "usize" || name === "isize" ? ctx.asm.wordSize * 8
    : name === "u8" || name === "i8" ? 8
    : name === "u16" || name === "i16" ? 16 : 32;
  return { bits, signed: !name.startsWith("u") };
}

function narrowInteger(ctx: EmitterContext, reg: string, bits: number, signed: boolean): void {
  if (bits === 32) {
    if (signed) ctx.asm.toInt32(reg, reg);
    else ctx.asm.toUint32(reg, reg);
  } else if (bits < 32) {
    const shift = ctx.asm.wordSize * 8 - bits;
    ctx.asm.shlImm(reg, reg, shift);
    if (signed) ctx.asm.shrImm(reg, reg, shift);
    else ctx.asm.ushrImm(reg, reg, shift);
  }
}

/**
 * A `ptr` that C gives is the number that its type says: a tagged integer, zero when it is null, so that a sum, a
 * comparison, a text or a key are the ones of a number. A word past the 61 bits of the tag (an address that Android
 * marks in its top byte) keeps every bit in an object, which `emitForeignPointerToRaw` opens.
 */
export function emitBoxForeignPointerValue(
  ctx: EmitterContext,
  rawReg: string,
): string {
  const out = ctx.asm.temp();
  if (ctx.asm.wordSize === 4) {
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.boxWordValue(out, rawReg);
    return out;
  }
  const rawStable = ctx.asm.allocVarReg();
  ctx.asm.mov(rawStable, rawReg);
  const wideLabel = `.L_foreign_word_wide_${ctx.ifLabelCounter++}`;
  const doneLabel = `${wideLabel}_done`;
  ctx.asm.shlImm(out, rawStable, 3);
  ctx.asm.shrImm(out, out, 3);
  ctx.asm.cmp(out, out, rawStable, "strictEq");
  ctx.asm.jumpIfZero(out, wideLabel);
  ctx.asm.boxIntValue(out, rawStable);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(wideLabel);
  ctx.asm.allocHeap(out, 8);
  ctx.asm.initHeapHeader(out, FOREIGN_HANDLE_HEAP_KIND, 0, null, 1);
  ctx.asm.storeHeapSlot(out, 0, rawStable);
  ctx.asm.emitLabel(doneLabel);
  ctx.asm.releaseTemp(rawStable);
  return out;
}

function emitBoxForeignInt64Value(
  ctx: EmitterContext,
  rawReg: string,
  type: IRFfiType & { kind: "i64" | "u64" },
): string {
  const out = ctx.asm.temp();
  const rawStable = ctx.asm.allocVarReg();
  ctx.asm.mov(rawStable, rawReg);
  ctx.asm.allocHeap(out, 8);
  ctx.asm.initHeapHeader(out, bigintHeapKind(type), 0, null, 1);
  ctx.asm.storeHeapSlot(out, 0, rawStable);
  ctx.asm.releaseTemp(rawStable);
  return out;
}

/**
 * Convert a TS Value that denotes a pointer/address into a raw pointer register.
 * Handles the three representations a `native:mem` base can take: a tagged-int
 * address, a boxed foreign handle (heap kind 8, e.g. a malloc/mmap return), or a
 * raw heap reference used directly. Nullish → 0. Modeled on the FFI `pointer`
 * marshal case but self-contained (no FFI scratch frame slots), so `native:mem`
 * lowering can reuse it. Returns a fresh temp holding the raw address.
 */
export function emitForeignPointerToRaw(
  ctx: EmitterContext,
  valueReg: string,
): string {
  // DOIS temps (out + um scratch) em vez de oito. A versao anterior segurava
  // out/zero/nullish/isInt/isRef/kindReg/foreignKind/isForeign vivos ao mesmo
  // tempo; num pool de 4 (armv7) isso era over-subscription GARANTIDA em todo
  // mem.* fora do lane raw — 148 ocorrencias so no kernel do GC. Cada sondagem
  // reutiliza o mesmo scratch e desvia imediatamente; `out` so e escrito no fim de
  // cada ramo. Semantica identica: nullish->0, int->untag, ref de ForeignHandle->
  // slot 0, outro ref->o proprio ponteiro, imm->o proprio valor.
  const valueBase = ctx.asm.allocVarReg();
  ctx.asm.mov(valueBase, valueReg);
  const out = ctx.asm.temp();
  const probe = ctx.asm.temp();
  const caseId = ctx.ifLabelCounter++;
  const nullLabel = `.L_mem_ptr_null_${caseId}`;
  const intLabel = `.L_mem_ptr_int_${caseId}`;
  const inspectLabel = `.L_mem_ptr_inspect_${caseId}`;
  const unwrapLabel = `.L_mem_ptr_unwrap_${caseId}`;
  const doneLabel = `.L_mem_ptr_done_${caseId}`;
  ctx.asm.isNullishValue(probe, valueBase);
  ctx.asm.jumpIfNonZero(probe, nullLabel);
  ctx.asm.isIntValue(probe, valueBase);
  ctx.asm.jumpIfNonZero(probe, intLabel);
  ctx.asm.isRefValue(probe, valueBase);
  ctx.asm.jumpIfNonZero(probe, inspectLabel);
  ctx.asm.mov(out, valueBase);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(intLabel);
  ctx.asm.unboxIntValue(out, valueBase);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(inspectLabel);
  ctx.asm.loadHeapKind(probe, valueBase);
  ctx.asm.xorImm(probe, probe, FOREIGN_HANDLE_HEAP_KIND);
  // probe == 0 <=> kind == FOREIGN_HANDLE
  ctx.asm.jumpIfNonZero(probe, `.L_mem_ptr_notfh_${caseId}`);
  ctx.asm.jump(unwrapLabel);
  ctx.asm.emitLabel(`.L_mem_ptr_notfh_${caseId}`);
  // NUMBER boxed (kind 6): e uma PALAVRA que nao coube em 29 bits (endereco/u32 em
  // wordSize 4, via boxWordValue). O valor e o double; converte para u32 — nao o
  // endereco do NumberObject. Em wordSize 8 nunca acontece (boxWordValue = int).
  ctx.asm.loadHeapKind(probe, valueBase);
  ctx.asm.xorImm(probe, probe, 6);
  ctx.asm.jumpIfNonZero(probe, `.L_mem_ptr_plainref_${caseId}`);
  ctx.runtimeNumberHelpersUsed = true;
  ctx.asm.mov(ctx.asm.arg(0), valueBase);
  ctx.asm.call("ntsc_value_to_u32_runtime");
  ctx.asm.mov(out, ctx.asm.returnReg);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(`.L_mem_ptr_plainref_${caseId}`);
  ctx.asm.mov(out, valueBase);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(unwrapLabel);
  ctx.asm.loadHeapSlot(out, valueBase, 0);
  ctx.asm.jump(doneLabel);
  ctx.asm.emitLabel(nullLabel);
  ctx.asm.movImm(out, 0);
  ctx.asm.emitLabel(doneLabel);
  ctx.asm.releaseTemp(probe);
  ctx.asm.releaseTemp(valueBase);
  return out;
}

function emitMarshalToRaw(
  ctx: EmitterContext,
  valueReg: string,
  type: IRFfiType,
  scratch: FfiScratchSlots,
  spillOffset: number,
): MarshaledFfiArg {
  const out = ctx.asm.temp();
  const cleanup = ctx.asm.temp();
  const zero = ctx.asm.temp();
  ctx.asm.movImm(zero, 0);
  ctx.asm.mov(cleanup, zero);

  switch (type.kind) {
    case "integer": {
      const abi = integerAbi(ctx, type);
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.mov(ctx.asm.arg(0), valueReg);
      if (abi.bits === 64) {
        ctx.asm.movImm(ctx.asm.arg(1), abi.signed ? 0 : 1);
        ctx.asm.call("ntsc_value_to_safe_integer_runtime");
      } else {
        ctx.asm.call(abi.signed ? "ntsc_value_to_i32_runtime" : "ntsc_value_to_u32_runtime");
      }
      ctx.asm.mov(out, ctx.asm.returnReg);
      if (abi.bits < 32) narrowInteger(ctx, out, abi.bits, abi.signed);
      ctx.asm.movImm(cleanup, 0);
      ctx.asm.releaseTemp(zero);
      return { rawReg: out, cleanupReg: cleanup };
    }
    case "bool": {
      // `zero` already served its purpose (cleanup = 0) and holds TRUE for the
      // compare. A fifth temp on x86_64's pool of four was the argument's own
      // register: `movq $26, %rbx` over the Value, so every C bool arrived true.
      ctx.asm.movImm(zero, VALUE_TRUE);
      ctx.asm.cmp(out, valueReg, zero, "strictEq");
      ctx.asm.releaseTemp(zero);
      return { rawReg: out, cleanupReg: cleanup };
    }
    case "pointer": {
      // Mesma simplificacao de emitForeignPointerToRaw: UM scratch para as sondagens
      // em vez de seis temps. A versao anterior estourava o pool de 4 do armv7 e o
      // registrador reentregue era o `cleanup` — o wrapper lia lixo no slot de
      // cleanup e chamava free(lixo) (crash real em __ntsc_ffi___tel_mmap). A fonte
      // original fica no frame (scratch.utf8DataPtr), como antes.
      // `cleanup` serve de scratch ate o fim (ele so precisa valer 0 na saida):
      // evita um 5o temp vivo — out/cleanup/zero/valueReg ja sao 4, o pool do armv7.
      const probe = cleanup;
      const caseId = ctx.ifLabelCounter++;
      const nullLabel = `.L_ffi_ptr_null_${caseId}`;
      const intLabel = `.L_ffi_ptr_int_${caseId}`;
      const inspectLabel = `.L_ffi_ptr_inspect_${caseId}`;
      const unwrapLabel = `.L_ffi_ptr_unwrap_${caseId}`;
      const plainLabel = `.L_ffi_ptr_plain_${caseId}`;
      const doneLabel = `.L_ffi_ptr_done_${caseId}`;
      ctx.asm.storeToReg(ctx.asm.frameReg, scratch.utf8DataPtr, valueReg);
      ctx.asm.isNullishValue(probe, valueReg);
      ctx.asm.jumpIfNonZero(probe, nullLabel);
      ctx.asm.isIntValue(probe, valueReg);
      ctx.asm.jumpIfNonZero(probe, intLabel);
      ctx.asm.isRefValue(probe, valueReg);
      ctx.asm.jumpIfNonZero(probe, inspectLabel);
      ctx.asm.mov(out, valueReg);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(intLabel);
      ctx.asm.unboxIntValue(out, valueReg);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(inspectLabel);
      ctx.asm.loadFromReg(probe, ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.loadHeapKind(probe, probe);
      ctx.asm.xorImm(probe, probe, FOREIGN_HANDLE_HEAP_KIND);
      ctx.asm.jumpIfNonZero(probe, `.L_ffi_ptr_notfh_${caseId}`);
      ctx.asm.jump(unwrapLabel);
      ctx.asm.emitLabel(`.L_ffi_ptr_notfh_${caseId}`);
      // NUMBER boxed (kind 6) = palavra que nao coube em 29 bits (ver
      // emitForeignPointerToRaw): o valor e o double, convertido para u32.
      ctx.asm.loadFromReg(probe, ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.loadHeapKind(probe, probe);
      ctx.asm.xorImm(probe, probe, 6);
      ctx.asm.jumpIfNonZero(probe, plainLabel);
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.loadFromReg(ctx.asm.arg(0), ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.call("ntsc_value_to_u32_runtime");
      ctx.asm.mov(out, ctx.asm.returnReg);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(plainLabel);
      ctx.asm.loadFromReg(out, ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(unwrapLabel);
      ctx.asm.loadFromReg(probe, ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.loadHeapSlot(out, probe, 0);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(nullLabel);
      ctx.asm.mov(out, zero);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.movImm(cleanup, 0);
      ctx.asm.releaseTemp(zero);
      return { rawReg: out, cleanupReg: cleanup };
    }
    case "i64":
    case "u64": {
      if (ctx.asm.wordSize !== 8) throw new Error("[emit] i64/u64 FFI requires a 64-bit ABI");
      const probe = cleanup;
      const caseId = ctx.ifLabelCounter++;
      const nullLabel = `.L_ffi_i64_null_${caseId}`;
      const numberLabel = `.L_ffi_i64_number_${caseId}`;
      const unwrapLabel = `.L_ffi_i64_unwrap_${caseId}`;
      const doneLabel = `.L_ffi_i64_done_${caseId}`;
      ctx.asm.storeToReg(ctx.asm.frameReg, scratch.utf8DataPtr, valueReg);
      ctx.asm.isNullishValue(probe, valueReg);
      ctx.asm.jumpIfNonZero(probe, nullLabel);
      ctx.asm.isRefValue(probe, valueReg);
      ctx.asm.jumpIfNonZero(probe, `.L_ffi_i64_inspect_${caseId}`);
      ctx.asm.jump(numberLabel);
      ctx.asm.emitLabel(`.L_ffi_i64_inspect_${caseId}`);
      ctx.asm.loadHeapKind(probe, valueReg);
      ctx.asm.xorImm(probe, probe, bigintHeapKind(type));
      ctx.asm.jumpIfNonZero(probe, numberLabel);
      ctx.asm.jump(unwrapLabel);
      ctx.asm.emitLabel(numberLabel);
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.loadFromReg(ctx.asm.arg(0), ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.movImm(ctx.asm.arg(1), type.kind === "u64" ? 1 : 0);
      ctx.asm.call("ntsc_value_to_safe_integer_runtime");
      ctx.asm.mov(out, ctx.asm.returnReg);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(unwrapLabel);
      ctx.asm.loadFromReg(probe, ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.loadHeapSlot(out, probe, 0);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(nullLabel);
      ctx.asm.movImm(out, 0);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.movImm(cleanup, 0);
      ctx.asm.releaseTemp(zero);
      return { rawReg: out, cleanupReg: cleanup };
    }
    case "f32":
    case "f64": {
      const valueBase = ctx.asm.allocVarReg();
      ctx.asm.mov(valueBase, valueReg);
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.mov(ctx.asm.arg(0), valueBase);
      ctx.asm.call("ntsc_value_to_double");
      ctx.asm.storeFloatReturn(ctx.asm.frameReg, spillOffset, floatBitWidth(type));
      ctx.asm.releaseTemp(valueBase);
      ctx.asm.releaseTemp(zero);
      // ntsc_value_to_double is a call: it clobbers the caller-saved `cleanup`
      // and `out` temps that were zeroed before it. Re-zero both with
      // immediates (as the integer case does after its call) so the FFI cleanup
      // loop never frees a garbage sentinel — a float arg allocates no buffer,
      // so its cleanup pointer MUST be 0. (The old `mov(out, zero)` read the
      // already-clobbered `zero` and left `cleanup` untouched, so the cleanup
      // slot held whatever ntsc_value_to_double left behind → free() of garbage,
      // which bionic's tagged-pointer check aborts on.)
      ctx.asm.movImm(cleanup, 0);
      ctx.asm.movImm(out, 0);
      return { rawReg: out, cleanupReg: cleanup };
    }
    case "utf8": {
      // UM temp de trabalho em vez de dez. Tudo que atravessa uma chamada (ponteiro
      // de dados, comprimento, buffer) ja vivia em slots de frame (scratch.*); os
      // dez temps eram copias redundantes que, num pool de 4 (armv7), viravam
      // over-subscription garantida — o `name` de __system_property_get chegava
      // nulo no P2. Semantica identica.
      const valueBase = ctx.asm.allocVarReg();
      ctx.asm.mov(valueBase, valueReg);
      const probe = ctx.asm.temp();
      const caseId = ctx.ifLabelCounter++;
      const nullLabel = `.L_ffi_utf8_null_${caseId}`;
      const intLabel = `.L_ffi_utf8_int_${caseId}`;
      const staticLabel = `.L_ffi_utf8_static_${caseId}`;
      const doneLabel = `.L_ffi_utf8_done_${caseId}`;
      ctx.asm.isNullishValue(probe, valueBase);
      ctx.asm.jumpIfNonZero(probe, nullLabel);
      ctx.asm.isIntValue(probe, valueBase);
      ctx.asm.jumpIfNonZero(probe, intLabel);
      // Static string objects already carry a stable `.asciz` pointer in their
      // data slot, so they can cross FFI/JNI as `const char*` without a copy.
      ctx.asm.loadFromReg(probe, valueBase, 8);
      ctx.asm.andImm(probe, probe, STRING_FLAG_STATIC_UTF8_CSTR);
      ctx.asm.jumpIfNonZero(probe, staticLabel);
      // Dynamic strings still need a temporary NUL-terminated C buffer for the
      // duration of the foreign call, then free it afterward.
      emitStringOut(ctx, valueBase, valueBase);
      ctx.asm.loadStringDataPtr(probe, valueBase);
      ctx.asm.storeToReg(ctx.asm.frameReg, scratch.utf8DataPtr, probe);
      ctx.asm.loadHeapSize(probe, valueBase);
      ctx.asm.storeToReg(ctx.asm.frameReg, scratch.utf8Length, probe);
      // Reserve an aligned zeroed tail because the current backend only exposes
      // word-sized stores for synthetic buffers.
      ctx.asm.addImm(ctx.asm.arg(0), probe, 8);
      ctx.asm.call("malloc");
      ctx.asm.storeToReg(ctx.asm.frameReg, scratch.utf8Buffer, ctx.asm.returnReg);
      ctx.asm.loadFromReg(ctx.asm.arg(1), ctx.asm.frameReg, scratch.utf8DataPtr);
      ctx.asm.loadFromReg(ctx.asm.arg(2), ctx.asm.frameReg, scratch.utf8Length);
      ctx.asm.loadFromReg(ctx.asm.arg(0), ctx.asm.frameReg, scratch.utf8Buffer);
      ctx.asm.call("memcpy");
      // `memcpy` may clobber caller-saved temps, so reload the preserved
      // buffer/length pair from the frame before computing the terminator slot.
      ctx.asm.loadFromReg(out, ctx.asm.frameReg, scratch.utf8Buffer);
      ctx.asm.loadFromReg(probe, ctx.asm.frameReg, scratch.utf8Length);
      ctx.asm.add(probe, out, probe);
      ctx.asm.movImm(cleanup, 0);
      ctx.asm.storeToRegSized(probe, 0, cleanup, 1);
      ctx.asm.mov(cleanup, out);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(staticLabel);
      ctx.asm.loadStringDataPtr(out, valueBase);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(nullLabel);
      ctx.asm.mov(out, zero);
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(intLabel);
      ctx.asm.unboxIntValue(out, valueBase);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.releaseTemp(probe);
      ctx.asm.releaseTemp(valueBase);
      ctx.asm.releaseTemp(zero);
      return { rawReg: out, cleanupReg: cleanup };
    }
    case "void":
      ctx.asm.emitUndefinedValue(out);
      ctx.asm.releaseTemp(zero);
      return { rawReg: out, cleanupReg: cleanup };
    case "unsupported":
      ctx.asm.releaseTemp(zero);
      throw new Error(
        `[emit] unsupported FFI type reached emitter: ${type.typeName ?? "unknown"}`,
      );
  }
}

function emitBoxedReturn(ctx: EmitterContext, type: IRFfiType): void {
  switch (type.kind) {
    case "void":
      ctx.asm.emitUndefinedValue(ctx.asm.returnReg);
      return;
    case "integer": {
      const abi = integerAbi(ctx, type);
      // On 32-bit Value targets boxWordValue may allocate a Number object.
      if (ctx.asm.wordSize === 4) ctx.runtimeNumberHelpersUsed = true;
      if (abi.bits === 64) {
        ctx.runtimeNumberHelpersUsed = true;
        ctx.asm.mov(ctx.asm.arg(0), ctx.asm.returnReg);
        ctx.asm.movImm(ctx.asm.arg(1), abi.signed ? 0 : 1);
        ctx.asm.call("ntsc_assert_safe_integer_runtime");
      } else {
        narrowInteger(ctx, ctx.asm.returnReg, abi.bits, abi.signed);
      }
      ctx.asm.boxWordValue(ctx.asm.returnReg, ctx.asm.returnReg, abi.signed);
      return;
    }
    case "i64":
    case "u64": {
      if (ctx.asm.wordSize !== 8) throw new Error("[emit] i64/u64 FFI requires a 64-bit ABI");
      const boxed = emitBoxForeignInt64Value(ctx, ctx.asm.returnReg, type);
      if (ctx.asm.returnReg !== boxed) {
        ctx.asm.mov(ctx.asm.returnReg, boxed);
      }
      ctx.asm.releaseTemp(boxed);
      return;
    }
    case "f32":
    case "f64":
      ctx.runtimeNumberHelpersUsed = true;
      ctx.asm.call("ntsc_number_from_f64");
      return;
    case "bool": {
      const zero = ctx.asm.temp();
      const flag = ctx.asm.temp();
      ctx.asm.movImm(zero, 0);
      ctx.asm.cmp(flag, ctx.asm.returnReg, zero, "strictNe");
      ctx.asm.boxBoolValue(ctx.asm.returnReg, flag);
      ctx.asm.releaseTemp(flag);
      ctx.asm.releaseTemp(zero);
      return;
    }
    case "pointer": {
      // A temp may be the ABI return register on x86_64. Preserve the
      // pointer before boxing it.
      const rawReturn = ctx.asm.allocVarReg();
      ctx.asm.mov(rawReturn, ctx.asm.returnReg);
      const value = emitBoxForeignPointerValue(ctx, rawReturn);
      if (ctx.asm.returnReg !== value) ctx.asm.mov(ctx.asm.returnReg, value);
      ctx.asm.releaseTemp(value);
      ctx.asm.releaseTemp(rawReturn);
      return;
    }
    case "utf8": {
      const rawPtr = ctx.asm.temp();
      const zero = ctx.asm.temp();
      const isZero = ctx.asm.temp();
      const lenReg = ctx.asm.temp();
      const caseId = ctx.ifLabelCounter++;
      const nullLabel = `.L_ffi_ret_utf8_null_${caseId}`;
      const doneLabel = `.L_ffi_ret_utf8_done_${caseId}`;
      ctx.asm.mov(rawPtr, ctx.asm.returnReg);
      ctx.asm.movImm(zero, 0);
      ctx.asm.cmp(isZero, rawPtr, zero, "strictEq");
      ctx.asm.jumpIfNonZero(isZero, nullLabel);
      ctx.asm.mov(ctx.asm.arg(0), rawPtr);
      ctx.asm.call("strlen");
      ctx.asm.mov(lenReg, ctx.asm.returnReg);
      // The bytes belong to C, which may change or free them: a string of the program has its own copy.
      ctx.runtimeStrsliceUsed = true;
      ctx.asm.mov(ctx.asm.arg(0), rawPtr);
      ctx.asm.mov(ctx.asm.arg(1), lenReg);
      ctx.asm.call("ntsc_string_from_bytes");
      ctx.asm.jump(doneLabel);
      ctx.asm.emitLabel(nullLabel);
      ctx.asm.emitNullValue(ctx.asm.returnReg);
      ctx.asm.emitLabel(doneLabel);
      ctx.asm.releaseTemp(lenReg);
      ctx.asm.releaseTemp(isZero);
      ctx.asm.releaseTemp(zero);
      ctx.asm.releaseTemp(rawPtr);
      return;
    }
    case "unsupported":
      throw new Error(
        `[emit] unsupported FFI return type reached emitter: ${type.typeName ?? "unknown"}`,
      );
  }
}

export function emitFfiWrapperFunction(
  ctx: EmitterContext,
  fn: IRFunctionDeclaration,
): void {
  if (!fn.ffi) {
    throw new Error(`[emit] internal: FFI wrapper missing metadata for ${fn.name}`);
  }

  ctx.asm.resetRegisterState();
  const fnId = ctx.labelCounter++;
  const slotCount = fn.ffi.paramTypes.length * 2 + 4;
  const localBytes = Math.max(16, alignTo(slotCount * 8, 16));
  const rawArgOffset = (index: number) => -8 * (index + 1);
  const cleanupOffset = (index: number) => -8 * (fn.ffi!.paramTypes.length + index + 1);
  const returnOffset = -8 * (fn.ffi.paramTypes.length * 2 + 1);
  const scratch: FfiScratchSlots = {
    utf8DataPtr: -8 * (fn.ffi.paramTypes.length * 2 + 2),
    utf8Length: -8 * (fn.ffi.paramTypes.length * 2 + 3),
    utf8Buffer: -8 * (fn.ffi.paramTypes.length * 2 + 4),
  };
  ctx.asm.emitGlobalFunction(fn.name);
  ctx.asm.emitLabel(`.L_ffi_fn_body_${fnId}`);
  ctx.asm.enterFrame(localBytes);

  const incomingBoxedRegLimit = ctx.asm.argRegCount - 1;
  for (let index = 0; index < fn.ffi.paramTypes.length; index++) {
    // Preserve all incoming ABI args before marshaling any one of them. The
    // marshal path freely uses caller-saved temps, so reading directly from
    // xN can clobber later parameters before they are consumed.
    if (index < incomingBoxedRegLimit) {
      ctx.asm.storeToReg(ctx.asm.frameReg, rawArgOffset(index), ctx.asm.arg(index + 1));
      continue;
    }
    const incoming = ctx.asm.temp();
    ctx.asm.loadIncomingStackArg(incoming, index - incomingBoxedRegLimit);
    ctx.asm.storeToReg(ctx.asm.frameReg, rawArgOffset(index), incoming);
    ctx.asm.releaseTemp(incoming);
  }

  // Wrapper de modulo "use raw": os argumentos que chegaram JA sao palavras cruas
  // (endereco, contagem) — o marshal de Value (inspecao de tag, unwrap de handle,
  // unbox) nao se aplica e, pior, derefa o que acha que e ref (crash real:
  // `.L_ffi_ptr_inspect` lendo 0x280 = a contagem CB_SIZE como ponteiro). Os slots
  // ja contem o valor final; o retorno tambem fica cru. Tipos que EXIGEM conversao
  // (utf8, f32/f64, bool, i64 boxado) nao tem significado em raw: erro.
  const rawFfi = ctx.rawLaneEnabled && fn.rawLane === true;
  if (rawFfi) {
    for (const t of [...fn.ffi.paramTypes, fn.ffi.returnType]) {
      if (t.kind === "utf8" || t.kind === "f32" || t.kind === "f64" || t.kind === "bool" || t.kind === "i64" || t.kind === "u64") {
        throw new Error(
          `[emit] lane raw: FFI '${fn.name}' usa tipo '${t.kind}', que exige marshal de Value — nao suportado em modulo "use raw"`,
        );
      }
    }
  }
  for (let index = 0; index < fn.ffi.paramTypes.length && !rawFfi; index++) {
    const valueReg = ctx.asm.temp();
    ctx.asm.loadFromReg(valueReg, ctx.asm.frameReg, rawArgOffset(index));
    const paramType = fn.ffi.paramTypes[index]!;
    const marshaled = emitMarshalToRaw(
      ctx,
      valueReg,
      paramType,
      scratch,
      rawArgOffset(index),
    );
    if (!isFloatFfiType(paramType)) {
      ctx.asm.storeToReg(ctx.asm.frameReg, rawArgOffset(index), marshaled.rawReg);
    }
    ctx.asm.storeToReg(ctx.asm.frameReg, cleanupOffset(index), marshaled.cleanupReg);
    ctx.asm.releaseTemp(valueReg);
    if (marshaled.cleanupReg !== marshaled.rawReg) {
      ctx.asm.releaseTemp(marshaled.cleanupReg);
    }
    ctx.asm.releaseTemp(marshaled.rawReg);
  }

  let tableFnPtr: string | null = null;
  if (fn.ffi.kind === "indirect") {
    tableFnPtr = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(tableFnPtr, ctx.asm.frameReg, rawArgOffset(0));
  } else if (fn.ffi.kind === "table") {
    const receiverIndex = fn.ffi.receiverIndex ?? 0;
    if (receiverIndex < 0 || receiverIndex >= fn.ffi.paramTypes.length) {
      throw new Error(`[emit] internal: missing FFI table receiver for ${fn.name}`);
    }
    const receiverRaw = ctx.asm.temp();
    ctx.asm.loadFromReg(receiverRaw, ctx.asm.frameReg, rawArgOffset(receiverIndex));
    const tableBase = ctx.asm.temp();
    tableFnPtr = ctx.asm.allocVarReg();
    ctx.asm.loadFromReg(tableBase, receiverRaw, 0);
    // O slot e um INDICE de ponteiro na vtable, entao o offset e slot * tamanho
    // do ponteiro — nao 8 fixo. Em armv7 (ponteiro de 4 bytes) o 8 dobrava o
    // indice e carregava outra funcao: FindClass (slot 6) virava a entrada 12,
    // ToReflectedField, e o ART abortava com "use of invalid jobject". Em arm64
    // os dois coincidem, por isso passou despercebido.
    ctx.asm.loadFromReg(tableFnPtr, tableBase, (fn.ffi.tableSlot ?? 0) * ctx.asm.wordSize);
    ctx.asm.releaseTemp(tableBase);
    ctx.asm.releaseTemp(receiverRaw);
  }

  // The address belongs to the TS invoker signature, not the native callee.
  const firstNativeArgument = fn.ffi.kind === "indirect" ? 1 : 0;
  const nativeParameterTypes = fn.ffi.paramTypes.slice(firstNativeArgument);
  const variadicFixedArity = fn.ffi.variadicFixedArity;
  if (variadicFixedArity !== undefined && !ctx.asm.supportsIntegerVariadicCalls) {
    throw new Error("[emit] integer variadic FFI is supported only on POSIX LP64 and ARMv7 targets");
  }
  const stackVariadic = variadicFixedArity !== undefined && ctx.asm.cVariadicStackOnly;
  const outgoingStackSlots = stackVariadic
    ? countOutgoingFfiStackSlots(ctx, nativeParameterTypes.slice(0, variadicFixedArity)) + nativeParameterTypes.length - variadicFixedArity!
    : countOutgoingFfiStackSlots(ctx, nativeParameterTypes);
  ctx.asm.reserveOutgoingStackArgs(outgoingStackSlots);
  let gpIndex = 0;
  let fpIndex = 0;
  let outgoingStackIndex = 0;
  if (ctx.asm.softFloatAbi) {
    // softfp: tudo em palavras core, na ordem dos parametros. f32 = 1 palavra (os
    // bits do float), f64 = par par-alinhado (low word primeiro, little-endian);
    // o que nao cabe em r0-r3 vai para a pilha (f64 alinhado a 8).
    let ncrn = 0;
    for (let index = firstNativeArgument; index < fn.ffi.paramTypes.length; index++) {
      const paramType = fn.ffi.paramTypes[index]!;
      const words = isFloatFfiType(paramType) && floatBitWidth(paramType) === 64 ? 2 : 1;
      if (words === 2 && ncrn % 2 === 1) ncrn++;
      const src = ctx.asm.temp();
      for (let w = 0; w < words; w++) {
        if (ncrn + words <= ctx.asm.argRegCount) {
          ctx.asm.loadFromReg(ctx.asm.arg(ncrn + w), ctx.asm.frameReg, rawArgOffset(index) + w * 4);
        } else {
          if (ncrn < ctx.asm.argRegCount) ncrn = ctx.asm.argRegCount;
          if (w === 0 && words === 2 && outgoingStackIndex % 2 === 1) outgoingStackIndex++;
          ctx.asm.loadFromReg(src, ctx.asm.frameReg, rawArgOffset(index) + w * 4);
          ctx.asm.storeOutgoingStackArg(outgoingStackIndex++, src);
        }
      }
      ctx.asm.releaseTemp(src);
      ncrn += words;
    }
  }
  for (let index = firstNativeArgument; index < fn.ffi.paramTypes.length && !ctx.asm.softFloatAbi; index++) {
    const paramType = fn.ffi.paramTypes[index]!;
    if (isFloatFfiType(paramType)) {
      if (fpIndex < ctx.asm.floatArgRegCount) {
        ctx.asm.loadFloatArg(
          fpIndex,
          ctx.asm.frameReg,
          rawArgOffset(index),
          floatBitWidth(paramType),
        );
      } else {
        ctx.asm.storeOutgoingFloatStackArg(
          outgoingStackIndex++,
          ctx.asm.frameReg,
          rawArgOffset(index),
          floatBitWidth(paramType),
        );
      }
      fpIndex++;
      continue;
    }
    const src = ctx.asm.temp();
    ctx.asm.loadFromReg(src, ctx.asm.frameReg, rawArgOffset(index));
    if (stackVariadic && index - firstNativeArgument >= variadicFixedArity!) {
      ctx.asm.storeOutgoingStackArg(outgoingStackIndex++, src);
    } else if (gpIndex < ctx.asm.argRegCount) {
      const dest = ctx.asm.arg(gpIndex);
      if (dest !== src) {
        ctx.asm.mov(dest, src);
      }
    } else {
      ctx.asm.storeOutgoingStackArg(outgoingStackIndex++, src);
    }
    gpIndex++;
    ctx.asm.releaseTemp(src);
  }

  const hostParameters = nativeParameterTypes.map((type) =>
    isFloatFfiType(type) ? (floatBitWidth(type) === 32 ? "f32" as const : "f64" as const) : "integer" as const,
  );
  if (fn.ffi.kind === "lib") {
    ctx.asm.callHostAbi(fn.ffi.symbol, hostParameters, false, variadicFixedArity !== undefined);
  } else {
    ctx.asm.callHostAbi(tableFnPtr!, hostParameters, true);
    ctx.asm.releaseTemp(tableFnPtr!);
  }
  ctx.asm.releaseOutgoingStackArgs(outgoingStackSlots);

  if (isFloatFfiType(fn.ffi.returnType)) {
    if (ctx.asm.softFloatAbi) ctx.asm.moveFloatReturnFromCore(floatBitWidth(fn.ffi.returnType));
    // The store takes a double: what C answered in single precision becomes one first.
    if (fn.ffi.returnType.kind === "f32") ctx.asm.promoteFloatReturnF32ToF64();
    ctx.asm.storeFloatReturn(ctx.asm.frameReg, returnOffset, 64);
  } else {
    ctx.asm.storeToReg(ctx.asm.frameReg, returnOffset, ctx.asm.returnReg);
  }
  // Raw: nenhum marshal alocou nada, e os slots de cleanup nunca foram escritos
  // (seriam lixo de frame indo para `free`).
  if (fn.ffi.paramTypes.length > 0 && !rawFfi) {
    const zero = ctx.asm.temp();
    for (let index = 0; index < fn.ffi.paramTypes.length; index++) {
      const cleanupPtr = ctx.asm.temp();
      const shouldFree = ctx.asm.temp();
      const cleanupId = ctx.ifLabelCounter++;
      const skipLabel = `.L_ffi_cleanup_skip_${cleanupId}`;
      // `free` may clobber caller-saved temps, so refresh the zero sentinel
      // on each iteration before comparing the next cleanup slot.
      ctx.asm.movImm(zero, 0);
      ctx.asm.loadFromReg(cleanupPtr, ctx.asm.frameReg, cleanupOffset(index));
      ctx.asm.cmp(shouldFree, cleanupPtr, zero, "strictEq");
      ctx.asm.jumpIfNonZero(shouldFree, skipLabel);
      ctx.asm.mov(ctx.asm.arg(0), cleanupPtr);
      ctx.asm.call("free");
      ctx.asm.emitLabel(skipLabel);
      ctx.asm.releaseTemp(shouldFree);
      ctx.asm.releaseTemp(cleanupPtr);
    }
    ctx.asm.releaseTemp(zero);
  }
  if (isFloatFfiType(fn.ffi.returnType)) {
    ctx.asm.loadFloatArg(0, ctx.asm.frameReg, returnOffset, 64);
  } else {
    ctx.asm.loadFromReg(ctx.asm.returnReg, ctx.asm.frameReg, returnOffset);
  }
  if (!rawFfi) emitBoxedReturn(ctx, fn.ffi.returnType);
  else if (fn.ffi.returnType.kind === "void") ctx.asm.movImm(ctx.asm.returnReg, 0);
  // The callee fills only the bits of its type: an i32 that is negative would read as 0xfffffffe in the whole word.
  else if (fn.ffi.returnType.kind === "integer" && fn.ffi.returnType.typeName !== undefined) {
    const abi = integerAbi(ctx, fn.ffi.returnType);
    if (abi.bits < ctx.asm.wordSize * 8) narrowInteger(ctx, ctx.asm.returnReg, abi.bits, abi.signed);
  }
  ctx.asm.leaveFrame();
  ctx.asm.ret();
}
