// The old Stream.pipe into a destination that is not a Writable (an http
// ClientRequest is an OutgoingMessage): its write/end/on/emit are found by
// name, an empty chunk writes nothing (KNOWN_ISSUES §111). Compared with Node.
import { console } from "native:console";
import http from "native:http";
import { Stream } from "native:stream";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "native:string";

const server = http.createServer((req: IncomingMessage, res: ServerResponse): void => {
  let got = "";
  req.setEncoding("utf8");
  req.on("data", (chunk: string): void => { got += chunk; });
  req.on("end", (): void => {
    console.log("server got " + got);
    res.end("ok");
    server.close();
  });
});
server.listen(0, (): void => {
  const req = http.request({ port: (server.address() as AddressInfo).port, method: "POST" });
  console.log("writable " + String(req.writable));
  const src = new Stream();
  src.pipe(req);
  src.emit("data", "ab");
  src.emit("data", "");
  src.emit("data", "cd");
  src.emit("end");
  req.on("response", (res: IncomingMessage): void => { res.resume(); });
});
