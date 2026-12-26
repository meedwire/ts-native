// native:http2 writes the bytes Node's nghttp2 writes, over a duplexPair (each
// buffer Node hands a JS stream is one write, so one 'data' on the other side):
// header blocks from nghttp2's deflater (dynamic table reused by the second
// request, Huffman, a table size update when the client limits its table to 0),
// PADDING_STRATEGY_ALIGNED and PADDING_STRATEGY_MAX on HEADERS and DATA, DATA
// cut at 16384 bytes. Each direction is logged apart (between the two only the
// stream scheduling orders them) and responses carry a fixed `date`. Compared with Node.
import http2 from "native:http2";
import type { ClientHttp2Session, ServerHttp2Stream } from "native:http2";
import { duplexPair } from "native:stream";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";

function show(chunk: Uint8Array): string {
  return chunk.length + " " + (chunk.length > 48 ? "(" + chunk[0] + "," + chunk[1] + "," + chunk[2] + " type " + chunk[3] + ")" : Buffer.from(chunk).toString("hex"));
}

function run(label: string, padding: number, clientTable: number, body: string, requests: number, next: () => void): void {
  const toServer: string[] = [];
  const toClient: string[] = [];
  const server = http2.createServer({ paddingStrategy: padding });
  server.on("stream", (stream: ServerHttp2Stream, headers): void => {
    stream.respond({ ":status": 200, "content-type": "text/plain", "date": "Sun, 04 Oct 2026 12:00:00 GMT", "x-path": "" + headers[":path"] });
    stream.end(body);
  });
  const [clientSide, serverSide] = duplexPair();
  serverSide.on("data", (chunk: Uint8Array): void => { toServer.push(show(chunk)); });
  clientSide.on("data", (chunk: Uint8Array): void => { toClient.push(show(chunk)); });
  server.emit("connection", serverSide);
  const options = clientTable >= 0
    ? { paddingStrategy: padding, maxDeflateDynamicTableSize: clientTable, createConnection: () => clientSide }
    : { paddingStrategy: padding, createConnection: () => clientSide };
  const client: ClientHttp2Session = http2.connect("http://localhost:80", options);
  let index = 0;
  const one = (): void => {
    const req = client.request({ ":path": "/item/" + index, "user-agent": "wire-test", "x-request": "r" + index });
    let received = 0;
    req.on("data", (chunk: Uint8Array): void => { received += chunk.length; });
    req.on("end", (): void => {
      toClient.push("(response " + index + ": " + received + " bytes)");
      index += 1;
      if (index < requests) { one(); return; }
      client.close();
      clientSide.on("close", (): void => {
        console.log(label + " client -> server");
        for (let i = 0; i < toServer.length; i++) console.log("  " + toServer[i]);
        console.log(label + " server -> client");
        for (let i = 0; i < toClient.length; i++) console.log("  " + toClient[i]);
        next();
      });
    });
    req.end();
  };
  one();
}

run("aligned", http2.constants.PADDING_STRATEGY_ALIGNED, -1, "<h1>Hello World.</h1>", 2, (): void => {
  run("max", http2.constants.PADDING_STRATEGY_MAX, 0, "x".repeat(20000), 1, (): void => {
    console.log("done");
  });
});
