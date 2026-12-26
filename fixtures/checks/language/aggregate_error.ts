// AggregateError: errors (the iterable's values, an array or a string's
// characters), the message, instanceof, an empty list and V8's TypeError for a
// value that is not iterable. Compared with Node.
import { console } from "native:console";
import "native:string";

const inner = [new Error("a"), new TypeError("b")];
const error = new AggregateError(inner, "all failed");
const first: unknown = error.errors[0];
console.log(error.name + ": " + error.message + " errors=" + error.errors.length + " first=" + (first instanceof Error ? first.message : "?"));
console.log("instanceof Aggregate " + (error instanceof AggregateError) + " Error " + (error instanceof Error) + " TypeError " + (error instanceof TypeError));
const empty = new AggregateError([]);
const chars = new AggregateError("aé");
console.log("chars " + chars.errors.length);
console.log("empty [" + empty.message + "] " + empty.errors.length);
try {
  // @ts-expect-error: a number is not iterable on purpose
  new AggregateError(5, "x");
} catch (thrown) {
  if (thrown instanceof TypeError) console.log("TypeError " + thrown.message);
}
