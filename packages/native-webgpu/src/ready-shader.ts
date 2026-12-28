// Shaders translated before the program was built, to what the backend of the target takes: SPIR-V, or the DXBC of Direct3D. Reading WGSL and
// writing SPIR-V takes tens of ms on a cheap phone and leaves megabytes of garbage, the compiler of Direct3D takes seconds, and the shaders of a
// program do not change: whoever has the words says so once, and a module with that source is not even read. What an entry has no words for is
// translated as always.
import { mem } from "native:mem";
import type { EntryPointInfo } from "./wgsl/reflect.ts";

// WORDS are the bytes of the module in base64, without padding.
export interface ReadyStage { info: EntryPointInfo; words: string }
interface ReadyShader { code: string; stages: ReadyStage[] }

const READY_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const readyShaders: ReadyShader[] = [];

export function addReadyShader(code: string, stages: ReadyStage[]): void {
  for (const known of readyShaders) if (known.code === code) return;
  readyShaders.push({ code, stages });
}
export function readyStagesOf(code: string): ReadyStage[] {
  for (const known of readyShaders) if (known.code === code) return known.stages;
  return [];
}
export function readyBytes(words: string): number { return Math.floor(words.length * 3 / 4); }
export function writeReadyWords(words: string, to: number): void {
  const digits: number[] = [];
  for (let i = 0; i < 128; i++) digits.push(0);
  for (let i = 0; i < 64; i++) digits[READY_DIGITS.charCodeAt(i)] = i;
  const bytes = readyBytes(words);
  for (let i = 0, at = 0; at < bytes; i += 4, at += 3) {
    const group = digits[words.charCodeAt(i)]! << 18 | digits[words.charCodeAt(i + 1)]! << 12 | (i + 2 < words.length ? digits[words.charCodeAt(i + 2)]! << 6 : 0) | (i + 3 < words.length ? digits[words.charCodeAt(i + 3)]! : 0);
    mem.writeU8(to, at, group >>> 16);
    if (at + 1 < bytes) mem.writeU8(to, at + 1, group >>> 8 & 255);
    if (at + 2 < bytes) mem.writeU8(to, at + 2, group & 255);
  }
}
