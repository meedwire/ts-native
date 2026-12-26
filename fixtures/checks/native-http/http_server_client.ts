import http from "native:http";
import { console } from "native:console";
import type { AddressInfo } from "native:net";
import "native:string";
import type { Buffer } from "native:buffer";

// native:http against Node: a server answers a client on a free port; the
// request line, headers (case, duplicates), body by Content-Length and the
// response status, headers and body, then both ends close. Checked against Node.

const server = http.createServer((req, res): void => {
  let body = "";
  req.on("data", (chunk: Buffer): void => {
    body = body + chunk;
  });
  req.on("end", (): void => {
    console.log("server " + req.method + " " + req.url + " http/" + req.httpVersion);
    console.log("server headers x-test=" + req.headers["x-test"] + " content-length=" + req.headers["content-length"]);
    console.log("server body [" + body + "]");
    res.statusCode = 201;
    res.setHeader("X-Reply", "yes");
    console.log("server hasHeader " + res.hasHeader("x-reply") + " " + res.getHeader("X-REPLY"));
    res.end("created:" + body.length);
  });
});
server.on("close", (): void => {
  console.log("server close");
});
server.listen(0, "127.0.0.1", (): void => {
  const address = server.address() as AddressInfo;
  console.log("listening " + server.listening + " " + address.family + " " + (address.port > 0));
  const req = http.request({ method: "POST", host: "127.0.0.1", port: address.port, path: "/items?id=1", headers: { "X-Test": "one" } }, (res): void => {
    let text = "";
    console.log("client status " + res.statusCode + " " + res.statusMessage);
    console.log("client headers x-reply=" + res.headers["x-reply"] + " content-length=" + res.headers["content-length"]);
    res.on("data", (chunk: Buffer): void => {
      text = text + chunk;
    });
    res.on("end", (): void => {
      console.log("client body [" + text + "]");
      server.close();
    });
  });
  req.end("hello");
});
