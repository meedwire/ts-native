import { console } from "native:console";

// "text" + value coerces every value kind at runtime; branch targets such as
// true and null must materialize their own literal.
class Flags {
  on: boolean;
  off: boolean;
  constructor() { this.on = true; this.off = false; }
}
function viaUnknown(value: unknown): string { return "=" + value; }
const flags = new Flags();
const copy: boolean = flags.on;
const literal = { yes: true, no: false };
const parts = [
  "on" + flags.on, "off" + flags.off, "copy" + copy, "yes" + literal.yes, "no" + literal.no,
  viaUnknown(true), viaUnknown(false), viaUnknown(null), viaUnknown(undefined), viaUnknown(7), viaUnknown("s"),
];
let joined = "";
for (let i = 0; i < parts.length; i++) joined += parts[i] + ",";
if (joined !== "ontrue,offfalse,copytrue,yestrue,nofalse,=true,=false,=null,=undefined,=7,=s,") {
  throw new Error("CONCAT_COERCION " + joined);
}
console.log("CONCAT_VALUE_COERCION_PASS");
