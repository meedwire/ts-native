import { console } from "native:console";

// Every string `+` / `+=` must read its own operands whatever register pressure
// the surrounding code leaves (ARMv7 has three var regs and four pool temps):
// class fields, object properties, computed keys, indexed elements, template
// literals, nested call arguments and operands of every primitive type.

class Log {
  text: string;
  count: number;
  constructor() {
    this.text = "";
    this.count = 0;
  }
  add(part: string): void {
    this.text += part;
    this.count += 1;
  }
  addNumber(value: number): void {
    this.text += value;
  }
  addFlag(flag: boolean): void {
    this.text += flag;
  }
}

function check(label: string, actual: string, expected: string): void {
  if (actual !== expected) {
    console.log("STRING_CONCAT_MISMATCH " + label + " [" + actual + "] != [" + expected + "]");
    throw new Error(label);
  }
}

function joinStringNumber(a: string, b: number): string {
  return a + b;
}

function joinNumberString(a: number, b: string): string {
  return a + b;
}

function pair(left: string, right: string): string {
  return left + "/" + right;
}

const log = new Log();
log.add("a ");
log.add("b ");
log.addNumber(7);
log.addNumber(2.5);
log.addNumber(-3);
log.addFlag(true);
check("class-field", log.text, "a b 72.5-3true");

const holder = { text: "", n: 1 };
holder.text += "o ";
holder.text += holder.n;
holder.text += " " + holder.n + " " + (holder.n + 1);
check("object-property", holder.text, "o 1 1 2");

const table: Record<string, string> = { k: "x" };
const key = "k";
table[key] += "y";
table[key] += 3;
check("computed-key", table[key]!, "xy3");

const words: string[] = ["ab"];
words[0] += "cd";
words[0] += 0;
check("indexed", words[0]!, "abcd0");

let local = "";
local += "p";
local += 1;
local += false;
check("local", local, "p1false");

check("mixed", "" + joinStringNumber("x", 3) + joinNumberString(4, "y") + joinStringNumber("", 2.5), "x34y2.5");

const missing: string | null = null;
check("null-operand", "n=" + missing, "n=null");

check(
  "template",
  `${log.count}|${holder.text}|${2.5}|${true}|${words[0]}|${joinNumberString(1, "z")}`,
  "2|o 1 1 2|2.5|true|abcd0|1z",
);

check("nested-args", pair(holder.text + "!", log.text + "?"), "o 1 1 2!/a b 72.5-3true?");

const chain = log.text + "-" + holder.text + "-" + table[key] + "-" + words[0] + "-" + local;
check("chain", chain, "a b 72.5-3true-o 1 1 2-xy3-abcd0-p1false");

console.log("STRING_CONCAT_OPERANDS_PASS");
