// codePointAt, isWellFormed, concat and String.raw: halves of a surrogate pair alone, in the wrong order and joined by
// each route; an index outside the text; arguments evaluated once and in order. Compared with Node.
import "native:string";
import { console } from "native:console";

function line(...parts: unknown[]): void { console.log(parts.map((one) => String(one)).join(" ")); }

// codePointAt
const face = "a😀b", half = "\ud83d", low = "\ude00";
line(face.codePointAt(0), face.codePointAt(1), face.codePointAt(2), face.codePointAt(3), face.codePointAt(4), face.codePointAt(-1));
line("abc".codePointAt(1), "".codePointAt(0), "abc".codePointAt(1.9), "abc".codePointAt(-0.5), "abc".codePointAt(NaN), "é".codePointAt(0), "中".codePointAt(0));
line(half.codePointAt(0), low.codePointAt(0), (half + low).codePointAt(0), `${half}${low}`.codePointAt(0), [half, low].join("").codePointAt(0), String.fromCharCode(0xd83d, 0xde00).codePointAt(0), (low + half).codePointAt(1), half.concat(low).codePointAt(0));
const maybe: string | undefined = face.length > 100 ? undefined : "z";
line(maybe?.codePointAt(0), face.codePointAt(50) === undefined);
let points = "";
for (const one of "x😀é") points += `${one.codePointAt(0)?.toString(16)};`;
line(points);

// isWellFormed
line("abc".isWellFormed(), face.isWellFormed(), half.isWellFormed(), low.isWellFormed(), (half + low).isWellFormed(), (low + half).isWellFormed(), `a${half}`.isWellFormed(), "".isWellFormed(), "퟿".isWellFormed(), "中é".isWellFormed(), [half, low].join("").isWellFormed(), face.slice(0, 2).isWellFormed());

// concat
let order = "";
const say = (text: string): string => { order += text; return text; };
line(say("a").concat(say("b"), say("c")), order, "x".concat(), "x".concat(...["1", "2"], "3"), "x".concat("é", "😀").length, maybe?.concat("!"));
line([1].concat([2, 3]).length);

// String.raw
const n = 2, who = { toString(): string { return "eu"; } };
line(String.raw`C:\temp\new`, String.raw`a\n${n}\t${"b"}`, String.raw`\u00zz${1 + n}`, String.raw``.length, String.raw`${who}\``);

// concat of a list, on each type that is a string
function joined<T extends string>(first: T, rest: string[]): string {
  return first.concat(...rest);
}
const side: "l" | "r" = Math.random() < 2 ? "l" : "r", none: string | undefined = Math.random() < 2 ? undefined : "x";
line(joined("a", ["b", "é", "😀"]), side.concat(...["1", "2"]), none?.concat(...["3"]), "".concat(...[]), half.concat(...[low, "!"]));
// Halves of a pair at each place of a word of eight bytes, beside characters that start with the same byte.
let formed = 0, seen = 0;
for (const filler of ["a", "é", "\ud55c\uad6d\ud7ff", "😀"]) for (let n = 0; n < 20; n++) for (const post of ["", "z", "\ud55c"]) for (const mid of ["", "\ud83d", "\ude00", "\ud83d\ude00", "\ude00\ud83d"]) {
  seen++;
  if ((filler.repeat(n) + mid + post).isWellFormed()) formed = (formed * 2 + seen) % 1000003;
}
line(seen, formed);
