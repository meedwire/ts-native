// Headers, Request and Response without a network: what the Fetch standard says of them, compared with Node.
import { console } from "native:console";
import "native:string";

function attempt(what: string, run: () => unknown): void {
  try {
    run();
    console.log(what, "ok");
  } catch (error) {
    console.log(what, error instanceof Error ? error.name : "other");
  }
}

const headers = new Headers({ "X-B": " two  ", accept: "a" });
headers.append("x-b", "three");
headers.append("Set-Cookie", "a=1");
headers.append("set-cookie", "b=2");
for (const [name, value] of headers) console.log(name, "=", value);
console.log([...headers].length, [...headers.keys()].join());
console.log(headers.get("X-b"), headers.get("nada"), headers.has("ACCEPT"), headers.getSetCookie().join("|"));
headers.set("x-b", "one");
headers.delete("accept");
headers.forEach((value, name) => console.log(name, value));
attempt("bad name", () => new Headers([["a b", "c"]]));
attempt("bad value", () => headers.append("a", "x\ny"));
attempt("bad pair", () => new Headers([["a"]]));
console.log(new Headers([["b", "1"], ["a", "2"], ["b", "3"]]).get("b"));

const request = new Request("http://exemplo.test:80/a/../b?c=d#e", { method: "post", body: "corpo", headers: { "X-Um": "1", Host: "outro" } });
console.log(request.method, request.url, request.headers.get("content-type"), request.headers.get("x-um"), request.redirect, request.bodyUsed);
const again = new Request(request, { headers: { b: "2" } });
console.log(again.method, again.url, again.headers.get("x-um"), again.headers.get("b"), request.bodyUsed);
attempt("get with body", () => new Request("http://a.test/", { body: "x" }));
attempt("bad url", () => new Request("/so/caminho"));
attempt("credentials", () => new Request("http://a:b@c.test/"));
attempt("trace", () => new Request("http://a.test/", { method: "TRACE" }));

const plain = new Response("olá");
console.log(plain.status, plain.ok, plain.type, plain.url === "", plain.headers.get("content-type"), plain.redirected);
attempt("status", () => new Response("", { status: 99 }));
attempt("no body", () => new Response("x", { status: 204 }));
console.log(Response.error().type, Response.error().status, Response.redirect("http://a.test/x", 301).headers.get("location"));
attempt("redirect status", () => Response.redirect("http://a.test/", 200));
attempt("immutable", () => Response.redirect("http://a.test/").headers.set("a", "b"));

async function bodies(): Promise<void> {
  console.log(await again.text(), again.bodyUsed);
  const copy = plain.clone();
  console.log(await plain.text(), plain.bodyUsed, copy.bodyUsed, await copy.text());
  try {
    await plain.text();
  } catch (error) {
    console.log("twice", error instanceof TypeError);
  }
  const json = Response.json({ a: [1, 2, { b: "ç" }] }, { status: 201, statusText: "Feito" });
  console.log(json.status, json.statusText, json.headers.get("content-type"), await json.clone().text());
  const value = await json.json();
  console.log(typeof value === "object" && value !== null && "a" in value && Array.isArray(value.a) ? value.a.length : -1);
  try {
    await new Response("{").json();
  } catch (error) {
    console.log("json", error instanceof SyntaxError);
  }
  const bytes = await new Response(new Uint8Array([1, 2, 255, 0, 7])).bytes();
  console.log(bytes.length, bytes[2], bytes[4]);
  const buffer = await new Response(new Uint8Array([9, 8, 7, 6]).subarray(1, 3)).arrayBuffer();
  console.log(buffer.byteLength, new Uint8Array(buffer)[0]);
  console.log(await new Response(new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0xff])).text() === "a\ufffd", (await new Response(null).text()).length);
  const form = new Response(new URLSearchParams({ a: "1 2", b: "&" }));
  console.log(form.headers.get("content-type"), await form.text());
}
void bodies();
