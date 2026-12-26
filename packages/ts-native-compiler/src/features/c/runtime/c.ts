/** What the functions that `generate.ts` writes share: a value that C would cut or misread stops here. */
import "native:string";
import type { ptr } from "native:ffi";
import { mem } from "native:mem";
import { wholeOf } from "../../native-object/runtime/whole.ts";

export function cWholeIn(value: number, least: number, most: number): number {
  if (!Number.isInteger(value) || value < least || value > most) throw new RangeError("c: " + value + " is not a whole number from " + least + " to " + most);
  return value;
}
export function cTextIn(text: string): string {
  if (text.byteIndexOf("\0") >= 0) throw new TypeError("c: a text of C ends at the first zero, and this one has more after it");
  return text;
}
export function cTextOrNothingIn(text: string | null): string | null { return text === null ? null : cTextIn(text); }

export function cWholeOut(value: ptr, signed: boolean, what: string): number {
  const whole = wholeOf(value, signed);
  if (whole === null) throw new RangeError("c: " + what + " answered an integer that a number cannot hold");
  return whole;
}
export function cPlaceOut(value: ptr): ptr | null { return mem.addr(value) === 0 ? null : value; }
