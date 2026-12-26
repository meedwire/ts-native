/**
 * Canonical low-tagged Value ABI constants shared by runtime/emitter layers.
 */

export const VALUE_TAG_MASK = 0x7;
export const VALUE_REF_TAG = 0x0;
export const VALUE_INT_TAG = 0x1;
export const VALUE_IMM_TAG = 0x2;
export const VALUE_INT_SHIFT = 3;

export const VALUE_UNDEFINED = 0x02;
export const VALUE_NULL = 0x0a;
export const VALUE_FALSE = 0x12;
export const VALUE_TRUE = 0x1a;
export const VALUE_NAN = 0x22;
export const VALUE_POS_INFINITY = 0x2a;
export const VALUE_NEG_INFINITY = 0x32;

export function boxIntImmediate(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`[value-core] cannot box non-integer immediate: ${value}`);
  }
  return value * 8 + VALUE_INT_TAG;
}

