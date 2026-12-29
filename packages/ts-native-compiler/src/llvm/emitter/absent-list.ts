// See `./README.md` for maintenance contracts and parity rules.
import { RUNTIME_CORE_SYMBOLS } from "../../runtime/core-types.ts";
import type { EmitterContext } from "./context.ts";

/** The bits of a Value that a reference leaves at zero. */
const TAG_BITS = 7;

/** Where the reads of a function go when the list is not there: one place after its return, written only if some read needs it. */
export interface AbsentListExit { readonly label: string; used: boolean }

/**
 * A list that the types say is there and is not (`rows[9]!`, `map.get(key)!`): JavaScript throws a TypeError where it is read, and its size would be read
 * from an address that does not exist (KNOWN_ISSUES §623). Goes before the first read of `list`. `scratch` is written.
 */
export function emitListIsThere(ctx: EmitterContext, list: string, scratch: string): void {
  const { asm, absentList } = ctx;
  asm.andImm(scratch, list, TAG_BITS);
  if (absentList !== null) {
    absentList.used = true;
    asm.jumpIfNonZero(scratch, absentList.label);
    return;
  }
  const there = `.L_list_is_there_${ctx.labelCounter++}`;
  asm.jumpIfZero(scratch, there);
  asm.call(RUNTIME_CORE_SYMBOLS.trapAbsentList);
  asm.emitLabel(there);
}

/**
 * After the return of a function. The frame is the one of the read, and the call does not come back: the return is there for who reads the assembly, which
 * keeps the next function together with one that seems to run into it (parallel-assemble.ts).
 */
export function emitAbsentListExit(ctx: EmitterContext, exit: AbsentListExit): void {
  if (!exit.used) return;
  ctx.asm.emitLabel(exit.label);
  ctx.asm.call(RUNTIME_CORE_SYMBOLS.trapAbsentList);
  ctx.asm.ret();
}
