/**
 * `string.normalize` in the four forms, as Node: every code point of Unicode (each block of 4096 gives one sum per form), marks in every order,
 * the syllables of Hangul, halves of a surrogate pair and a form that does not exist.
 */
import { console } from "native:console";
import "native:string";

const forms = ["NFC", "NFD", "NFKC", "NFKD"];

function sum(text: string, from: number): number {
  let out = from;
  for (let i = 0; i < text.length; i += 1) out = (out * 31 + text.charCodeAt(i)) % 1000003;
  return out;
}

function letters(text: string): string {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += 1) out.push(text.charCodeAt(i).toString(16));
  return out.join(" ");
}

// Names and items of a menu, as they come from a keyboard, from a file name of macOS and from a form.
for (const text of ["Açaí", "Ac\u0327ai\u0301", "Pão de queijo", "²", "½", "ŀ", "ﬁlé", "Ångström", "A\u030angstro\u0308m", "Dvor\u030ca\u0301k", "Ｐｉｚｚａ",
  "🍺 Bar", "각", "\u1100\u1161\u11a8", "\u1e9b\u0323", "a\u0301\u0323", "ä\u0323", "가\u11a8", "หนังสือ", "हिन्दी", "\u0958", "\u2126", "豈", "\u{2f800}", "\u{1d15e}", ""]) {
  console.log(text + " | " + forms.map((form) => letters(text.normalize(form))).join(" | "));
}
console.log(String("Açaí".normalize() === "Ac\u0327ai\u0301".normalize("NFC")), String("Açaí".normalize("NFD").length), "Açaí".normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

const half = "a" + "😀".slice(0, 1) + "\u0301";
console.log(String(half.normalize("NFC").length), String((half.normalize("NFD") + "😀".slice(1)).length));

for (let block = 0; block < 0x110; block += 1) {
  const sums = [0, 0, 0, 0];
  for (let page = 0; page < 16; page += 1) {
    let text = "";
    for (let i = 0; i < 256; i += 1) {
      const code = block * 4096 + page * 256 + i;
      if (code < 0xd800 || code > 0xdfff) text += String.fromCodePoint(code) + "|";
    }
    for (let form = 0; form < 4; form += 1) sums[form] = sum(text.normalize(forms[form] ?? ""), sums[form] ?? 0);
  }
  if (block < 0x30 || block % 16 === 0) console.log(block.toString(16) + " " + sums.join(" "));
}

// Marks of every class, two by two and in fours, after letters that take them and after letters that do not.
const marks = ["\u0300", "\u0301", "\u0323", "\u0327", "\u0328", "\u031b", "\u0334", "\u0345", "\u05b0", "\u064b", "\u0670", "\u093c", "\u0e38", "\u0f71", "\u0f74", "\u302a", "\u3099", "\u{1d165}", "\u{1e8d0}"];
const heads = ["a", "ǻ", "o", "ớ", "α", "ᾳ", "क", "か", "\u1100", "각", "ﬀ", "\u{11099}", ""];
let mixed = 0;
for (const head of heads) {
  for (const one of marks) {
    for (const two of marks) {
      for (const form of forms) mixed = sum((head + one + two + "\u0301" + one + "e" + two).normalize(form), mixed);
    }
  }
}
console.log("marks " + String(mixed));
let hangul = 0;
for (let first = 0x10fe; first < 0x1116; first += 1) {
  for (let vowel = 0x115f; vowel < 0x1178; vowel += 1) {
    for (let tail = 0x11a6; tail < 0x11c5; tail += 3) {
      const text = String.fromCharCode(first) + String.fromCharCode(vowel) + String.fromCharCode(tail);
      hangul = sum(text.normalize("NFC") + text.normalize("NFC").normalize("NFKD"), hangul);
    }
  }
}
console.log("hangul " + String(hangul));

for (const wrong of ["nfc", "NFX", ""]) {
  try {
    console.log("a".normalize(wrong));
  } catch (error) {
    console.log(error instanceof RangeError ? "RangeError: " + error.message : "outro erro");
  }
}
