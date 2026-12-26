import { console } from "native:console";
import { stringLength, stringCharCodeAt, stringSlice, stringFromCharCode as character, stringFromByte } from "native:string";
const text = "abc";
if (stringLength(text) !== 3 || stringCharCodeAt(text, 1) !== 98 || stringSlice(text, 1, 3) !== "bc") throw new Error("public string helper mismatch");
if (stringCharCodeAt(character(0), 0) !== 0 || stringCharCodeAt(character(255), 0) !== 255 || stringLength(character(255)) !== 1) throw new Error("octet conversion mismatch");
const accent = stringFromByte(195) + stringFromByte(167);
if (accent !== "ç" || accent.byteLength !== 2 || accent.length !== 1 || stringFromByte(255).byteAt(0) !== 255) throw new Error("raw byte mismatch");
console.log("NATIVE_STRING_PUBLIC_EXPORTS_PASS");
