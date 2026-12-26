import { console } from "native:console";
import { inspect } from "native:util";
import "native:string";

// Extra own properties on a built-in Error (`e.code = ...`, Object.assign): read back,
// Object.keys, `in`and util.inspect (JSON.stringify of an Error is not Strong), as Node does. Checked against Node.

interface CodedError extends Error {
  code?: string;
  errno?: number;
}

function describe(label: string, e: CodedError): void {
  console.log(label + " code=" + e.code + " keys=" + Object.keys(e).join(",") + " in=" + ("code" in e));
}

const plain: CodedError = new Error("x");
describe("before", plain);
plain.code = "E_X";
plain.errno = -2;
describe("error", plain);

const typed: CodedError = new TypeError("t");
typed.code = "E_T";
describe("type", typed);

const ranged: CodedError = new RangeError("r");
ranged.code = "E_R";
describe("range", ranged);

const assigned: CodedError = Object.assign(new Error("a"), { code: "E_A" });
describe("assign", assigned);

class Sub extends Error {
  extra = 1;
}
const sub: CodedError & Sub = new Sub("s");
sub.code = "E_S";
// A subclass of Error lists its own message/name keys (the prelude base sets them as ordinary fields): not compared.
console.log("sub code=" + sub.code + " in=" + ("code" in sub) + " extra=" + ("extra" in sub));

const overwrite: CodedError = new Error("o");
overwrite.code = "FIRST";
overwrite.code = "SECOND";
describe("overwrite", overwrite);

plain.stack = String(plain);
console.log(inspect(plain));
