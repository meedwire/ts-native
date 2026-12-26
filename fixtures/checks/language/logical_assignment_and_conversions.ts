import { console } from "native:console";

// Logical assignment operators and the global conversion functions, with
// JavaScript's results. Checked line by line against Node.

let missing: number | undefined;
missing ??= 4;
let present: number | undefined = 1;
present ??= 9;
let zero = 0;
zero ||= 5;
let truthy = 3;
truthy &&= 7;
let falsy = 0;
falsy &&= 8;
console.log("logical assignment " + missing + " " + present + " " + zero + " " + truthy + " " + falsy);

interface Settings {
  retries?: number;
  name: string;
}
const settings: Settings = { name: "" };
settings.retries ??= 3;
settings.name ||= "default";
console.log("member logical assignment " + settings.retries + " " + settings.name);

console.log("String " + String(42) + " " + String(true) + " " + String(null) + " " + String(undefined) + " " + String("s") + " [" + String() + "]");
console.log("Number " + Number("42") + " " + Number("") + " " + Number("4.5") + " " + Number(true) + " " + Number(null) + " " + Number("x"));
console.log("Boolean " + Boolean(0) + " " + Boolean("a") + " " + Boolean("") + " " + Boolean(null) + " " + Boolean(1));
console.log("parseInt " + parseInt("42px") + " " + parseInt("  -17") + " " + parseInt("ff", 16) + " " + parseInt("0x1A") + " " + parseInt("x") + " " + parseInt("101", 2));
console.log("parseFloat " + parseFloat("3.25abc") + " " + parseFloat(".5") + " " + parseFloat("-2e3") + " " + parseFloat("abc"));
console.log("isNaN " + isNaN(NaN) + " " + isNaN(1) + " isFinite " + isFinite(1) + " " + isFinite(Infinity));
console.log("Number statics " + Number.isInteger(3) + " " + Number.isInteger(3.5) + " " + Number.isNaN(NaN) + " " + Number.isFinite(2) + " " + Number.parseInt("12"));
console.log("Math " + Math.abs(-3) + " " + Math.round(2.5) + " " + Math.round(-2.5) + " " + Math.trunc(-4.7) + " " + Math.sign(-2) + " " + Math.sign(0) + " " + Math.max(1, 9, 3) + " " + Math.min(4, 2));
console.log("LOGICAL_ASSIGNMENT_AND_CONVERSIONS_DONE");
