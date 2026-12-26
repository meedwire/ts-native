import { console } from "native:console";
import { stringFromCharCode as character, stringCharCodeAt } from "native:string";
const text = character(65);
console.log("NATIVE_STRING_ALIAS", stringCharCodeAt(text, 0));
