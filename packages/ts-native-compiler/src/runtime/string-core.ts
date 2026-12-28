/**
 * Canonical String heap-object helpers for the low-tagged Value model.
 */
import { HeapKind } from "./core-types.ts";
import { boxIntImmediate } from "./value-core.ts";

export const STRING_FLAG_STATIC_UTF8_CSTR = 1;
/** The text may hold half of a surrogate pair, stored as three bytes (ED A0..BF xx, as in WTF-8). */
export const STRING_FLAG_HAS_SURROGATE = 2;
/** Only one variable holds this text, and what is added to it goes at its end (`ntsc_string_append`). Never seen outside that variable. */
export const STRING_FLAG_GROWING = 4;

interface StringCoreAsm {
  addData(value: string): string;
  addCustomData(chunk: string): void;
  loadGlobalAddress(dst: string, label: string): void;
  temp(): string;
}

interface StringCoreContext {
  asm: StringCoreAsm;
  labelCounter: number;
  staticStringObjects: Map<string, StaticStringObjectMeta>;
  staticUtf8CStrings?: Map<string, StaticUtf8CStringMeta>;
}

export interface StaticStringObjectMeta {
  objectLabel: string;
  dataLabel: string;
  len: number;
  byteLen: number;
}

export interface StaticUtf8CStringMeta {
  dataLabel: string;
  byteLength: number;
}

/** Half of a surrogate pair takes three bytes, the same as the U+FFFD that TextEncoder writes in its place. */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function getOrCreateStaticStringObject(
  ctx: StringCoreContext,
  value: string,
): StaticStringObjectMeta {
  const cached = ctx.staticStringObjects.get(value);
  if (cached) return cached;

  // Two counts: `length` in UTF-16 units, as in JavaScript, and the size in bytes of the UTF-8 text. They are the same
  // number exactly when the text is ASCII, and that is how the runtime takes the direct path to a character.
  const byteLen = utf8ByteLength(value);
  const len = value.length;
  const dataLabel = ctx.asm.addData(value);
  const objectLabel = `.L_ntsc_static_string_${ctx.labelCounter++}`;
  const boxedLen = boxIntImmediate(len);
  ctx.asm.addCustomData([
    ctx.asm.dataSlotAlign(),
    `${objectLabel}:`,
    ctx.asm.dataSlotInt(HeapKind.String),
    // Half of a pair is not UTF-8: that text takes the copying path to foreign code, which replaces it.
    ctx.asm.dataSlotInt(value.isWellFormed() ? STRING_FLAG_STATIC_UTF8_CSTR : STRING_FLAG_HAS_SURROGATE),
    ctx.asm.dataSlotInt(0),
    ctx.asm.dataSlotInt(byteLen),
    ctx.asm.dataSlotInt(boxedLen),
    ctx.asm.dataSlotPtr(dataLabel),
  ].join("\n"));

  const meta: StaticStringObjectMeta = { objectLabel, dataLabel, len, byteLen };
  ctx.staticStringObjects.set(value, meta);
  return meta;
}

export function emitStaticStringValue(
  ctx: StringCoreContext,
  value: string,
): string {
  const reg = ctx.asm.temp();
  emitStaticStringInto(ctx, reg, value);
  return reg;
}

/** Loads the static String object for `value` into `reg`, without a pool temp. */
export function emitStaticStringInto(
  ctx: StringCoreContext,
  reg: string,
  value: string,
): void {
  const meta = getOrCreateStaticStringObject(ctx, value);
  ctx.asm.loadGlobalAddress(reg, meta.objectLabel);
}

