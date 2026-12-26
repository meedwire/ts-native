// The headers http adds by itself, compared with Node: a client request with
// setDefaultHeaders: false (no Host/Connection/Content-Length/Transfer-Encoding
// of its own) or setHost: false; a 204/304 response with a user
// "Transfer-Encoding: chunked" (no zero chunk, the connection closes); a
// response whose Connection header was removed (none sent, still keep-alive).
import { console } from "native:console";
import { JSON } from "native:json";
import http from "native:http";
import net from "native:net";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

/** Sends `raw`, half-closes, prints the reply without its Date line. */
function exchange(port: number, raw: string, label: string, next: () => void): void {
  const client: Socket = net.connect(port, "127.0.0.1", (): void => {
    client.end(raw);
  });
  client.setEncoding("latin1");
  let reply = "";
  client.on("data", (chunk: string): void => {
    reply = reply + chunk;
  });
  client.on("error", (): void => {});
  client.on("close", (): void => {
    const lines = reply.split("\r\n").filter((line: string): boolean => !line.startsWith("Date: "));
    console.log(label + " => " + JSON.stringify(lines.join("|")));
    next();
  });
}

const server = http.createServer((req: IncomingMessage, res: ServerResponse): void => {
  if (req.url === "/204" || req.url === "/304") {
    res.writeHead(req.url === "/204" ? 204 : 304, { "Transfer-Encoding": "chunked" });
    res.end();
    return;
  }
  if (req.url === "/no-connection") {
    res.removeHeader("connection");
    res.setHeader("Content-Length", "2");
    res.end("ok");
    return;
  }
  const shown = req.rawHeaders.map((value: string): string => value.startsWith("127.0.0.1:") ? "127.0.0.1:PORT" : value);
  console.log(req.url + " rawHeaders=" + shown.join(","));
  res.setHeader("Connection", "close");
  res.end("done");
});

server.listen(0, "127.0.0.1", (): void => {
  const port = (server.address() as AddressInfo).port;
  const request = (path: string, options: http.RequestOptions, next: () => void): void => {
    const req = http.request({ host: "127.0.0.1", port: port, path: path, method: "POST", agent: false, ...options }, (res: IncomingMessage): void => {
      res.resume();
      res.on("end", (): void => {
        next();
      });
    });
    req.end("body");
  };
  request("/no-defaults", { setDefaultHeaders: false, headers: ["host", "example", "x-one", "1"] }, (): void => {
    request("/no-host", { setHost: false, headers: { "x-two": "2" } }, (): void => {
      request("/defaults", { headers: { "x-three": "3" } }, (): void => {
        exchange(port, "GET /204 HTTP/1.1\r\nHost: h\r\n\r\n", "204", (): void => {
          exchange(port, "GET /304 HTTP/1.1\r\nHost: h\r\n\r\n", "304", (): void => {
            exchange(port, "GET /no-connection HTTP/1.1\r\nHost: h\r\n\r\n", "no-connection", (): void => {
              server.close();
              console.log("HEADER_DEFAULTS_DONE");
            });
          });
        });
      });
    });
  });
});
