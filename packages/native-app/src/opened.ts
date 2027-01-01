// What the program was opened for. `native-background` has the system open it again with one of these words.
import "native:string";
import { argumentsOf } from "./arguments.ts";

/** What the system passes to the program that it opens for the queue; for a service, `SERVICE` and its name go after it. */
export const WOKEN = "--native-background";
/** What the word for a service starts with, in `opened`. */
export const SERVICE = "=";

/** `undefined` when a person opened the program; "" for the queue, and `SERVICE` with the written name for a service. */
export function opened(): string | undefined {
  return argumentsOf().find((one) => one === WOKEN || one.startsWith(WOKEN + SERVICE))?.slice(WOKEN.length);
}
