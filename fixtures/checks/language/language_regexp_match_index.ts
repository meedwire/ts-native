// `index` and `indices` of a match, in UTF-16 units: exec, match, matchAll, destructuring, optional chain, a list that
// changed after, and `indices` alive after a lot of garbage. Compared with Node.
import { console } from "native:console";
import "native:string";

function at(text: string, pattern: RegExp): string {
  const match = pattern.exec(text);
  return match === null ? "no match" : `${match.index} ${match[0]} ${text.slice(match.index, match.index + match[0].length)}`;
}

function start(match: RegExpExecArray): number {
  const { index } = match;
  return index;
}

console.log(at("abc", /a/), at("abc", /c/), at("abc", /$/), at("abc", /x/));
console.log(at("ação é útil", /útil/), at("a😀b😀c", /c/), at("a😀b", /😀/u));
console.log("one two".match(/two/)?.index, "one two".match(/two/g)?.index, "one two".match(/three/)?.index, "x1".match("1")?.index);

const words = /\w+/g;
const places: number[] = [];
for (let match = words.exec("uma duas três"); match !== null; match = words.exec("uma duas três")) places.push(match.index);
console.log(places.join(","), [..."a1b22c333".matchAll(/\d+/g)].map((match) => match.index + ":" + match[0]).join(" "));

const sticky = /b/y;
sticky.lastIndex = 2;
console.log(sticky.exec("abb")?.index, sticky.lastIndex);

const first = /(\w)(\d)?/.exec("  a");
if (first !== null) {
  const { index } = first;
  let again = -1;
  ({ index: again } = first);
  first.push("more", "and more");
  first.push("and more yet");
  console.log(index, again, first["index"], start(first), first.length, first.indices === undefined, first.index + 1);
}

for (const { index } of "a1 b2".matchAll(/\d/g)) places.push(index);
const [{ index: early }] = [..."a1 b2".matchAll(/\d/g)];
const global = "xx".match(/x/g), digit = /\d/.exec("ab1");
if (digit !== null && global !== null) {
  const held = { digit }, { digit: { index: deep } } = held, { index = -5 } = digit, { index: none = -5 } = global;
  let into = -1, listed = -1, walked = -1;
  ({ digit: { index: into } } = held);
  [{ index: listed }] = [digit];
  for ({ index: walked } of [digit]) places.push(walked);
  console.log(places.join(","), early, deep, index, none, into, listed, walked);
}

const dated = /(?<year>\d{4})-(\d\d)?(x)?/d.exec("é 2024-10");
const garbage: string[][] = [];
for (let round = 0; round < 300000; round++) garbage[round % 100] = ["r" + round, "s"];
console.log(dated?.index, dated?.indices?.length, dated?.indices?.map((pair) => pair === undefined ? "none" : pair.join("-")).join(" "), garbage.length);
const all = [..."a1b2".matchAll(/[a-z](\d)/dg)].map(({ index, indices }) => index + "/" + indices?.[1]?.[0]);
console.log(all.join(" "), "a1".match(/1/d)?.indices?.[0]?.[1]);

let sum = 0, stale = 0;
for (let round = 0; round < 20000; round++) sum += /b+/.exec("aaabbb" + round)?.index ?? 0;
for (let round = 0; round < 20000; round++) if ("a b".match(/\w/g)?.index !== undefined) stale += 1;
console.log(sum, stale);
console.log("LANGUAGE_REGEXP_MATCH_INDEX_DONE");
