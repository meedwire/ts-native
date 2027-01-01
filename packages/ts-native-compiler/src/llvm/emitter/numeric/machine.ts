/**
 * What a processor gives the lane: its registers, the names the emission needs, and the three kinds of text it writes.
 *
 * See `../README.md` for maintenance contracts and parity rules.
 * Knows no instruction: `arm64.ts` and `x86_64.ts` do.
 */
import type { F64FunctionAbi } from "../f64-abi.ts";
import type { Allocation } from "./registers.ts";
import type { ModuleVariable, NumericFunction, ValueType } from "./tree.ts";

/** Registers by number, arguments first and in order. The emission keeps some for itself, which are not here. */
export interface RegisterFile {
  readonly integerCaller: readonly number[];
  readonly integerCallee: readonly number[];
  readonly floatCaller: readonly number[];
  readonly floatCallee: readonly number[];
  /** Arguments between functions of the lane. */
  readonly integerArguments: number;
  readonly floatArguments: number;
  /** Values that the general convention passes in registers, from number 1 on; the rest on the stack, in order. */
  readonly generalArguments: number;
  /** Where an integer result comes back, if that is a register of the file. */
  readonly integerResult: number | null;
}

export interface Symbols {
  readonly macho: boolean;
  /** Label of the storage a module variable is read from, and of the one it is written to. */
  readonly module: (module: ModuleVariable) => string;
  readonly function: (name: string) => string;
  /** The version of a function outside the lane, with the general convention. */
  readonly outside: (name: string) => string;
  /** The static object of a text. */
  readonly text: (value: string) => string;
  /** The call of a function of the C library with that many integers, already in the registers of a function of the program. */
  readonly host: (label: string, callee: string, integers: number) => readonly string[];
  readonly numberFromDouble: string;
  /** Ends the program when it gets a `KIND_ADDRESS`. */
  readonly doubleFromValue: string;
  readonly textLength: string;
  readonly textByte: string;
}

/** What an entry asks of the module variables: how many were published, and the storage of those that must have a number. */
export interface Readiness { readonly published: { readonly label: string; readonly count: number } | null; readonly guarded: readonly string[] }

/** Where an entry goes with an argument the analysis did not count on. */
export type Elsewhere =
  | { readonly kind: "general"; readonly label: string }
  /** To the function of `emitWords`, which comes back to the entry: there is no general version. */
  | { readonly kind: "words"; readonly label: string };

export interface Machine {
  readonly registers: RegisterFile;
  /** The instructions of the function, without its label. */
  readonly emitFunction: (prefix: string, allocation: Allocation, symbols: Symbols) => string[];
  /**
   * The entry of `fn` for code outside the lane, with the general convention: Values in registers and then on the
   * stack, or the doubles that `abi` puts in floating-point registers. Goes to `other` with everything as it came
   * when an argument, or a module variable of `ready`, is not what the analysis took it for.
   */
  readonly emitEntry: (fn: NumericFunction, prefix: string, lane: string, other: Elsewhere, abi: F64FunctionAbi | undefined, ready: Readiness, symbols: Symbols) => string[];
  /**
   * For entries with no general version and up to `count` arguments, all numbers in registers: an integer kept as a double in the heap becomes a tagged
   * one, and the entry runs again. The program ends when no argument was such a number.
   */
  readonly emitWords: (count: number) => string[];
  /** Runs once, right after the declaration of the variable: only registers no value lives in change. */
  /** Counts, as published, as many variables as its argument (x0, %rax) says: those that a copy of the program never reads (ts-native-asm/thread-instance). */
  readonly emitAbsent: (ready: string, symbols: Symbols) => string[];
  readonly emitPublish: (variable: ModuleVariable, slot: string, raw: string | null, ready: string, prefix: string, symbols: Symbols) => string[];
}

/** `KIND_ADDRESS`: a pointer of C with more than 61 bits. */
export const KIND_NUMBER = 6, KIND_STRING = 5, KIND_ARRAY = 2, KIND_ADDRESS = 8;
export const NUMBER_PAYLOAD = 32;

export function kindOf(type: ValueType): number { return type === "string" ? KIND_STRING : KIND_ARRAY; }

export function hexBits(value: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0);
}

export interface Move { readonly from: string; readonly to: string }
/** The same moves in an order in which none reads what another wrote. `aside` is free, and of the kind of its argument. */
export function inOrder(moves: readonly Move[], aside: (register: string) => string): Move[] {
  const out: Move[] = [];
  let pending = moves.filter(({ from, to }) => from !== to);
  while (pending.length > 0) {
    const ready = pending.find((move) => !pending.some((other) => other.from === move.to));
    if (ready) {
      out.push(ready);
      pending = pending.filter((move) => move !== ready);
      continue;
    }
    // Only cycles are left: put one value aside.
    const { from } = pending[0]!, to = aside(from);
    out.push({ from, to });
    pending = pending.map((move) => (move.from === from ? { ...move, from: to } : move));
  }
  return out;
}
