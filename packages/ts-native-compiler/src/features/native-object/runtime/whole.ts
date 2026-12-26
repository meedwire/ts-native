/** An integer of 64 bits that the system answered, as a number: the word comes as a `ptr`, because it may not fit in one. */
import { foreign } from "native:ffi";
import type { isize, ptr } from "native:ffi";
import { mem } from "native:mem";

// `ldiv` answers two words, and the first is the quotient: the upper half says whether it fits before the word becomes a number.
const wholeQuotient = foreign.lib("c").fn<(value: ptr, by: isize) => ptr>("ldiv");
const WHOLE_LARGEST = Number.MAX_SAFE_INTEGER, WHOLE_HALF = 4294967296, WHOLE_UPPER = 2097152;

/** null when a number cannot hold it. */
export function wholeOf(value: ptr, signed: boolean): number | null {
  const upper = mem.addr(wholeQuotient(value, WHOLE_HALF));
  if (upper >= WHOLE_UPPER || upper <= -WHOLE_UPPER) return null;
  const whole = mem.addr(value);
  return whole >= (signed ? -WHOLE_LARGEST : 0) ? whole : null;
}
