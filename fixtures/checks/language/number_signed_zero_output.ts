import { console } from "native:console";
import { JSON } from "native:json";

function negate(value: number): number { return -value; }
function unknownValue(value: number): unknown { return value; }
const zero = negate(0);
console.log(zero);
const text = `${zero}`;
console.log(text);
console.log(`DIRECT:${zero}`);
const hidden = unknownValue(zero);
console.log(hidden);
console.log(`HIDDEN:${hidden}`);
console.log("left:" + zero, zero + ":right");
console.log(JSON.stringify(zero));
console.log("NUMBER_SIGNED_ZERO_OUTPUT_PASS");
