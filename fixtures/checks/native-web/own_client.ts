// The program's own HTTP client (own-http.ts) before servers of every kind: the reuse of connections, the ways a body is
// framed, and answers that no client may take. web-own.test.ts runs it with that client and compares it with Node.
import { console } from "native:console";
import "native:string";
import { JSON } from "native:json";
import { Map } from "native:map";
import { Buffer } from "native:buffer";
import net from "native:net";
import type { AddressInfo, Socket } from "native:net";
import { gzipped, zlibbed } from "./own_client_packed.ts";

const seen: string[] = [];
let connections = 0;

const answers = new Map<string, string>([
  ["/length", "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello"],
  ["/none", "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"],
  ["/chunks", "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\nA;name=value\r\n, chunked!\r\n0\r\nX-Trailer: 1\r\n\r\n"],
  ["/until-end", "HTTP/1.1 200 OK\r\n\r\nuntil the end"],
  ["/old", "HTTP/1.0 200 OK\r\n\r\nof HTTP/1.0"],
  ["/no-reason", "HTTP/1.1 200\r\nContent-Length: 2\r\n\r\nok"],
  ["/early", "HTTP/1.1 103 Early Hints\r\nLink: </a>\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\nlate"],
  ["/same-lengths", "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nX-Um: a\r\nX-Um: b\r\n\r\nok"],
  ["/spaces", "HTTP/1.1 200 OK\r\nX-Spaces: \t  a  b  \r\nX-Empty:\r\nContent-Length: 2\r\n\r\nok"],
  ["/closing", "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 2\r\n\r\nok"],
  // What no client may take.
  ["/two-lengths", "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nContent-Length: 6\r\n\r\nhello!"],
  ["/bad-length", "HTTP/1.1 200 OK\r\nContent-Length: 5x\r\n\r\nhello"],
  ["/minus", "HTTP/1.1 200 OK\r\nContent-Length: -5\r\n\r\nhello"],
  ["/space-colon", "HTTP/1.1 200 OK\r\nX-Um : 1\r\nContent-Length: 2\r\n\r\nok"],
  ["/no-colon", "HTTP/1.1 200 OK\r\nwhat\r\nContent-Length: 2\r\n\r\nok"],
  ["/nul", "HTTP/1.1 200 OK\r\nX-Um: a\0b\r\nContent-Length: 2\r\n\r\nok"],
  ["/lone-cr", "HTTP/1.1 200 OK\r\nX-Um: a\rSet-Cookie: b\r\nContent-Length: 2\r\n\r\nok"],
  ["/not-http", "HELLO 200 OK\r\nContent-Length: 2\r\n\r\nok"],
  ["/status", "HTTP/1.1 2x0 OK\r\nContent-Length: 2\r\n\r\nok"],
  ["/chunk-size", "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nZ\r\nhello\r\n0\r\n\r\n"],
  ["/chunk-long", "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nhello\r\n0\r\n\r\n"],
  ["/chunk-huge", "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nFFFFFFFFFFFFFFFFFF\r\nhello\r\n0\r\n\r\n"],
  ["/huge-head", "HTTP/1.1 200 OK\r\nX-Um: " + "a".repeat(100000) + "\r\nContent-Length: 2\r\n\r\nok"],
  ["/upgraded", "HTTP/1.1 101 Switching Protocols\r\nUpgrade: other\r\nConnection: Upgrade\r\n\r\n"],
]);
/** Those whose connection the server ends after the answer. */
const ends = ["/until-end", "/old", "/cut", "/cut-chunk", "/cut-head"];

function packed(path: string): Buffer | null {
  const zip = path.startsWith("/gzip") ? gzipped() : path === "/deflate" ? zlibbed() : null;
  if (zip === null) return null;
  let body = Buffer.from(zip);
  if (path === "/gzip-broken") body[body.length - 8] = body[body.length - 8]! ^ 1;
  if (path === "/gzip-twice") body = Buffer.concat([body, body]);
  const coding = path === "/deflate" ? "deflate" : path === "/gzip-x" ? "X-GZip" : "gzip";
  return Buffer.concat([Buffer.from("HTTP/1.1 200 OK\r\nContent-Encoding: " + coding + "\r\nContent-Length: " + body.length + "\r\n\r\n"), body]);
}

function reply(socket: Socket, method: string, path: string, count: number, head: string, body: string): void {
  if (path === "/count") {
    const text = "request " + count + " of its connection";
    socket.write("HTTP/1.1 200 OK\r\nContent-Length: " + text.length + "\r\n\r\n" + text);
  } else if (path === "/head") {
    // What the program sent, but the lines that name the client or the port.
    const lines = head.split("\r\n").slice(1).map((line) => line.toLowerCase()).filter((line) => line.startsWith("x-") || line.startsWith("content-"));
    const text = method + " " + lines.sort().join("|") + " " + body.length;
    socket.write("HTTP/1.1 200 OK\r\nContent-Length: " + Buffer.byteLength(text) + "\r\n\r\n" + text);
  } else if (path === "/stale" && count > 1) socket.destroy();
  else if (path === "/stale") socket.write(answers.get("/length")!);
  else if (path === "/latin") {
    socket.write(Buffer.from("HTTP/1.1 200 OK\r\nX-Um: ol\xe1\r\nContent-Length: 2\r\n\r\nok", "latin1"));
  } else if (path === "/cut") socket.write("HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\nhello");
  else if (path === "/cut-chunk") socket.write("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n");
  else if (path === "/cut-head") socket.write("HTTP/1.1 200 OK\r\nContent-Le");
  else if (path === "/bytes") {
    // One byte at a time.
    const whole = answers.get("/chunks")!;
    const step = (at: number): void => {
      if (at < whole.length) socket.write(whole.slice(at, at + 1), (): void => step(at + 1));
    };
    step(0);
  } else {
    const zip = packed(path);
    if (zip === null) socket.write(answers.get(path)!);
    else if (path === "/gzip-bytes") {
      const step = (at: number): void => {
        if (at < zip.length) socket.write(zip.subarray(at, at + 7), (): void => step(at + 7));
      };
      step(0);
    } else socket.write(zip);
  }
  if (ends.includes(path)) socket.end();
}

const server = net.createServer((socket: Socket): void => {
  connections += 1;
  let count = 0;
  let input = "";
  socket.setNoDelay(true);
  socket.on("error", (): void => {});
  socket.on("data", (chunk: Buffer): void => {
    input += chunk.toString("latin1");
    for (;;) {
      const end = input.indexOf("\r\n\r\n");
      if (end < 0) return;
      const head = input.slice(0, end);
      const length = /content-length: (\d+)/i.exec(head);
      const size = length === null ? 0 : Number(length[1]);
      if (input.length < end + 4 + size) return;
      const body = input.slice(end + 4, end + 4 + size);
      input = input.slice(end + 4 + size);
      count += 1;
      const first = head.split("\r\n")[0]!.split(" ");
      seen.push(first[1]!);
      reply(socket, first[0]!, first[1]!, count, head, body);
    }
  });
});

async function main(origin: string): Promise<void> {
  const tell = async (path: string, init?: RequestInit): Promise<void> => {
    let said = "";
    try {
      const response = await fetch(origin + path, init);
      said = String(response.status);
      const text = await response.text();
      said += " " + text.length + " " + JSON.stringify(text.slice(0, 40));
      for (const name of ["x-um", "x-spaces", "x-empty", "x-trailer"]) if (response.headers.has(name)) said += " " + name + "=" + JSON.stringify(response.headers.get(name));
    } catch (error) {
      said += " " + (error instanceof Error ? error.name : "?");
    }
    console.log(path, said.trim());
  };
  for (const path of answers.keys()) await tell(path);
  for (const path of ["/latin", "/cut", "/cut-chunk", "/cut-head", "/bytes"]) await tell(path);
  for (const path of ["/gzip", "/gzip-x", "/gzip-twice", "/gzip-bytes", "/gzip-broken", "/deflate"]) await tell(path);
  await tell("/length", { method: "HEAD" });
  await tell("/head", { method: "POST" });
  await tell("/head", { method: "PUT", body: "olá", headers: { "content-type": "a/b", "x-um": "1", "x-dois": "ol\u00e1" } });
  await tell("/head", { method: "DELETE" });
  await tell("/head", { method: "POST", body: "z".repeat(1000000), headers: { "content-type": "a/b" } });

  // One connection for what comes one after the other, and one for each of what comes together.
  await tell("/closing");
  let before = connections;
  for (let index = 0; index < 5; index += 1) await tell("/count");
  console.log("connections:", connections - before);
  await tell("/closing");
  before = connections;
  await Promise.all([1, 2, 3, 4].map(() => fetch(origin + "/length").then((response) => response.text())));
  console.log("together:", connections - before);

  // The server ends the connection when the second request comes: a GET goes again in a new one.
  await tell("/closing");
  await tell("/stale");
  await tell("/stale");
  console.log("asked:", seen.filter((path) => path === "/stale").length);
  server.close();
  console.log("done");
}

server.listen(0, "127.0.0.1", (): void => { void main("http://127.0.0.1:" + (server.address() as AddressInfo).port); });
