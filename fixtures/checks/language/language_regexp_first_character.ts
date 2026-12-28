// Where a match can begin is found by the first character of each alternative: the same matches as the engine that tries every position.
import "native:string";
import { console } from "native:console";
const patterns: RegExp[] = [
  /a/g, /[^a]/g, /a+b/g, /(a|b)c/g, /(?:ab|ç)+/g, /(a*)b/g, /a?b/g, /^a/gm, /b$/gm, /\bA/gi, /(?=b)b/g, /(?<=a)b/g, /(?:)/g, /|a/g, /a||b/g,
  /(a)|(b)/g, /((a)|b)+c?/g, /(?:(a)|(b))\1/g, /[à-ü]+/gi, /[\u0300-\u036f]/g, /./g, /.b/gs, /\n./g, /a{2}/g, /a{0,2}c/g, /(?:a|(?:b|c)){2}/g, /\d+|\s+/g,
  /😀+/gu, /[^\w\s]/gu, /a/y, /a/gy, /(b+?)(a|c)/g, /É/gi, /(?<x>a|b)\k<x>/g, /(?!a)./g, /(?:a?)(b)/g,
];
let seed = 11;
function random(n: number): number { seed = (seed * 48271) % 2147483647; return seed % n; }
const letters = ["a", "a", "b", "c", "A", "B", " ", "\n", "1", "ç", "é", "É", "e\u0301", "-"];
const texts: string[] = ["", "a", "b"];
for (let i = 0; i < 24; i++) {
  let text = "";
  const size = random(14);
  for (let k = 0; k < size; k++) text += letters[random(letters.length)]!;
  texts.push(text);
}
// Without the u flag a character outside the BMP is one here and two halves in Node.
const wide = ["😀", "a😀😀b", "-😀 é"];
let number = 0;
for (const pattern of patterns) {
  let line = "/" + number + "/" + pattern.flags;
  number += 1;
  for (const text of pattern.unicode ? [...texts, ...wide] : texts) {
    pattern.lastIndex = 0;
    line += " " + text.replace(pattern, "<$&>").split("\n").join("~") + ";" + text.split(pattern).length + ";" + text.search(pattern);
    pattern.lastIndex = 0;
    for (let turn = 0; turn < 3; turn++) {
      const match = pattern.exec(text);
      line += match === null ? ",-" : "," + match.index + ":" + match.map((part) => part === undefined ? "?" : String(part.length)).join("/") + "@" + pattern.lastIndex;
      if (match !== null && match[0]!.length === 0) pattern.lastIndex += 1;
    }
  }
  // The whole line is long: its sum tells a difference, and printing `line` tells which.
  let sum = 7;
  for (let i = 0; i < line.length; i++) sum = (sum * 31 + line.charCodeAt(i)) % 1000000007;
  console.log("/" + (number - 1) + "/" + pattern.flags + " " + line.length + " " + sum);
}
console.log("LANGUAGE_REGEXP_FIRST_CHARACTER_DONE");
