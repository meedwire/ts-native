// RegExp against Node: exec/test, classes, anchors with m, , groups (named), alternation,
// greedy/lazy quantifiers, back references, lookahead/lookbehind, flags, lastIndex, and the
// string methods replace/replaceAll/split/match/search with a RegExp.
import { console } from "native:console";
import "native:string";
const r = /^HTTP\/1\.1 (\d+) (.*)$/m;
const head = "HTTP/1.1 200 OK\r\nContent-Length: 5";
const m = r.exec(head);
console.log(m !== null ? m[1] + "|" + m[2] : "null", r.test("nope"), r.source, r.flags, String(r));
console.log("a-b_c d".replace(/[-_ ]/g, "+"), "aaa".replace(/a/, "b"), "x1y22z333".replace(/\d+/g, (d: string) => "<" + d.length + ">"));
console.log("one, two,three".split(/,\s*/).join("|"), "a1b2c3".split(/(\d)/).join("|"), "".split(/x/).length);
console.log("Hello World".match(/o/g)!.join(","), "Hello".search(/l+/), /colou?r/i.test("COLOR"), /\bfoo\b/.test("a foo b"), /\bfoo\b/.test("afoob"));
console.log("2024-10-02".replace(/(\d+)-(\d+)-(\d+)/, "$3/$2/$1"), "price: $5".replace(/\$(\d)/, "[$1$$]"), /(?<year>\d{4})/.exec("in 1999")![1]);
console.log(/^(?:a|b)+$/.test("abba"), /^(a+)+b$/.test("aaab"), /(x)\1/.test("xx"), /a(?=b)/.test("ab"), /a(?!b)/.test("ab"), /(?<=\$)\d+/.exec("cost $42")![0]);
console.log(/[^a-z]/.test("abc"), /[A-Z]{2,3}/.exec("abCDEFg")![0], /a.c/s.test("a\nc"), /a.c/.test("a\nc"), /x*?y/.exec("xxxy")![0], /é+/.test("café"));
let count = 0;
const g = /o/g;
while (g.exec("foo boo") !== null) count += 1;
console.log("count " + count + " " + g.lastIndex);
try {
  new RegExp("(");
} catch (error) {
  console.log("syntax " + (error instanceof SyntaxError));
}
console.log(new RegExp("a+", "gi").flags, new RegExp(/x/g).global, "AbC".replace(/b/i, "_"), "x.y.z".replaceAll(/\./g, "/"));
console.log("LANGUAGE_REGEXP_DONE");
