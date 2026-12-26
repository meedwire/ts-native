#!/usr/bin/env bun
/**
 * Writes the slots of `foreign.table("jni")` from the `jni.h` of the NDK. The members with `...` or a `va_list` stay
 * out: whoever calls through the table passes the values as an array (the names that end in `A`).
 *
 *   bun scripts/android/generate-jni-table.ts <jni.h>
 */
import { resolve } from "node:path";

const header = process.argv[2];
if (header === undefined) throw new Error("usage: generate-jni-table.ts <jni.h>");
const text = (await Bun.file(header).text()).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
const entries: string[] = [];
// JavaVM and JNIEnv have a table each, and no name in both.
for (const [table, places] of [["JNIInvokeInterface", 8], ["JNINativeInterface", 233]] as const) {
  const start = text.indexOf(`struct ${table} {`);
  let slot = 0;
  for (const member of text.slice(start, text.indexOf("\n};", start)).split(";")) {
    const name = /void\*\s+reserved\d/.test(member) ? "" : /\(\*\s*(\w+)\s*\)\s*\(/.exec(member)?.[1];
    if (name === undefined) continue;
    if (name !== "" && !/\.\.\.|va_list/.test(member)) entries.push(`  ${name}: { slot: ${slot} },`);
    slot += 1;
  }
  if (slot !== places) throw new Error(`${table} has ${places} places, and ${slot} were read`);
}

const target = resolve(import.meta.dir, "../../packages/ts-native-compiler/src/features/ffi/jni-table.generated.ts");
await Bun.write(target, `/** Written by scripts/android/generate-jni-table.ts from the jni.h of the NDK. Do not edit. */
export const GENERATED_JNI_TABLE_ENTRIES: Record<string, { slot: number }> = {
${entries.join("\n")}
};
`);
console.log(entries.length, "entries");
