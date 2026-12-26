/**
 * Console and output runtime emission (`native:console` and expect output paths).
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
import type { IRNode } from "../../ir/nodes.ts";
import { HeapKind } from "../../runtime/core-types.ts";
import {
  VALUE_NEG_INFINITY,
  VALUE_NULL,
  VALUE_POS_INFINITY,
  VALUE_TRUE,
} from "../../runtime/value-core.ts";
import { ANSI, type EmitterContext, type Symtab } from "./context.ts";
import { parseFormatString, formatObjectLiteral, formatTable } from "./runtime-values.ts";
import { emitStringOut, emitTruthyFlag } from "./value-tags.ts";
import { allocFrameSlot, loadSlot, storeSlot } from "./slots.ts";

function writeLiteral(ctx: EmitterContext, text: string): void {
  if (text.length === 0) return;
  ctx.writeStdoutSafe(ctx.asm.addData(text));
}

function allocScratchReg(
  ctx: EmitterContext,
  avoid: readonly string[],
): string {
  const avoidSet = new Set(avoid);
  for (let attempt = 0; attempt < 16; attempt++) {
    const reg = ctx.asm.temp();
    if (!avoidSet.has(reg)) return reg;
  }
  throw new Error(`[emit] console scratch allocation exhausted (avoid=${[...avoidSet].join(",")})`);
}

function emitValueOutput(
  ctx: EmitterContext,
  node: IRNode,
  symtab: Symtab,
  options: { valueReg?: string; trailingSpace?: boolean; numberFormat?: "console" | "string" } = {},
): void {
  // Executables format doubles with Number::toString of the globals runtime.
  const jsFormat = ctx.functionNames.has("ntsc_number_format_runtime");
  const numberFormatter = options.numberFormat === "string"
    ? (jsFormat ? "ntsc_number_format_runtime" : "ntsc_number_to_string_runtime")
    : (jsFormat ? "ntsc_number_format_console_runtime" : "ntsc_number_to_console_string_runtime");
  const trailingSpace = options.trailingSpace ?? true;
  const reg = options.valueReg ?? ctx.emitExpr(node, symtab);
  if (ctx.inferVarType(node) === "fractional-number") {
    const stringReg = ctx.asm.allocVarReg();
    const dataReg = ctx.asm.allocVarReg();
    ctx.runtimeNumberHelpersUsed = true;
    ctx.asm.mov(ctx.asm.arg(0), reg);
    ctx.asm.call(numberFormatter);
    if (stringReg !== ctx.asm.returnReg) ctx.asm.mov(stringReg, ctx.asm.returnReg);
    ctx.asm.loadStringDataPtr(dataReg, stringReg);
    ctx.asm.writeStdoutFromPtr(dataReg);
    if (trailingSpace) writeLiteral(ctx, " ");
    ctx.asm.releaseTemp(dataReg);
    ctx.asm.releaseTemp(stringReg);
    if (!options.valueReg) ctx.asm.releaseTemp(reg);
    return;
  }
  const outputId = ctx.labelCounter++;
  const L = (suffix: string) => `.L_console_value_${outputId}_${suffix}`;

  const flag = allocScratchReg(ctx, [reg]);
  const scratch = allocScratchReg(ctx, [reg, flag]);
  const aux = allocScratchReg(ctx, [reg, flag, scratch]);

  ctx.asm.isNaNValue(flag, reg);
  ctx.asm.jumpIfNonZero(flag, L("nan"));

  ctx.asm.isIntValue(flag, reg);
  ctx.asm.jumpIfNonZero(flag, L("int"));

  ctx.asm.isNullishValue(flag, reg);
  ctx.asm.jumpIfNonZero(flag, L("nullish"));

  ctx.asm.movImm(scratch, VALUE_POS_INFINITY);
  ctx.asm.cmp(flag, reg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("pos_inf"));
  ctx.asm.movImm(scratch, VALUE_NEG_INFINITY);
  ctx.asm.cmp(flag, reg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("neg_inf"));

  ctx.asm.isBoolValue(flag, reg);
  ctx.asm.jumpIfNonZero(flag, L("bool"));

  ctx.asm.isRefValue(flag, reg);
  ctx.asm.jumpIfNonZero(flag, L("ref"));

  writeLiteral(ctx, "[unknown]");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("nan"));
  writeLiteral(ctx, "NaN");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("int"));
  ctx.asm.unboxIntValue(scratch, reg);
  if (jsFormat && ctx.asm.wordSize === 8) {
    // Past 2^53 JavaScript prints the shortest digits that read back, not every digit of the integer.
    ctx.asm.movImm(aux, Number.MAX_SAFE_INTEGER);
    ctx.asm.cmp(flag, scratch, aux, "gt");
    ctx.asm.jumpIfNonZero(flag, L("number"));
    ctx.asm.movImm(aux, Number.MIN_SAFE_INTEGER);
    ctx.asm.cmp(flag, scratch, aux, "lt");
    ctx.asm.jumpIfNonZero(flag, L("number"));
  }
  ctx.asm.writeStdoutNumber(scratch);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("nullish"));
  ctx.asm.movImm(scratch, VALUE_NULL);
  ctx.asm.cmp(flag, reg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("null"));
  writeLiteral(ctx, "undefined");
  ctx.asm.jump(L("done"));
  ctx.asm.emitLabel(L("null"));
  writeLiteral(ctx, "null");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("bool"));
  ctx.asm.movImm(scratch, VALUE_TRUE);
  ctx.asm.cmp(flag, reg, scratch, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("true"));
  writeLiteral(ctx, "false");
  ctx.asm.jump(L("done"));
  ctx.asm.emitLabel(L("true"));
  writeLiteral(ctx, "true");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("pos_inf"));
  writeLiteral(ctx, "Infinity");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("neg_inf"));
  writeLiteral(ctx, "-Infinity");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("ref"));
  ctx.asm.loadHeapKind(scratch, reg);

  ctx.asm.movImm(aux, HeapKind.String);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("string"));

  ctx.asm.movImm(aux, HeapKind.Number);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("number"));

  ctx.asm.movImm(aux, HeapKind.Error);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("error"));

  ctx.asm.movImm(aux, HeapKind.Object);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("object"));

  ctx.asm.movImm(aux, HeapKind.Array);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("array"));

  ctx.asm.movImm(aux, HeapKind.Function);
  ctx.asm.cmp(flag, scratch, aux, "strictEq");
  ctx.asm.jumpIfNonZero(flag, L("function"));

  writeLiteral(ctx, "[ref]");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("string"));
  emitStringOut(ctx, aux, reg);
  ctx.asm.loadStringDataPtr(aux, aux);
  ctx.asm.writeStdoutFromPtr(aux);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("number"));
  ctx.runtimeNumberHelpersUsed = true;
  ctx.asm.mov(ctx.asm.arg(0), reg);
  ctx.asm.call(numberFormatter);
  const numberString = ctx.asm.allocVarReg();
  const numberData = ctx.asm.allocVarReg();
  if (numberString !== ctx.asm.returnReg) ctx.asm.mov(numberString, ctx.asm.returnReg);
  ctx.asm.loadStringDataPtr(numberData, numberString);
  ctx.asm.writeStdoutFromPtr(numberData);
  ctx.asm.releaseTemp(numberData);
  ctx.asm.releaseTemp(numberString);
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("error"));
  writeLiteral(ctx, "[Error]");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("object"));
  writeLiteral(ctx, "[object Object]");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("array"));
  writeLiteral(ctx, "[object Array]");
  ctx.asm.jump(L("done"));

  ctx.asm.emitLabel(L("function"));
  writeLiteral(ctx, "[function]");

  ctx.asm.emitLabel(L("done"));
  if (trailingSpace) {
    writeLiteral(ctx, " ");
  }

  ctx.asm.releaseTemp(aux);
  ctx.asm.releaseTemp(scratch);
  ctx.asm.releaseTemp(flag);
  if (!options.valueReg) ctx.asm.releaseTemp(reg);
}

/**
 * The elements of a run-time list written as `console.log` writes its arguments (a space between them,
 * the newline is the caller's). The list and the index live in frame slots, read by name through `inner`.
 */
function emitSpreadOutput(ctx: EmitterContext, list: IRNode, symtab: Symtab): void {
  const listSlot = allocFrameSlot(ctx);
  const listValue = ctx.emitExpr(list, symtab);
  storeSlot(ctx, listSlot, listValue);
  ctx.asm.releaseTemp(listValue);
  const indexSlot = allocFrameSlot(ctx);
  const zero = ctx.emitExpr({ kind: "Literal", value: 0 }, symtab);
  storeSlot(ctx, indexSlot, zero);
  ctx.asm.releaseTemp(zero);
  const id = ctx.labelCounter++;
  const listName = `__ntsc_console_list_${id}`;
  const indexName = `__ntsc_console_index_${id}`;
  const inner: Symtab = {
    get: (key: string): string | undefined => key === listName ? listSlot : key === indexName ? indexSlot : symtab.get(key),
    set: (key: string, slot: string): void => { symtab.set?.(key, slot); },
  };
  const index: IRNode = { kind: "Identifier", name: indexName };
  const listRef: IRNode = { kind: "Identifier", name: listName };
  const condition = (op: "ge" | "strictEq", right: IRNode): IRNode => ({ kind: "Binary", op, left: index, right });
  const flagOf = (node: IRNode): string => {
    const value = ctx.emitExpr(node, inner);
    const flag = emitTruthyFlag(ctx, node, inner, value);
    ctx.asm.releaseTemp(value);
    return flag;
  };
  const top = `.L_console_spread_top_${id}`;
  const done = `.L_console_spread_done_${id}`;
  const first = `.L_console_spread_first_${id}`;
  ctx.asm.emitLabel(top);
  const finished = flagOf(condition("ge", { kind: "MemberAccess", object: listRef, property: "length", computed: false }));
  ctx.asm.jumpIfNonZero(finished, done);
  ctx.asm.releaseTemp(finished);
  const atStart = flagOf(condition("strictEq", { kind: "Literal", value: 0 }));
  ctx.asm.jumpIfNonZero(atStart, first);
  ctx.asm.releaseTemp(atStart);
  writeLiteral(ctx, " ");
  ctx.asm.emitLabel(first);
  emitValueOutput(ctx, { kind: "MemberAccess", object: listRef, property: index, computed: true }, inner, { trailingSpace: false });
  ctx.asm.releaseTemp(ctx.emitExpr({ kind: "Assignment", op: "assign", target: index, value: { kind: "Binary", op: "add", left: index, right: { kind: "Literal", value: 1 } } }, inner));
  ctx.asm.jump(top);
  ctx.asm.emitLabel(done);
}

export function createConsoleEmitter(
  ctx: EmitterContext,
): (n: Extract<IRNode, { kind: "Call" }>, symtab: Symtab) => void {
  return function emitConsoleCall(
    n: Extract<IRNode, { kind: "Call" }>,
    symtab: Symtab,
  ): void {
    const method = n.callee.kind === "MemberAccess" ? n.callee.property : "log";
    const prefixMap: Record<string, string> = {
      info: "[INFO] ",
      warn: "[WARN] ",
      error: "[ERROR] ",
      debug: "[DEBUG] ",
      trace: "[TRACE] ",
      exception: "[EXCEPTION] ",
    };
    const prefix = prefixMap[method as string] ?? "";
    const useRed = method === "error" || method === "exception";
    if (useRed) writeLiteral(ctx, ANSI.red);
    if (prefix) writeLiteral(ctx, prefix);

    const args = n.args;
    const firstArg = args[0];

    // `console.log(...xs)`: the arguments are one run-time list, written element by element.
    if (n.spreadArgs) {
      emitSpreadOutput(ctx, firstArg!, symtab);
      if (method === "trace") writeLiteral(ctx, ctx.sourceFile ? `\n    at <anonymous> (${ctx.sourceFile})` : "\n    at <native>");
      if (useRed) writeLiteral(ctx, ANSI.reset);
      writeLiteral(ctx, "\n");
      return;
    }

    if (method === "dir" && firstArg?.kind === "ObjectLiteral") {
      writeLiteral(ctx, formatObjectLiteral(firstArg));
      writeLiteral(ctx, "\n");
      return;
    }
    if (method === "dirxml" && firstArg?.kind === "StringLiteral") {
      writeLiteral(ctx, firstArg.value);
      writeLiteral(ctx, "\n");
      return;
    }
    if (method === "table" && firstArg?.kind === "ArrayLiteral") {
      const table = formatTable(firstArg);
      if (table) {
        writeLiteral(ctx, table);
        writeLiteral(ctx, "\n");
      }
      return;
    }
    if (method === "clear") {
      writeLiteral(ctx, ANSI.clear);
      return;
    }
    if (method === "count" && firstArg?.kind === "StringLiteral") {
      const bss = ctx.getCountBssLabel(firstArg.value);
      const counter = ctx.asm.temp();
      ctx.asm.loadMem(counter, bss);
      const one = ctx.asm.temp();
      ctx.asm.movImm(one, 1);
      ctx.asm.add(counter, counter, one);
      ctx.asm.storeMem(bss, counter);
      writeLiteral(ctx, `${firstArg.value}: `);
      ctx.asm.writeStdoutNumber(counter);
      writeLiteral(ctx, "\n");
      ctx.asm.releaseTemp(one);
      ctx.asm.releaseTemp(counter);
      return;
    }
    if (method === "countReset" && firstArg?.kind === "StringLiteral") {
      const bss = ctx.getCountBssLabel(firstArg.value);
      const zero = ctx.asm.temp();
      ctx.asm.movImm(zero, 0);
      ctx.asm.storeMem(bss, zero);
      ctx.asm.releaseTemp(zero);
      return;
    }
    if (
      (method === "group" || method === "groupCollapsed") &&
      firstArg?.kind === "StringLiteral"
    ) {
      writeLiteral(ctx, `  ${firstArg.value}\n`);
      return;
    }
    if (method === "timeStamp" && firstArg?.kind === "StringLiteral") {
      writeLiteral(ctx, `timestamp: ${firstArg.value}\n`);
      return;
    }
    if (
      (method === "time" || method === "timeLog" || method === "timeEnd") &&
      firstArg?.kind === "StringLiteral"
    ) {
      if (method !== "time") {
        writeLiteral(ctx, `${firstArg.value}: 0ms\n`);
      }
      return;
    }
    if (method === "profile" && firstArg?.kind === "StringLiteral") {
      writeLiteral(ctx, `[profile] ${firstArg.value}\n`);
      return;
    }
    if (method === "profileEnd" && firstArg?.kind === "StringLiteral") {
      writeLiteral(ctx, `[profileEnd] ${firstArg.value}\n`);
      return;
    }
    if (method === "assert") {
      const cond = args[0];
      const folded = cond ? ctx.tryConstantFold(cond) : null;
      if (folded === true) return;
      if (folded === false) {
        const msg =
          args[1]?.kind === "StringLiteral"
            ? args[1].value
            : "Assertion failed";
        writeLiteral(ctx, `${ANSI.red}Assertion failed: ${msg}${ANSI.reset}\n`);
        return;
      }
      const condReg = ctx.emitExpr(cond, symtab);
      const truthy = emitTruthyFlag(ctx, cond, symtab, condReg);
      const skipLabel = `.L_console_assert_skip_${ctx.labelCounter++}`;
      ctx.asm.jumpIfNonZero(truthy, skipLabel);
      const msg =
        args[1]?.kind === "StringLiteral"
          ? args[1].value
          : "Assertion failed";
      writeLiteral(ctx, `${ANSI.red}Assertion failed: ${msg}${ANSI.reset}\n`);
      ctx.asm.emitLabel(skipLabel);
      ctx.asm.releaseTemp(truthy);
      ctx.asm.releaseTemp(condReg);
      return;
    }

    // A template is one string: its spans go through ToString (an object's
    // toString, KNOWN_ISSUES §206), not through the console's own value output.
    if (args.length === 1 && firstArg?.kind === "TemplateLiteral") {
      emitValueOutput(ctx, firstArg, symtab, { trailingSpace: false });
      if (useRed) writeLiteral(ctx, ANSI.reset);
      writeLiteral(ctx, "\n");
      return;
    }

    const fmtArg = args[0];
    const hasPlaceholders =
      fmtArg?.kind === "StringLiteral" && /%[sdif]/.test(fmtArg.value);

    // JavaScript evaluates every argument before console.log writes anything: an
    // argument that throws (or writes) must not leave the earlier ones printed
    // (KNOWN_ISSUES §230). A literal, a variable or a literal structure cannot,
    // and keeps the direct output.
    const preEvaluated = new Map<number, string>();
    if (args.length > 1) {
      for (let i = 0; i < args.length; i++) {
        const kind = args[i]!.kind;
        if (kind === "StringLiteral" || kind === "Literal" || kind === "BooleanLiteral" || kind === "NullLiteral" ||
          kind === "UndefinedLiteral" || kind === "Identifier" || kind === "ObjectLiteral" || kind === "ArrayLiteral" ||
          kind === "TemplateLiteral") continue;
        const slot = allocFrameSlot(ctx);
        const value = ctx.emitExpr(args[i]!, symtab);
        storeSlot(ctx, slot, value);
        ctx.asm.releaseTemp(value);
        preEvaluated.set(i, slot);
      }
    }
    const output = (index: number, trailingSpace: boolean): void => {
      const slot = preEvaluated.get(index);
      if (slot === undefined) {
        emitValueOutput(ctx, args[index]!, symtab, { trailingSpace });
        return;
      }
      const value = ctx.asm.temp();
      loadSlot(ctx, value, slot);
      emitValueOutput(ctx, args[index]!, symtab, { trailingSpace, valueReg: value });
      ctx.asm.releaseTemp(value);
    };

    if (hasPlaceholders && fmtArg.kind === "StringLiteral") {
      const segments = parseFormatString(fmtArg.value);
      let argIdx = 1;
      for (const seg of segments) {
        if (seg.kind === "lit") {
          writeLiteral(ctx, seg.value);
          continue;
        }
        const index = argIdx++;
        if (!args[index]) continue;
        output(index, false);
      }
    } else {
      for (let i = 0; i < args.length; i++) output(i, i < args.length - 1);
    }

    if (method === "trace") {
      const loc = n.loc;
      const traceStr =
        ctx.sourceFile && loc
          ? `\n    at <anonymous> (${ctx.sourceFile}:${loc.line}:${loc.column + 1})`
          : ctx.sourceFile
            ? `\n    at <anonymous> (${ctx.sourceFile})`
            : "\n    at <native>";
      writeLiteral(ctx, traceStr);
    }
    if (useRed) writeLiteral(ctx, ANSI.reset);
    writeLiteral(ctx, "\n");
  };
}
