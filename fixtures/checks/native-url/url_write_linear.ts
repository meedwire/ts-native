// An address is written in time proportional to its size, and the text is the one Node writes.
import { console } from "native:console";
import { Date } from "native:date";
import { escape } from "native:querystring";
import { format, parse, URL } from "native:url";
import "native:string";

const texts = ["", "abc", "a b", "é", "a:b&c=d/e?f#g", "100%", "\u{1f600}x", "-_.!~*'()", ";,/?:@&=+$#", "[]{}|\\^`\"<>", "\t\n\r\u0000\u007f", "pão de açúcar %C3"];
for (const text of texts) console.log(encodeURIComponent(text) + " " + encodeURI(text) + " " + (escape(text) === encodeURIComponent(text)));

function attempt(run: () => string): string {
  try {
    return run();
  } catch (error) {
    return error instanceof Error ? error.name + ": " + error.message : "?";
  }
}
for (const text of ["\ud83d", "a\ude00", "é\ud83dx"]) console.log(attempt(() => encodeURIComponent(text)), attempt(() => encodeURI(text)));

for (const text of ["http://é u:p:w@h.com/pão 'x' {y}|z\\w^`?q=a b#é f", "/só caminho \"x\"<y>", "javascript:a b", "http:\\\\h.com\\é\\b?c\\d#e\\f", "http://h.com/a\tb\nc"]) {
  const { href, pathname, search, hash, auth } = parse(text);
  console.log(href, pathname, search, hash, auth, (href ?? "").length);
}
console.log(format({ protocol: "http", auth: "é:a:b c%3A", host: "h.com", pathname: "/á?b#c", search: "?x=é#y", hash: "z" }));
console.log(format({ protocol: "http", auth: "::", hostname: "h.com", pathname: "x", search: "é" }));
for (const text of [" http://h.com/a\tb\r\nc ", "http://h.com/pão\té", "ht\ntp://h.com/", "\t\n http://h.com/é "]) console.log(new URL(text).href, new URL(text).href.length);

// Four times the text, less than twelve times the time: with the cost of the square it is sixteen or more.
function time(run: (text: string) => number, text: string): number {
  let best = Infinity;
  for (let turn = 0; turn < 5; turn++) {
    const start = Date.now();
    run(text);
    best = Math.min(best, Date.now() - start);
  }
  return best;
}
function linear(name: string, run: (text: string) => number): void {
  const part = "café & açúcar ".repeat(2048), long = part.repeat(4);
  let small = 0, large = 0, found = false;
  // A machine that others use can hold one measure back; the cost of the square shows in all of them.
  for (let attempt = 0; attempt < 4 && !found; attempt++) {
    small = time(run, part);
    large = time(run, long);
    found = large < 20 || large < small * 12;
  }
  console.log(name, run(long), found ? "linear" : "slow " + small + " " + large);
}
linear("encodeURIComponent", (text) => encodeURIComponent(text).length);
linear("encodeURI", (text) => encodeURI(text).length);
linear("parse", (text) => (parse("http://h.com/" + text).href ?? "").length);
linear("backslash", (text) => (parse("http://h.com/" + text.split(" ").join("\\")).href ?? "").length);
linear("auth", (text) => format({ protocol: "http", auth: text + ":" + text, host: "h.com" }).length);
linear("URL", (text) => new URL("http://h.com/\t" + text).href.length);
console.log("URL_WRITE_LINEAR_DONE");
