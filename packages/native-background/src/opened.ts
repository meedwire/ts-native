// What the program was opened for.
import "native:string";
import { argumentsOf } from "./arguments.ts";
import { WOKEN } from "./woken.ts";

/** What the word for a service starts with, in `opened`. */
export const SERVICE = "=";
/** An expression for these would bring all that reads one to every app that uses the package. */
const PLAIN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

/** `undefined` when a person opened the program; "" for the queue, and `SERVICE` with the written name for a service. */
export function opened(): string | undefined {
  return argumentsOf().find((one) => one === WOKEN || one.startsWith(WOKEN + SERVICE))?.slice(WOKEN.length);
}
/** `name` in letters that are the same in an argument, in the name of a file and in the one of a task. */
export function writtenName(name: string): string {
  return Array.from(name, (letter) => PLAIN.includes(letter) ? letter : "." + (letter.codePointAt(0) ?? 0).toString(16) + ".").join("");
}
