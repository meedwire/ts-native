// native:url against Node: the legacy url.parse/format/resolve algorithm, WHATWG
// URL (special schemes, default ports, host lowercasing, IPv4 shorthand, IPv6,
// dot segments, percent-encoding, relative references) and URLSearchParams.
import url, { URL, URLSearchParams } from "native:url";
import { console } from "native:console";
import "native:string";

function show(value: string | null | boolean): string {
  if (value === null) return "null";
  return "" + value;
}

function showQuery(value: string | string[] | undefined): string {
  if (value === undefined) return "undefined";
  if (typeof value === "string") return "'" + value + "'";
  return "[" + value.join(",") + "]";
}

const legacy = [
  "http://user:pass@Host.COM:8080/p/a/t/h?query=string&a=1#hash",
  "https://example.com",
  "http://localhost:3000/path?x=1",
  "/just/a/path?with=query",
  "//example.com/scheme/relative",
  "mailto:someone@example.com",
  "http://[::1]:8000/ipv6",
  "HTTP://WWW.EXAMPLE.COM/A B?c d#e f",
  "http://example.com\\back\\slash?x\\y",
  "javascript:alert(1)",
  "  http://trim.example/  ",
  "http://a@b@c/",
];
for (const input of legacy) {
  const parsed = url.parse(input);
  console.log([input, show(parsed.protocol), show(parsed.slashes), show(parsed.auth), show(parsed.host), show(parsed.port),
    show(parsed.hostname), show(parsed.hash), show(parsed.search), show(parsed.pathname), show(parsed.path),
    show(parsed.href)].join(" | "));
}

const slashed = url.parse("//host.example/path", false, true);
console.log("slashesDenoteHost " + show(slashed.host) + " " + show(slashed.pathname));

const withQuery = url.parse("http://x.test/?a=1&b=2&a=3&c", true);
const query = withQuery.query;
if (query !== null && typeof query === "object") {
  console.log("query a " + showQuery(query.a) + " b " + showQuery(query.b) + " c " + showQuery(query.c));
}

console.log(url.format({ protocol: "http", host: "example.com", pathname: "/x y", search: "?q=1" }));
console.log(url.format({ protocol: "https:", hostname: "h.test", port: 8443, pathname: "p", query: { a: "1", b: ["2", "3"] } }));
console.log(url.resolve("http://example.com/a/b/c", "../d"));
console.log(url.resolve("http://example.com/a/b/c", "/e"));
console.log(url.resolve("http://example.com/a/b/c", "http://other.test/"));

const whatwg = [
  "http://user:pa ss@EXAMPLE.com:80/a/./b/../c?x=1 2#frag ment",
  "https://example.com:443/",
  "http://127.1/",
  "http://[::1]:3000/p",
  "https://xn--r8jz45g.jp/",
  "file:///etc/hosts",
  "mailto:me@example.com",
  "http://example.com/%7Efoo/../bar",
  "ws://h:81/x",
];
for (const input of whatwg) {
  const parsed = new URL(input);
  console.log([parsed.href, parsed.origin, parsed.protocol, parsed.username, parsed.password, parsed.host,
    parsed.hostname, parsed.port, parsed.pathname, parsed.search, parsed.hash].join(" | "));
}

const relative = new URL("../other?y=2", "http://base.test/dir/page.html");
console.log("relative " + relative.href);
console.log("scheme relative " + new URL("//cdn.test/lib.js", "https://site.test/").href);
console.log("query only " + new URL("?z=3", "http://base.test/dir/page.html#h").href);

try {
  new URL("not a url");
} catch (error) {
  if (error instanceof TypeError) console.log("invalid " + error.name);
}
console.log("canParse " + URL.canParse("http://ok.test") + " " + URL.canParse("nope"));

const params = new URLSearchParams("a=1&b=two+words&a=3&enc=%26");
console.log("get " + params.get("a") + " " + params.get("b") + " " + params.get("enc") + " " + params.get("missing"));
console.log("getAll " + params.getAll("a").join(","));
params.append("c", "x y&z");
params.set("a", "only");
params.delete("b");
console.log("params " + params.toString() + " size " + params.size);
params.sort();
console.log("sorted " + params.toString());
const linked = new URL("http://h.test/p?k=v");
linked.searchParams.append("n", "1 2");
console.log("linked " + linked.href + " " + linked.search);
console.log("record " + new URLSearchParams({ x: "1", y: "a b" }).toString());
console.log("pairs " + new URLSearchParams([["p", "1"], ["q", "2"]]).toString());

const options = url.urlToHttpOptions(new URL("http://u:p@h.test:8080/path?q=1#f"));
console.log("http options " + options.protocol + " " + options.hostname + " " + options.port + " " + options.path + " " + options.auth);
console.log("NATIVE_URL_PARSE_FORMAT_DONE");
