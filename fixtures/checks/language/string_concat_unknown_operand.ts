import { console } from "native:console";

// `a + n + s` where `a` is a property (type not proven by the emitter), `n` a
// number and `s` a string: JavaScript adds left to right, so `">" + 1 + "q"`
// is ">1q". The emitter typed `a + n` as a number when one side was unknown and
// printed "nanq". Checked against Node.

class Logger {
  prefix = ">";
  count = 2;
  fields(x: string): string {
    return this.prefix + this.count + x;
  }
  local(x: string, y: string[]): string {
    const p = this.prefix;
    return p + y.length + x;
  }
  grouped(x: string, y: string[]): string {
    return (this.prefix + y.length) + x;
  }
}
interface Box {
  prefix: string;
}
function param(b: Box, y: string[], x: string): string {
  return b.prefix + y.length + x;
}
const logger = new Logger();
console.log("fields " + logger.fields("q"));
console.log("local " + logger.local("q", ["a"]));
console.log("grouped " + logger.grouped("q", ["a"]));
console.log("param " + param({ prefix: ">" }, ["a"], "q"));
const total: number = 1 + 2 + 3;
console.log("numeric " + total);
console.log("STRING_CONCAT_UNKNOWN_OPERAND_DONE");
