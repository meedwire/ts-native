// http2.createSecureServer({ allowHTTP1: true }): one 'request' listener serves the client that negotiated
// http/1.1 (IncomingMessage/ServerResponse) and the one that negotiated h2, on the same port. The HTTP/1 side
// keeps the connection for the next request, reads a body, answers an 'upgrade', a request that is not HTTP and
// a 'checkContinue' through the events of the same server; close() ends once the idle connections are gone.
// Compared with Node.
import http2 from "native:http2";
import https from "native:https";
import tls from "native:tls";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key } from "../native-tls/tls_keys.ts";

const server = http2.createSecureServer({ key: agent1Key, cert: agent1Cert, allowHTTP1: true });
let sockets = 0;
server.on("secureConnection", (): void => { sockets += 1; });
server.on("request", (request, response): void => {
  let body = "";
  request.setEncoding("utf8");
  request.on("data", (chunk: string): void => { body += chunk; });
  request.on("end", (): void => {
    response.setHeader("x-version", request.httpVersion);
    response.statusCode = 201;
    response.end(request.method + " " + request.url + " [" + body + "]");
  });
});
server.on("upgrade", (request: IncomingMessage, socket: Socket): void => {
  console.log("server upgrade " + request.url + " " + request.headers.upgrade);
  socket.end("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n");
});
server.on("checkContinue", (request: IncomingMessage, response: ServerResponse): void => {
  console.log("server checkContinue " + request.url);
  response.writeContinue();
  response.end("go on");
});

const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });

function port(): number {
  return (server.address() as AddressInfo).port;
}

function http1(method: string, path: string, body: string, next: () => void): void {
  const request = https.request({ host: "127.0.0.1", port: port(), path, method, agent, rejectUnauthorized: false }, (response): void => {
    let text = "";
    response.setEncoding("utf8");
    response.on("data", (chunk: string): void => { text += chunk; });
    response.on("end", (): void => {
      console.log("http1 " + response.httpVersion + " " + response.statusCode + " x-version=" + response.headers["x-version"] + " " + text);
      next();
    });
  });
  request.end(body);
}

function h2(next: () => void): void {
  const client = http2.connect("https://localhost:" + port(), { rejectUnauthorized: false });
  const request = client.request({ ":path": "/two" });
  let text = "";
  request.setEncoding("utf8");
  request.on("response", (headers): void => { console.log("h2 " + headers[":status"] + " x-version=" + headers["x-version"]); });
  request.on("data", (chunk: string): void => { text += chunk; });
  request.on("end", (): void => { console.log("h2 " + text); });
  request.on("close", (): void => { client.close(next); });
}

/** Text written to the TLS connection as it is, and the first line of what comes back. */
function raw(text: string, next: () => void): void {
  const socket = tls.connect({ host: "127.0.0.1", port: port(), ALPNProtocols: ["http/1.1"], rejectUnauthorized: false }, (): void => { socket.write(text); });
  let answer = "";
  socket.setEncoding("utf8");
  socket.on("data", (chunk: string): void => { answer += chunk; });
  socket.on("error", (): void => {});
  socket.on("end", (): void => { socket.end(); });
  socket.on("close", (): void => {
    console.log("raw " + answer.split("\r\n")[0]);
    next();
  });
}

server.listen(0, (): void => {
  http1("GET", "/one", "", (): void => {
    http1("POST", "/body", "some text", (): void => {
      console.log("connections " + sockets);
      h2((): void => {
        raw("GET /up HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n", (): void => {
          raw("GET /slow HTTP/1.1\r\nHost: x\r\nConnection: close\r\nExpect: 100-continue\r\n\r\n", (): void => {
            raw("not http\r\n\r\n", (): void => {
              server.close((): void => { console.log("closed"); });
            });
          });
        });
      });
    });
  });
});
