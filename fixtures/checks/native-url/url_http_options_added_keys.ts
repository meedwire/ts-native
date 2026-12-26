// urlToHttpOptions(url) is Node's `{ ...url, protocol, hostname, ... }`: a
// property the program added to the URL (headers, method) is an option too,
// and the URL's own fields win. Compared with Node.
import { console } from "native:console";
import { URL, urlToHttpOptions } from "native:url";

const url = new URL("http://user:pw@example.com:8080/ping?q=term#top");
Object.assign(url, { headers: { foo: "Bar" }, method: "POST" });
const options = urlToHttpOptions(url);
console.log([options.protocol, options.hostname, String(options.port), options.path, options.auth, options.hash].join(" "));
const extra: Record<string, unknown> = { ...options };
const headers = extra.headers;
console.log((typeof headers === "object" && headers !== null && "foo" in headers ? String(headers.foo) : "none") + " " + String(extra.method));
const plain = urlToHttpOptions(new URL("http://example.com/"));
console.log(String(Object.keys(plain).includes("headers")));
