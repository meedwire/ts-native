// `m.groups` of what exec, match and matchAll give (KNOWN_ISSUES §679): with and without the flag d, a group that took no part, and a pattern without names.
import { console } from "native:console";
import "native:string";

const date = /(?<year>\d{4})-(?<month>\d{2})(?:-(?<day>\d{2}))?/;
const full = date.exec("em 2024-05-17, às 9"), short = "2023-11".match(date);
console.log(full?.groups?.year, full?.groups?.month, full?.groups?.day, full?.index);
console.log(short?.groups?.year, short?.groups?.day === undefined, "day" in (short?.groups ?? {}), Object.keys(short?.groups ?? {}).join());

// Without names there is nothing, and the rest of the match is as it was.
const plain = /(\d)(x)?/.exec("a1");
console.log(plain?.groups === undefined, plain?.index, plain?.length, plain?.indices === undefined);

// The flag d gives the pairs; without it they are not seen, although the match has names.
const marked = /(?<word>[a-zç]+)=(?<value>\d+)/dg;
for (let m = marked.exec("ação=10 b=2"); m !== null; m = marked.exec("ação=10 b=2")) {
  console.log(m.groups?.word, m.groups?.value, m.index, m.indices?.[1]?.join("-"), m.indices?.[2]?.join("-"));
}
console.log(full?.indices === undefined, date.exec("x") === null);

const pairs = [..."a:1, b:2, c:3".matchAll(/(?<key>\w):(?<n>\d)/g)];
console.log(pairs.map(({ groups, index }) => `${groups?.key}${groups?.n}@${index}`).join(" "));
console.log("a1b2".match(/(?<n>\d)/g)?.join(), "a1b2".match(/(?<n>\d)/g)?.groups === undefined);

function month(match: RegExpMatchArray | RegExpExecArray | null): string {
  if (match === null) return "nada";
  const { groups } = match;
  return groups?.month ?? "nada";
}
console.log(month(full), month(short), month(null), month(plain), full?.["groups"]?.["day"]);

// The object has no prototype: a group may have any name.
const odd = /(?<toString>a)(?<constructor>b)/.exec("ab");
console.log(odd?.groups?.["toString"], odd?.groups?.["constructor"], odd?.groups?.["valueOf"] === undefined);

// A backreference by name, and the same pattern used after a match that did not find.
const quoted = /(?<q>['"])(?<text>.*?)\k<q>/;
console.log(quoted.exec("diz 'oi' e \"tchau\"")?.groups?.text, quoted.exec("nada")?.groups?.text ?? "sem", quoted.exec("\"tchau\"")?.groups?.text);

// Kept with the match, and gone with it.
const kept: RegExpExecArray[] = [];
let total = 0;
for (let i = 0; i < 20000; i++) {
  const m = /(?<n>\d+)(?<rest>.*)/.exec(`${i} tail`);
  if (m === null) continue;
  total += Number(m.groups?.n);
  if (i % 2000 === 0) kept.push(m);
}
console.log(total, kept.map((m) => `${m.groups?.n}${m.groups?.rest}/${m[0]}/${m.index}`).join("|"));
console.log("LANGUAGE_REGEXP_GROUPS_DONE");
