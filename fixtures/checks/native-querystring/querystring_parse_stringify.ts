// native:querystring: parse (repeated keys, '+', valid and invalid escapes,
// invalid UTF-8, empty pairs, multi-character separators, maxKeys, a custom
// decodeURIComponent and one that throws), stringify (arrays, numbers, booleans,
// 1e21, objects, custom separators and encodeURIComponent), escape/unescape,
// unescapeBuffer, a program replacing qs.unescape/qs.escape, and url.parse's
// query going through the same parse. Compared with Node.
import qs from "native:querystring";
import { parse, stringify, escape, unescape, decode, encode } from "native:querystring";
import type { ParsedUrlQuery } from "native:querystring";
import url from "native:url";
import { JSON } from "native:json";
import { console } from "native:console";
import "native:string";

function quote(text: string): string {
  return JSON.stringify(text);
}

/** The query as JSON.stringify prints it (keys in insertion order). */
function render(query: ParsedUrlQuery | string | null): string {
  if (query === null) return "null";
  if (typeof query === "string") return quote(query);
  const entries = Object.entries(query);
  let out = "{";
  let index = 0;
  while (index < entries.length) {
    const key = entries[index]![0];
    const value = entries[index]![1];
    if (index > 0) out += ",";
    out += quote(key) + ":";
    if (typeof value === "string") {
      out += quote(value);
    } else if (value !== undefined) {
      out += "[";
      let item = 0;
      while (item < value.length) {
        if (item > 0) out += ",";
        out += quote(value[item]!);
        item += 1;
      }
      out += "]";
    }
    index += 1;
  }
  return out + "}";
}

function show(label: string, value: ParsedUrlQuery | string | null): void {
  console.log(label + " " + render(value));
}

function underscores(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.length) {
    const letter = text.charAt(index);
    out += letter === "o" ? "_" : letter;
    index += 1;
  }
  return out;
}

const parses: string[] = [
  "foo=918854443121279438895193",
  "foo=bar",
  "foo=bar&foo=quux",
  "foo=1&bar=2",
  "my+weird+field=q1%212%22%27w%245%267%2Fz8%29%3F",
  "foo%3Dbaz=bar",
  "foo=baz=bar",
  "str=foo&arr=1&arr=2&arr=3&somenull=&undef=",
  " foo = bar ",
  "foo=%zx",
  "foo=%EF%BF%BD",
  "hasOwnProperty=x&toString=foo&valueOf=bar&__defineGetter__=baz",
  "foo&bar=baz",
  "a=b&=c&d=e",
  "a&&b",
  "&&&&",
  "&=&",
  "&=&=",
  "=&a",
  "%%%%",
  "%20+",
  "a=%C3%28",
  "a=%E9&b=%E2%82",
  "a=%f0%9f%98%80&k%65y=v%61l",
  "x%=1&y=%4",
  "",
];
let index = 0;
while (index < parses.length) {
  show("parse " + quote(parses[index]!), qs.parse(parses[index]!));
  index += 1;
}

show("sep", qs.parse("foo=>bar&&bar=>baz", "&&", "=>"));
show("sep partial", qs.parse("a=>1&b=>2&&c=>3", "&&", "=>"));
show("sep semicolon", parse("a:1;b:2;a:3", ";", ":"));
show("maxKeys 1", qs.parse("a=1&b=1&c=1", undefined, undefined, { maxKeys: 1 }));
show("maxKeys 0", qs.parse("a=1&b=1&c=1", undefined, undefined, { maxKeys: 0 }));
show("maxKeys -1", qs.parse("a=1&b=1&c=1", undefined, undefined, { maxKeys: -1 }));
show("maxKeys NaN", qs.parse("a=1&b=1&c=1", undefined, undefined, { maxKeys: NaN }));
show("maxKeys Infinity", qs.parse("a=1&b=1&c=1", undefined, undefined, { maxKeys: Infinity }));
show("maxKeys empty pairs", qs.parse("&&a=1", undefined, undefined, { maxKeys: 2 }));
show("custom decode", qs.parse("a=a&b=b&c=c", undefined, undefined, { decodeURIComponent: (text: string): string => text + text }));
show("custom decode plus", qs.parse("a+b=c+d", undefined, undefined, { decodeURIComponent: (text: string): string => "<" + text + ">" }));
show("throwing decode", qs.parse("a=a&b=%41", undefined, undefined, {
  decodeURIComponent: (): string => {
    throw new Error("To jump to the catch scope");
  },
}));
show("decode alias", decode("x=1&x=2"));

show("stringify basic", qs.stringify({ foo: "bar" }));
show("stringify array", qs.stringify({ foo: ["bar", "quux"] }));
show("stringify numbers", qs.stringify({ foo: 1, bar: 2, neg: -3.5 }));
show("stringify weird", qs.stringify({ "my weird field": "q1!2\"'w$5&7/z8)?" }));
show("stringify eq key", qs.stringify({ "foo=baz": "bar" }));
// @ts-expect-error: an object value is not a querystring value (Node stringifies it as '')
show("stringify object", qs.stringify({ foo: { bar: "baz" } }));
show("stringify booleans", qs.stringify({ foo: true, bar: false }));
show("stringify non-finite", qs.stringify({ foo: NaN, bar: Infinity, baz: -Infinity }));
show("stringify 1e21", qs.stringify({ a: 1e21, b: -1e22, c: 1e20 }));
show("stringify empty array", qs.stringify({ a: [], b: "c" }));
show("stringify only empty array", qs.stringify({ a: [] }));
show("stringify null", qs.stringify({ a: null, b: undefined, c: "" }));
show("stringify empty key", qs.stringify({ "": "x" }));
show("stringify utf8", qs.stringify({ "é": "€ 😀" }));
show("stringify sep", qs.stringify({ a: "1", b: ["2", "3"] }, ";", ":"));
show("stringify custom encode", qs.stringify({ "a b": "c d", n: 1 }, undefined, undefined, { encodeURIComponent: (text: string): string => "^" + text }));
show("stringify nothing", qs.stringify());
show("encode alias", encode({ q: "a&b" }));
show("stringify named", stringify({ z: "1" }));

// @ts-expect-error: a number is escaped as its text, as in Node
show("escape number", qs.escape(5));
show("escape text", escape("test ŊōđĕΩ/?"));
show("escape reserved", qs.escape("!'()*-._~;:@&=+$,/?#[]"));
show("unescape", unescape("%E2%82%AC%20a+b"));
show("unescape invalid", qs.unescape("a%zz%4"));
show("unescape bad utf8", qs.unescape("%E9x%C3%28"));

const buffers: string[] = ["", "a", "%41", "%%", "%4", "%%41", "%z", "%4z", "%E2%82%AC", "a+b", "100%"];
index = 0;
while (index < buffers.length) {
  const text = buffers[index]!;
  console.log("unescapeBuffer " + quote(text) + " " + qs.unescapeBuffer(text).toString("hex") + " " +
    qs.unescapeBuffer(text, true).toString("hex"));
  index += 1;
}

// A program replacing the module's unescape/escape changes parse and stringify.
const ownUnescape = qs.unescape;
qs.unescape = underscores;
show("own unescape", qs.parse("foo=bor"));
qs.unescape = ownUnescape;
show("unescape restored", qs.parse("foo=bor"));
const ownEscape = qs.escape;
qs.escape = underscores;
show("own escape", qs.stringify({ foo: "bor" }));
qs.escape = ownEscape;
show("escape restored", qs.stringify({ foo: "bor" }));
show("own unescape as option", qs.parse("a+b=%41", undefined, undefined, { decodeURIComponent: qs.unescape }));

const parsed = url.parse("http://x.test/p?a=%E9&b=1+2&c&b=3", true);
show("url query", parsed.query);
show("url format", url.format({ protocol: "http", host: "x.test", pathname: "/p", query: { a: "1 2", b: ["x", "y"] } }));
