// A field read or written through a structural type (an interface or a type
// literal) on an object of another layout: an Error (with a code added by the
// runtime), a class instance with an extra field first, a wider literal. The
// typed fast path holds only for the interface's own shape; other objects are
// read and written by name (KNOWN_ISSUES §178). Before, `error.message` read a
// neighbouring slot (0). Compared with Node.
import { console } from "native:console";
import fs from "native:fs";

interface ErrorLike {
  name: string;
  message: string;
  code?: string;
}

class Wide {
  extra: number;
  name: string;
  message: string;
  constructor() {
    this.extra = 7;
    this.name = "Wide";
    this.message = "from a class";
  }
}

function describe(error: ErrorLike): string {
  return error.name + "|" + error.message + "|" + error.code;
}

function rename(error: ErrorLike, message: string): void {
  error.message = message;
}

const literal: ErrorLike = { name: "Literal", message: "made here", code: "L1" };
console.log(describe(literal));
try {
  fs.readFileSync("/no/such/file");
} catch (error) {
  if (error instanceof Error) console.log(describe(error));
}
const plain = new Error("plain");
console.log(describe(plain));
const wide = new Wide();
console.log(describe(wide));
const wider = { before: 1, name: "Wider", after: 2, message: "a wider literal" };
console.log(describe(wider));

rename(wide, "renamed");
console.log(wide.message + " " + wide.extra);
rename(plain, "renamed error");
console.log(plain.message);
rename(literal, "renamed literal");
console.log(literal.message + " " + literal.code);
