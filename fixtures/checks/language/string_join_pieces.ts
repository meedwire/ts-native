// A sum of three or more texts is one text made once: order of evaluation and conversion, halves of a pair, empty pieces, many pieces.
import "native:string";
import { console } from "native:console";
const order: string[] = [];
class Loud { constructor(readonly name: string) {} toString(): string { order.push("to " + this.name); return "<" + this.name + ">"; } }
function make(name: string): Loud { order.push("make " + name); return new Loud(name); }
function text(value: string): string { order.push("text " + value); return value; }
function show(value: string): void { console.log(value.length, value); }
const n: number = order.length + 3, half: number = n / 2, yes: boolean = n === 3;
const none: string = "", accent = "é", face = "😀";
show(n + n + "x" + n + n);
show("a" + (n + half) + yes + null + undefined + half);
show(none + none + none); show(none + "só" + none); show("" + n + none + "");
show(accent + "/" + face + "?" + accent + "-" + face + "+" + accent + "." + n);
const high = face.slice(0, 1), low = face.slice(1);
show(high + low + "."); show("." + high + low); show(high + none + low); show(`${high}${low}!`);
console.log((high + low + "x").codePointAt(0) ?? 0, (high + "x" + low).charCodeAt(0));
show("" + make("a") + make("b") + make("c")); show(make("d") + "-" + make("e") + text("f")); show(`${make("g")}/${make("h")}${text("i")}`);
console.log(order.join(","));
let captured = "k"; const add = (more: string): string => { captured = captured + more + "/" + captured + more; return captured; };
show(add("1")); show(add("2"));
let out = ""; for (let i = 0; i < 40; i += 1) { out += i + "," + out.length + ";" + accent; } show(out);
const w = "abc"; show(w + w + w + w + w + w + w + w + w + w + w + w + w); show(`${n}`); show(`${n}px`); show(`${w}`); show(``); show(`a${"b"}c${w}`);
let kept = ""; const all: string[] = []; for (let i = 0; i < 20000; i += 1) { kept = "[" + i + ":" + (i % 7) + "]"; if (i % 5000 === 0) all.push(kept); } show(all.join(""));
console.log("STRING_JOIN_PIECES_DONE");
