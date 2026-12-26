// The http server over raw sockets, compared with Node: parse errors
// ('clientError' with code/reason/bytesParsed), Node's own 400/431 replies,
// HTTP/1.1 without Host, pipelined requests, a chunked body with trailers,
// Expect: 100-continue, HEAD, HTTP/1.0 and an upgrade.
import { console } from "native:console";
import { JSON } from "native:json";
import http from "native:http";
import net from "native:net";
import type { IncomingMessage, ServerResponse, HttpParserError } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import type { Buffer } from "native:buffer";
import "native:string";

/** Sends `raw`, half-closes, prints what came back (Date lines out: they change). */
function exchange(port: number, raw: string, label: string, next: () => void): void {
  const client = net.connect(port, "127.0.0.1", (): void => {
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

function withServer(setup: (server: http.Server) => void, run: (port: number, done: () => void) => void, next: () => void): void {
  const server = http.createServer();
  setup(server);
  server.listen(0, "127.0.0.1", (): void => {
    run((server.address() as AddressInfo).port, (): void => {
      server.close();
      next();
    });
  });
}

function step1(next: () => void): void {
  // clientError details; the handler answers.
  const cases = [
    "GETX / HTTP/1.1\r\nHost: a\r\n\r\n",
    "GET / HTTP/1.1\r\nHost: a\r\nDummy: x\rContent-Length: 1\r\n\r\n",
    "POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\nab",
    "POST / HTTP/1.1\r\nHost: a\r\nTransfer-Encoding: eee, chunked\r\nContent-Length: 3\r\n\r\nabc",
    "POST / HTTP/1.1\r\nHost: a\r\nTransfer-Encoding: gzip\r\n\r\n",
    "GET / HTTP/1.1\r\nHo st: a\r\n\r\n",
  ];
  withServer((server: http.Server): void => {
    server.on("request", (_req: IncomingMessage, res: ServerResponse): void => {
      res.end("unexpected");
    });
    server.on("clientError", (error: HttpParserError, socket: Socket): void => {
      console.log("1 clientError " + error.code + " [" + error.reason + "] at " + error.bytesParsed + " " + error.message);
      socket.end("HTTP/1.1 400 Bad Request\r\nContent-Length: 3\r\n\r\nbad");
    });
  }, (port: number, done: () => void): void => {
    let index = 0;
    const run = (): void => {
      if (index === cases.length) {
        done();
        return;
      }
      exchange(port, cases[index]!, "1." + index, run);
      index += 1;
    };
    run();
  }, next);
}

function step2(next: () => void): void {
  // Without a clientError listener: Node's own replies; HTTP/1.1 without Host.
  withServer((server: http.Server): void => {
    server.on("request", (req: IncomingMessage, res: ServerResponse): void => {
      res.end("ok " + req.url);
    });
  }, (port: number, done: () => void): void => {
    exchange(port, "GET / HTTP/1.1\r\nBad Header\r\n\r\n", "2.bad", (): void => {
      let big = "";
      for (let index = 0; index < 1700; index++) big = big + "aaaaaaaaaa";
      exchange(port, "GET / HTTP/1.1\r\nHost: a\r\nCookie: " + big + "\r\n\r\n", "2.overflow", (): void => {
        exchange(port, "GET /nohost HTTP/1.1\r\n\r\n", "2.nohost", done);
      });
    });
  }, next);
}

function step3(next: () => void): void {
  // Pipelining, chunked body with trailers, HEAD, HTTP/1.0, Expect: 100-continue.
  withServer((server: http.Server): void => {
    server.on("request", (req: IncomingMessage, res: ServerResponse): void => {
      let body = "";
      req.setEncoding("latin1");
      req.on("data", (chunk: string): void => {
        body = body + chunk;
      });
      req.on("end", (): void => {
        const trailer = req.trailers["x-sum"];
        res.setHeader("X-Url", req.url ?? "");
        res.end(req.method + " " + req.httpVersion + " body=" + body + (trailer !== undefined ? " trailer=" + trailer : ""));
      });
    });
  }, (port: number, done: () => void): void => {
    exchange(port,
      "GET /a HTTP/1.1\r\nHost: h\r\n\r\n" +
      "POST /b HTTP/1.1\r\nHost: h\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\nX-Sum: 5\r\n\r\n" +
      "HEAD /c HTTP/1.1\r\nHost: h\r\nConnection: close\r\n\r\n",
      "3.pipeline", (): void => {
        exchange(port, "GET /old HTTP/1.0\r\n\r\n", "3.http10", (): void => {
          exchange(port, "POST /e HTTP/1.1\r\nHost: h\r\nExpect: 100-continue\r\nContent-Length: 2\r\n\r\nhi", "3.continue", done);
        });
      });
  }, next);
}

function step4(next: () => void): void {
  // Upgrade with a listener: the socket and the bytes after the head.
  withServer((server: http.Server): void => {
    server.on("upgrade", (req: IncomingMessage, socket: Socket, head: Buffer): void => {
      console.log("4 upgrade " + req.headers["upgrade"] + " head=" + head.toString());
      socket.end("HTTP/1.1 101 Switching Protocols\r\nUpgrade: echo\r\nConnection: Upgrade\r\n\r\nwelcome");
    });
  }, (port: number, done: () => void): void => {
    exchange(port, "GET /ws HTTP/1.1\r\nHost: h\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\nfirst-bytes", "4.upgrade", done);
  }, next);
}

step1((): void => {
  step2((): void => {
    step3((): void => {
      step4((): void => {
        console.log("WIRE_DONE");
      });
    });
  });
});
