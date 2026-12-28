// What comes in an address is bytes: those that are not UTF-8 are U+FFFD in URLSearchParams, and an error where Node throws.
import { console } from "native:console";
import { fileURLToPath, URL, URLSearchParams } from "native:url";
import { parse, unescape } from "native:querystring";
import "native:string";

function units(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) out += (i === 0 ? "" : " ") + text.charCodeAt(i).toString(16);
  return text.length + "[" + out + "]";
}

function attempt(run: () => string): string {
  try {
    return run();
  } catch (error) {
    return error instanceof Error ? error.name : "?";
  }
}

const values = [
  "%E9", "%E2%82", "%E2%82x", "%FF%41", "%ED%A0%80", "%ED%A0", "%F8", "%F0%9F%98", "%F0%9F%98x", "%F0", "%F0x", "%F0abcde", "%C3", "caf%E9",
  "%80%80", "%C0%80", "%E0%80%80", "%F4%90%80%80", "%C3%28", "%E2%82%AC", "%F0%9F%98%80", "%C3%A9%C3", "%C3%A9%F0", "%C3%A9%FF%C3%A9", "%EF%BB%BFx", "%EF%BF%BD",
  "%", "%4", "%zz%41", "%4%41", "a+b%2Bc", "+", "%00", "é+%C3%A9",
];
for (const value of values) {
  const text = new URLSearchParams("k=" + value).get("k") ?? "none";
  const same = new URL("http://h/?k=" + value).searchParams.get("k") === text;
  console.log(value, units(text), same, attempt(() => units(decodeURIComponent(value))), units(unescape(value)), units("" + parse("k=" + value).k));
}

// The name of a pair too, and what is read back from the text.
const params = new URLSearchParams("%E9=1&%C3%A9=2&a%F0=3&a%F0x=4");
console.log([...params.keys()].map(units).join(" "), params.toString(), params.get("\ufffd"), params.get("é"));

// Every cut of a text that came broken stays inside it.
for (const value of ["%F0x", "%F0", "%F0abcde", "abcde%F0x", "%80%80%80%80%80%80%80%80ABCDEFGH", "%ED%A0"]) {
  const text = new URLSearchParams("k=" + value).get("k") ?? "none";
  const cuts: string[] = [];
  for (let from = text.length; from >= 0; from--) cuts.push(units(text.slice(from, from + 2)));
  console.log(value, cuts.join(" "), units(text.at(-1) ?? ""), text.split("").length, [...text].length, text.lastIndexOf("x"));
}

// Written: every byte outside the set.
console.log(new URLSearchParams([["é a", "~*-._ +&=%\u{1f600}"], ["", ""]]).toString());
console.log(new URL("http://h/a b/é?q=é'\"<#é `").href);

// A host and a file path are not read with U+FFFD.
for (const host of ["%E9", "a%FFb", "%ED%A0%80", "a%EF%BF%BDb", "%41b.com", "a%00b", "a%"]) console.log(host, attempt(() => new URL("http://" + host + "/").host));
for (const path of ["/a%20b", "/caf%C3%A9", "/%E9", "/%", "/%zz", "/%F0%9F%98"]) console.log(path, attempt(() => fileURLToPath("file://" + path)));

// decodeURI and decodeURIComponent write over one copy: what is not an escape stays, half of a pair too.
for (const text of ["a%2Fb%C3%A9%3Fé%20", "\ud83d%41", "%41\ude00", "%F0%9F%98%80%F0", "é%41%"]) {
  console.log(attempt(() => units(decodeURIComponent(text))), attempt(() => units(decodeURI(text))));
}

// The time follows the size, also when all of it is an escape.
const long = new URLSearchParams("k=" + "%C3%A9%FF+".repeat(50000));
console.log((long.get("k") ?? "").length, long.toString().length, unescape("%C3%A9%FF".repeat(50000)).length, decodeURIComponent("%C3%A9".repeat(50000)).length);
