// `String`/`Number`/`Boolean` as the language has them: conversion functions (called, passed as values, `typeof`)
// and never as wrapper objects, so `x instanceof String|Number|Boolean` is false for every value and keeps the
// operand's effects. Compared with Node (there is no `new String(...)`: the strict check rejects it).
import { console } from "native:console";
import "native:string";

let ticks = 0;
function tick(): unknown {
  ticks++;
  return "s";
}

function kinds(x: unknown): string {
  return "" + (x instanceof String) + (x instanceof Number) + (x instanceof Boolean);
}

console.log("call " + String(12) + String("a") + String(true) + String(null) + String(undefined) + Number("7") + Number("") + Boolean(0) + Boolean("x"));
console.log("map " + [1, 2.5, true].map(String).join("|") + " " + ["3", "4.5"].map(Number).join(",") + " " + [0, 1, "", "a", null].filter(Boolean).length);
console.log("typeof " + typeof String + " " + typeof Number + " " + typeof Boolean);
console.log("instanceof " + kinds("a") + " " + kinds(1) + " " + kinds(true) + " " + kinds(null));
console.log("effects " + (tick() instanceof String) + " " + (tick() instanceof Number) + " ticks " + ticks);
