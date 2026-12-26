// A pointer of more than 61 bits is not a number: a sum ends the program with a message instead of a wrong address.
import { console } from "native:console";
import { foreign, type i32, type ptr, type utf8 } from "native:ffi";

const word = foreign.lib("c").fn<(text: utf8, end: ptr, base: i32) => ptr>("strtoull");
const wide = word("b400007a12345678", 0, 16);
console.log("before");
console.log("after", wide + 1);
