/** What the runtime writes before it ends the program, for a value that no number holds. */
export const WIDE_POINTER_MESSAGE = "[runtime] a pointer of C with more than 61 bits is not a number: give it to native:mem or to C, whole";
export const WIDE_POINTER_MESSAGE_BYTES = WIDE_POINTER_MESSAGE.length + 1;
