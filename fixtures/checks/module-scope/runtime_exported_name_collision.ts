import { console } from "native:console";
import http2 from "native:http2";
import type { AddressInfo } from "native:net";
import "native:string";
import { Bytes, Frame, FrameReader } from "./runtime_exported_name_collision_a.ts";

// A program's top-level names that a woven runtime exports from one internal
// file to another (the HTTP/2 core's Frame and FrameReader, the TLS core's
// Bytes): each keeps its own binding. The runtime's `new Frame(...)` used to
// build the program's Frame (a RangeError of the program's code inside the
// frame reader), the session never saw the client's frames. Checked against Node.

console.log(new Frame(8, 6).kind + " " + new Bytes(3).size + " " + new FrameReader().next());

const server = http2.createServer();
server.on("stream", (stream, headers): void => {
  stream.respond({ ":status": 200 });
  stream.end("body for " + headers[":path"]);
});
server.listen(0, (): void => {
  const client = http2.connect("http://localhost:" + (server.address() as AddressInfo).port);
  const req = client.request({ ":path": "/collision" });
  let body = "";
  req.setEncoding("utf8");
  req.on("response", (headers): void => { console.log("status " + headers[":status"]); });
  req.on("data", (chunk: string): void => { body += chunk; });
  req.on("end", (): void => {
    console.log(body);
    console.log(new Frame(0, 4).kind);
    client.close();
    server.close();
  });
  req.end();
});
