// The http client against raw responses, compared with Node: keep-alive reuse
// through an Agent, chunked responses with trailers, 100 Continue
// ('information'/'continue'), HEAD and 304 without body, a parse error, a
// connection closed before any response ('socket hang up'), a body delimited
// by the end of the connection and an upgrade.
import { console } from "native:console";
import http from "native:http";
import net from "native:net";
import type { IncomingMessage, InformationEvent, HttpParserError } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import type { Buffer } from "native:buffer";
import "native:string";

/** The canned reply for a request path. */
function reply(path: string): string | null {
  if (path === "/keep") return "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: keep-alive\r\n\r\nkeep";
  if (path === "/chunked") return "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: keep-alive\r\n\r\n4\r\nwiki\r\n5\r\npedia\r\n0\r\nX-Total: 9\r\n\r\n";
  if (path === "/continue") return "HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\nok";
  if (path === "/head") return "HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n";
  if (path === "/304") return "HTTP/1.1 304 Not Modified\r\nETag: x\r\n\r\n";
  if (path === "/bad") return "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nTransfer-Encoding: chunked\r\n\r\n6\r\nfoobar\r\n0\r\n\r\n";
  if (path === "/eof") return "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\nuntil the end";
  if (path === "/upgrade") return "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\nafter-upgrade";
  return null;
}

const server = net.createServer((socket: Socket): void => {
  let pending = "";
  socket.setEncoding("latin1");
  socket.on("data", (chunk: string): void => {
    pending = pending + chunk;
    while (true) {
      const end = pending.indexOf("\r\n\r\n");
      if (end < 0) return;
      const head = pending.slice(0, end);
      pending = pending.slice(end + 4);
      const path = head.split(" ")[1] ?? "/";
      const lengthAt = head.toLowerCase().indexOf("content-length: ");
      if (lengthAt >= 0) {
        const length = parseInt(head.slice(lengthAt + 16), 10);
        pending = pending.slice(length);
      }
      const answer = reply(path);
      if (answer === null) {
        socket.destroy();
        return;
      }
      if (path === "/eof" || path === "/upgrade" || path === "/bad") socket.end(answer);
      else socket.write(answer);
    }
  });
  socket.on("error", (): void => {});
});

function get(port: number, path: string, method: string, agent: http.Agent | false, label: string, next: () => void): void {
  const req = http.request({ host: "127.0.0.1", port: port, path: path, method: method, agent: agent }, (res: IncomingMessage): void => {
    res.setEncoding("latin1");
    let body = "";
    res.on("data", (chunk: string): void => {
      body = body + chunk;
    });
    res.on("end", (): void => {
      const trailers = res.rawTrailers.join(",");
      console.log(label + " " + res.statusCode + " " + res.statusMessage + " body=[" + body + "]" + (trailers.length > 0 ? " trailers=" + trailers : "") + " reused=" + req.reusedSocket);
    });
  });
  req.on("information", (info: InformationEvent): void => {
    console.log(label + " information " + info.statusCode + " " + info.statusMessage);
  });
  req.on("continue", (): void => {
    console.log(label + " continue");
  });
  req.on("upgrade", (res: IncomingMessage, socket: Socket, head: Buffer): void => {
    console.log(label + " upgrade " + res.statusCode + " " + res.headers["upgrade"] + " head=" + head.toString());
    socket.destroy();
  });
  req.on("error", (error: HttpParserError): void => {
    console.log(label + " error " + error.code + " " + error.message + (error.bytesParsed !== undefined ? " at " + error.bytesParsed : ""));
  });
  req.on("close", (): void => {
    next();
  });
  if (method === "POST") {
    req.setHeader("Expect", "100-continue");
    req.end("hi");
  } else {
    req.end();
  }
}

server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const steps: Array<[string, string, http.Agent | false, string]> = [
    ["/keep", "GET", agent, "1.keep"],
    ["/keep", "GET", agent, "2.keep-again"],
    ["/chunked", "GET", agent, "3.chunked"],
    ["/continue", "POST", false, "4.continue"],
    ["/head", "HEAD", false, "5.head"],
    ["/304", "GET", false, "6.not-modified"],
    ["/bad", "GET", false, "7.bad"],
    ["/missing", "GET", false, "8.hangup"],
    ["/eof", "GET", false, "9.eof"],
    ["/upgrade", "GET", false, "10.upgrade"],
  ];
  let index = 0;
  const run = (): void => {
    if (index === steps.length) {
      agent.destroy();
      server.close();
      console.log("CLIENT_WIRE_DONE");
      return;
    }
    const [path, method, useAgent, label] = steps[index]!;
    index += 1;
    get(port, path, method, useAgent, label, run);
  };
  run();
});
