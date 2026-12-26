// A header value with a character above U+00FF is invalid (ERR_INVALID_CHAR), as
// Node's /[^\t\x20-\x7e\x80-\xff]/ over UTF-16 units; U+0080..U+00FF and tab are
// valid, control characters invalid. Strings are UTF-8 bytes here. Compared with Node.
import "native:string";
import { console } from "native:console";
import http from "native:http";
import type { ServerResponse } from "native:http";
function check(res: ServerResponse, value: string): void {
  try { res.setHeader("x-test", value); console.log("ok"); }
  catch (error) { console.log("throws " + (error instanceof TypeError && "code" in error ? String(error.code) : "?")); }
}
const server = http.createServer((req, res): void => {
  check(res, "plain");
  check(res, "café é ÿ");
  check(res, "fooഊSet-Cookie: x");
  check(res, "foo⠊bar");
  check(res, "tab\there");
  check(res, "nl\nhere");
  check(res, "Ā first above ff");
  res.end();
  server.close();
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address() as import("native:net").AddressInfo;
  http.get({ host: "127.0.0.1", port: address.port }, (res): void => { res.resume(); });
});
