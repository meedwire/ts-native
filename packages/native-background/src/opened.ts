// What the program was opened for, and the name of a service as that says it.
import "native:string";

export { opened, SERVICE } from "@meedwire/native-app/opened";

/** An expression for these would bring all that reads one to every app that uses the package. */
const PLAIN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

/** `name` in letters that are the same in an argument, in the name of a file and in the one of a task. */
export function writtenName(name: string): string {
  return Array.from(name, (letter) => PLAIN.includes(letter) ? letter : "." + (letter.codePointAt(0) ?? 0).toString(16) + ".").join("");
}
