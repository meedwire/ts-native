// What Swift and Kotlin see of a library: `total.swift` and `Total.kt` call each of these.
import "native:string";
import { setTimeout } from "native:timers";
import { abi } from "native:ffi";
import type { f32, i32, u32 } from "native:ffi";

const started: string[] = ["ready"];
setTimeout(() => { started.push("timer"); }, 1);

/** The sum of the prices. */
export function total(prices: number[]): number {
  let sum = 0;
  for (const price of prices) sum += price;
  return sum;
}
export function whole(value: i32, positive: u32, half: f32): i32 { return value + positive + half * 2; }
export function broken(): i32 { return 1.5; }
export function isEven(value: number): boolean { return value % 2 === 0; }
export function greeting(name: string, times?: number): string { return `Olá, ${name}!`.repeat(times ?? 1); }
export function first(names: string[]): string | null { return names[0] ?? null; }
export function initials(names: string[] | null): string[] { return names === null ? ["nobody"] : names.map((name) => name.slice(0, 1)); }
export function reversed(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) out[i] = bytes[bytes.length - 1 - i] ?? 0;
  return out;
}
export function half(value: number | null): number | null { return value === null ? null : value / 2; }
export function opposite(value: boolean | undefined): boolean | undefined { return value === undefined ? undefined : !value; }
export function doubled(list: number[]): number[] { return list.map((one) => one * 2); }
export function log(): string[] { return started; }
export function many(a: string, b: string, c: string, d: string, e: number, f: string, g: boolean): string { return [a, b, c, d, String(e), f, String(g)].join("|"); }
/**
 * The number that a text says.
 * @throws when it says none
 */
export function parse(text: string): number {
  const value = Number(text);
  if (Number.isNaN(value)) throw new Error(`não é um número: ${text}`);
  return value;
}
/** @throws */
export function parseNames(text: string): string[] {
  if (text === "") throw new Error("vazio");
  return text.split(",");
}
export interface Price { value: number }
export const TAX = 0.1;
export function priced(price: Price): number { return price.value; }
function total_raw(a: i32, b: i32): i32 { return a + b; }
abi.c(total_raw);
