// A number that C answers in single precision arrives whole, and so does one that goes in.
import { console } from "native:console";
import { foreign } from "native:ffi";
import type { f32 } from "native:ffi";

const libm = foreign.lib("m");
const root = libm.fn<(value: f32) => f32>("sqrtf");
const larger = libm.fn<(a: f32, b: f32) => f32>("fmaxf");

console.log(root(0.25), root(2.25), root(16), larger(-1.5, -0.125), larger(3, 7.75));
let sum = 0;
for (let i = 0; i < 4; i += 1) sum += root(i * i) / 2;
console.log(sum);
