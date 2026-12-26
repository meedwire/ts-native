import { console } from "native:console";
import { Buffer } from "native:buffer";

function equalNumber(actual: number, expected: number): void {
  if (actual !== expected) throw new Error("BUFFER_RUNTIME_STRING number");
}
function equalString(actual: string, expected: string): void {
  if (actual !== expected) throw new Error("BUFFER_RUNTIME_STRING text");
}
const text = Buffer.from("ping");
equalNumber(text.length, 4);
equalString(text.toString(), "ping");
const clone = Buffer.from(text);
equalNumber(clone.length, 4);
equalNumber(clone.readUInt8(3), 103);
const binary = Buffer.from([0, 128, 255]);
equalNumber(binary.length, 3);
equalNumber(binary.readUInt8(1), 128);
const empty = Buffer.from("");
equalNumber(empty.length, 0);
const joined = Buffer.concat([text, binary, empty]);
equalNumber(joined.length, 7);
equalNumber(joined.readUInt8(6), 255);
equalString(text.toString(), "ping");
console.log("BUFFER_RUNTIME_STRING_PASS");
