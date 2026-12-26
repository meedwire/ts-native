/** The slots of `foreign.table("jni")`, by name. The data comes from the NDK (scripts/android/generate-jni-table.ts). */
import { GENERATED_JNI_TABLE_ENTRIES } from "./jni-table.generated.ts";

export interface JniTableEntry {
  slot: number;
}

export function resolveJniTableEntry(symbol: string): JniTableEntry | null {
  return GENERATED_JNI_TABLE_ENTRIES[symbol] ?? null;
}
