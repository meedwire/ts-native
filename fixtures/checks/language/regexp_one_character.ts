// A pattern that nothing in the text begins, one of a single character, and one read before: the answers are the ones of any other RegExp.
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";

const texts = ["", "a", "Pão de Alho", "(11) 98765-4321", "a\u0301e\u0303", "日本 🍔🍟 x", "linha\numa\r\n", "ÀÉî", "$1 & $&"];
const patterns = [/[\u0300-\u036f]/g, /\D/g, /\d/, /./g, /./gs, /[^a-z]/gi, /é/gi, /🍔/gu, /./gu, /[^🍟]/gu, /a|e|\s/g, /[àé]/i, /x/y, /\s+/g, /(a)/g, /a|bc/g, /\n/g];
for (const pattern of patterns) {
  let sum = 0, size = 0;
  for (const text of texts) {
    // Without the flag u a character outside the BMP is still one here, and two in Node (KNOWN_ISSUES).
    if (!pattern.unicode && text.includes("🍔")) continue;
    const parts = [text.replace(pattern, ""), text.replace(pattern, "<>"), text.replace(pattern, "[$&]"), text.replace(pattern, "$$"), text.replace(pattern, (found) => "(" + found.length + ")")];
    const all = text.match(pattern);
    const line = JSON.stringify([...parts, all === null ? null : all.length, text.split(pattern).join("|"), text.split(pattern, 2).length, text.search(pattern), pattern.test(text), pattern.lastIndex]);
    pattern.lastIndex = 0;
    size += line.length;
    for (let i = 0; i < line.length; i++) sum = (sum * 31 + line.charCodeAt(i)) % 1000000007;
  }
  console.log(String(pattern), size, sum);
}

// The place where a search goes on is of each RegExp, not of the pattern.
function next(text: string, from: number): number {
  const one = /o/g;
  one.lastIndex = from;
  return one.exec(text) === null ? -1 - one.lastIndex : one.lastIndex;
}
console.log(next("ovo novo", 0), next("ovo novo", 1), next("ovo novo", 3), next("ovo novo", 8), next("ovo novo", 20), next("uva", 0));
const left = new RegExp("a", "g"), right = new RegExp("a", "g"), other = new RegExp("a", "gi");
console.log(left.test("aa"), left.lastIndex, right.lastIndex, other.test("A"), left.test("AA"), left.lastIndex, left.flags, other.flags, new RegExp("a", "ig").flags);
const sticky = /b/y;
sticky.lastIndex = 1;
console.log(sticky.test("ab"), sticky.lastIndex, sticky.test("ab"), sticky.lastIndex, sticky.test("ca"), sticky.lastIndex);
console.log(new RegExp("").source, new RegExp("").test("a"), "ab".replace(new RegExp("", "g"), "-"), [..."xay".matchAll(/z/g)].length, "aXbX".replaceAll(/X/g, "."));
for (let turn = 0; turn < 2; turn++) {
  for (const [source, flags] of [["(", ""], ["a", "gg"], ["a", "q"]] as const) {
    try {
      new RegExp(source, flags);
      console.log("no error");
    } catch (error) {
      console.log(error instanceof SyntaxError);
    }
  }
}

// A search halfway: replace and match start over, split does not look at it, and what is left in lastIndex is the one of the language.
for (const [text, one] of [["a-b-c", /-/g], ["a-b-c", /z/g], ["", /z/g], ["a-b-c", /-/y], ["a-b-c", /z/y], ["--a", /-/gy]] as const) {
  one.lastIndex = 3;
  const replaced = text.replace(one, "+"), afterReplace = one.lastIndex;
  one.lastIndex = 3;
  const found = text.match(one), afterMatch = one.lastIndex;
  one.lastIndex = 2;
  const pieces = text.split(one), afterSplit = one.lastIndex, all = one.global ? [...text.matchAll(one)].length : -1, afterAll = one.lastIndex;
  const at = text.search(one), tested = one.test(text);
  console.log(replaced, afterReplace, found === null ? "null" : found.length, afterMatch, pieces.join("|"), afterSplit, all, afterAll, at, tested, one.lastIndex);
}
for (const limit of [0, 1, 5]) console.log("abc".split(/z/, limit).length, "abc".split(/b/, limit).length, "".split(/z/, limit).length, "".split(/(?:)/, limit).length);

// The characters of a text: what is made from one does not change the next that is equal to it.
const seen: string[] = [];
for (const letter of "ab\0aé日🍔a") {
  let grown = letter;
  for (let i = 0; i < 3; i++) grown += letter + "!";
  seen.push(letter, grown);
}
console.log(JSON.stringify(seen), JSON.stringify([..."a\0é🍔b"]), "abc".charAt(0) + "x", [..."aa"].join("-"));
