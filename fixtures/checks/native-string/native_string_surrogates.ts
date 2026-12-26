// Half of a surrogate pair: cut, joined again by every way of putting text together, compared and written.
import { console } from "native:console";
import { JSON } from "native:json";
import { Buffer } from "native:buffer";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";

const codes = (text: string): string => {
  let out = "";
  for (let i = 0; i < text.length; i++) out += (i === 0 ? "" : ",") + text.charCodeAt(i).toString(16);
  return out + " (" + text.length + ")";
};

const smile = "🙂", high = smile.charAt(0), low = smile.charAt(1);
console.log("halves", codes(high), codes(low), codes(smile), codes("\ud83d"), codes("\ude42"));

const joined: string[] = [
  high + low,
  `${high}${low}`,
  [high, low].join(""),
  [smile.slice(0, 1), smile.slice(1)].join(""),
  String.fromCharCode(0xd83d, 0xde42),
  String.fromCharCode(0xd83d) + String.fromCharCode(0xde42),
  smile.split("").join(""),
  low.padStart(2, high),
  high.padEnd(2, low),
  "a🙂".substring(0, 2).slice(1) + "🙂b".substring(1, 2),
];
for (const text of joined) console.log(codes(text), text === smile, Buffer.from(text).length, text);

const crossed = (low + high).repeat(3);
console.log("repeat", codes(crossed), crossed.indexOf(smile), crossed.lastIndexOf(smile), crossed.split(smile).length);
let grown = "";
for (let i = 0; i < 4; i++) { grown += high; grown += low; grown += "é"; }
console.log("grown", grown.length, grown === (smile + "é").repeat(4), grown);
console.log("kept apart", codes(high + "x" + low), codes(low + high), codes(high + high + low + low));

const seen = new Map<string, number>();
seen.set(smile, 1);
seen.set(high, 2);
console.log("keys", seen.get(high + low), seen.get(joined[2]!), seen.get(smile.charAt(0)), seen.has(low), new Set<string>(joined).size);

// JavaScript orders text by code unit: an emoji comes before U+E000 to U+FFFF, and halves sit between them.
const ordered = ["～", smile, "\ue000", "\ud7ff", high, low, "é", "z", "🙃", high + "x", "\ud83e", "\uffff", "", "🙂a", "日本", "日"];
let table = "";
for (const left of ordered) {
  for (const right of ordered) table += left < right ? "<" : left > right ? ">" : left <= right && left >= right ? "=" : "?";
  table += " ";
}
console.log("order", table);
console.log("sorted", ordered.slice().sort().map((text) => codes(text)).join(" | "));

console.log("json", JSON.stringify(high), JSON.stringify(low + "é" + high), JSON.stringify([smile, "a" + low]));
console.log("parse", codes(JSON.parse<string>('"\\ud83d"')), codes(JSON.parse<string>('"\\ud83d\\ude42"')), codes(JSON.parse<string>('"\\ude42x\\ud83d"')));
console.log("written", high, "[" + low + "]", Buffer.from(high).toString("hex"), Buffer.byteLength("a" + low), new TextEncoder().encode(high + "é").join(","));

const mixed = "a🙂é日\ud83db";
console.log("walk", [...mixed].map((letter) => codes(letter)).join(" "));
let letters = 0;
for (const letter of mixed) letters = letters * 10 + letter.length;
console.log("for of", letters);
const cuts: string[] = [];
for (let from = -1; from <= mixed.length; from++) for (let to = from; to <= mixed.length + 1; to++) cuts.push(codes(mixed.slice(from, to)));
console.log("slices", cuts.join(" "));
console.log("search", mixed.indexOf(low), mixed.indexOf(high), mixed.lastIndexOf(high), mixed.indexOf("é", 3), mixed.indexOf("é", 4), mixed.lastIndexOf("a", 0), mixed.includes("日"),
  mixed.startsWith(low, 2), mixed.startsWith("é", 3), mixed.endsWith("b"), mixed.endsWith("🙂", 3), mixed.endsWith(high, 2), mixed.indexOf("", 4), mixed.lastIndexOf(""));
console.log("replace", codes(mixed.replaceAll(high, "")), codes(smile.replace(low, "-")), "é日".replaceAll("", "."), codes(smile.replaceAll("", ".")));
console.log("at", codes(mixed.at(1)!), codes(mixed.at(-2)!), codes(mixed.at(-1)!), mixed.at(99), mixed.charAt(99) === "", mixed.charCodeAt(99), mixed.charCodeAt(-1));
console.log("case", codes("straße".toUpperCase()), "AÇÃO".toLowerCase().length, codes(("é" + high).toUpperCase()));
console.log("pad", "é".padStart(4, "🙂"), codes("é".padStart(4, "🙂")), codes("é".padEnd(2, "🙂")), "日".padEnd(3, "é"));
