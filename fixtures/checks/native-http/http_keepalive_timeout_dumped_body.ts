// The server answers before the request body has arrived; the rest of the body
// is dumped. Data does not reset the keep-alive timeout (Node resets it only
// when a new request's head is complete), so once the client stops sending, the
// idle connection is closed by keepAliveTimeout. Resetting on every chunk left
// it open forever (test-http-dump-req-when-res-ends hung). Compared with Node.
import http from "native:http";
import net from "native:net";
import { console } from "native:console";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "native:string";

let dumpedRequest = false;
const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  req.on("resume", () => { dumpedRequest = true; });
  res.end("early");
});
server.keepAliveTimeout = 100;

server.listen(0, () => {
  const client = net.connect((server.address() as AddressInfo).port);
  let response = "";
  let sentMore = false;
  client.on("connect", () => {
    client.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100000\r\n\r\n0123456789");
  });
  client.on("data", (chunk) => {
    response += chunk.toString();
    if (!sentMore && response.indexOf("early") >= 0) {
      sentMore = true;
      // More of the body after the response: it is dumped, the timeout stays armed.
      client.write("x".repeat(4096));
    }
  });
  client.on("end", () => {
    console.log("status line: " + response.slice(0, response.indexOf("\r\n")));
    console.log("dumped: " + dumpedRequest);
    console.log("closed by the server");
    client.end();
    server.close();
  });
});
