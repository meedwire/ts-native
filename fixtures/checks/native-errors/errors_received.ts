// The "Received ..." of ERR_INVALID_ARG_TYPE, as Node's determineSpecificType
// writes it, from one shared runtime (native:errors) for path, fs, net and
// buffer: numbers (0, -0, NaN, Infinity), booleans, an anonymous function,
// arrays, buffers and objects. A named function would print its name; the ntsc
// has no Function#name yet (KNOWN_ISSUES §174). Compared with Node.
import path from "native:path";
import fs from "native:fs";
import net from "native:net";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";

function message(run: () => void): string {
  try {
    run();
    return "no error";
  } catch (error) {
    if (error instanceof Error) {
      const at = error.message.indexOf("Received");
      return (error as Error & { code?: string }).code + " " + (at >= 0 ? error.message.slice(at) : error.message);
    }
    return "not an Error";
  }
}

const values: unknown[] = [0, -0, 42, NaN, Infinity, -Infinity, true, false, null, [1, 2], { a: 1 }, Buffer.from("x"), (): void => {}];
let index = 0;
while (index < values.length) {
  const value = values[index];
  // @ts-expect-error: invalid on purpose, the error is what is printed.
  console.log("path " + message((): void => { path.join(value); }));
  index += 1;
}
// @ts-expect-error: invalid on purpose.
console.log("path long " + message((): void => { path.basename("x", 12345678901234567890); }));
// @ts-expect-error: invalid on purpose.
console.log("fs " + message((): void => { fs.readFileSync(true); }));
// @ts-expect-error: invalid on purpose.
console.log("net " + message((): void => { net.isIP(); }));
// @ts-expect-error: invalid on purpose.
console.log("buffer " + message((): void => { Buffer.from(42); }));
