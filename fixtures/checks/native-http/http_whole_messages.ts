// What the server does with a message that is whole in one read or one write, compared with Node: heads that repeat the
// previous one's text or change it, heads cut in pieces, pipelined heads, every shape of `end(text)` with the order of
// 'prefinish', 'finish' and its callback, a second reader on the request's socket, and an idle time set, dropped and set again.
import { console } from "native:console";
import { JSON } from "native:json";
import http from "native:http";
import net from "native:net";
import type { IncomingMessage, ServerResponse, HttpParserError } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import type { Buffer } from "native:buffer";
import { setTimeout } from "native:timers";
import "native:string";

const log: string[] = [];

function serve(handler: (req: IncomingMessage, res: ServerResponse) => void, run: (port: number, done: () => void) => void, next: () => void): void {
  const server = http.createServer(handler);
  server.on("clientError", (error: HttpParserError, socket: Socket): void => {
    log.push("clientError " + error.code + " at " + error.bytesParsed + " of " + (error.rawPacket as Buffer).toString("latin1").length);
    socket.end("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n");
  });
  server.listen(0, "127.0.0.1", (): void => {
    run((server.address() as AddressInfo).port, (): void => {
      server.close();
      for (const line of log) console.log(line);
      log.length = 0;
      next();
    });
  });
}

/** Sends the pieces one at a time, each after the answer to the one before when `waits`, and prints all that came back. */
function talk(port: number, label: string, pieces: string[], waits: boolean, next: () => void): void {
  const client = net.connect(port, "127.0.0.1");
  client.setNoDelay(true);
  let reply = "";
  let sent = 0;
  const send = (): void => {
    if (sent === pieces.length) {
      client.end();
      return;
    }
    client.write(pieces[sent]!);
    sent += 1;
    if (!waits) setTimeout(send, 15);
  };
  client.on("connect", send);
  client.on("data", (chunk: Buffer): void => {
    reply += chunk.toString("latin1");
    if (waits) setTimeout(send, 5);
  });
  client.on("error", (): void => {});
  client.on("close", (): void => {
    const lines = reply.split("\r\n").filter((line: string): boolean => !line.startsWith("Date: "));
    log.push(label + " => " + JSON.stringify(lines.join("|")));
    next();
  });
}

const HOST = "Host: a\r\n";

function heads(next: () => void): void {
  serve((req: IncomingMessage, res: ServerResponse): void => {
    let body = "";
    req.on("data", (chunk: Buffer): void => { body += chunk.toString(); });
    req.on("end", (): void => {
      res.end(req.method + " " + req.url + " " + req.httpVersion + " " + JSON.stringify(req.rawHeaders) + " " + JSON.stringify(req.headers) + " [" + body + "]");
    });
  }, (port: number, done: () => void): void => {
    talk(port, "repeated", [
      "GET /a HTTP/1.1\r\n" + HOST + "Accept: x\r\nCookie: k=1\r\n\r\n",
      "GET /a HTTP/1.1\r\n" + HOST + "Accept: x\r\nCookie: k=1\r\n\r\n",
      "GET /ab HTTP/1.1\r\n" + HOST + "Accept: xy\r\nCookie: k=2\r\n\r\n",
      "GET /b HTTP/1.1\r\n" + HOST + "accept: x\r\n\r\n",
      "POST /b HTTP/1.1\r\n" + HOST + "Content-Length: 3\r\n\r\nabc",
      "POST /b HTTP/1.1\r\n" + HOST + "Content-Length: 05\r\n\r\nabcde",
      "GET / HTTP/1.1\r\n" + HOST + "Empty:\r\nSpaces: \t v w \t\r\nX: 1\r\nx: 2\r\nHost: b\r\n\r\n",
      "GET /name HTTP/1.1\r\n" + HOST + "Name: caf\u00e9\r\n\r\n",
      "GET /old HTTP/1.0\r\nConnection: keep-alive\r\n\r\n",
      "GET /last HTTP/1.0\r\n\r\n",
    ], true, (): void => {
      talk(port, "pieces", ["GE", "T /p HTT", "P/1.1\r\nHo", "st: a\r\nConnection: close\r\nA: 1", "2\r", "\n\r", "\n"], false, (): void => {
        talk(port, "pipelined", ["GET /1 HTTP/1.1\r\n" + HOST + "\r\nPOST /2 HTTP/1.1\r\n" + HOST + "Content-Length: 2\r\n\r\nhi\r\nGET /3 HTTP/1.1\r\n" + HOST + "Connection: close\r\n\r\n"], true, (): void => {
          talk(port, "folded", ["GET /f HTTP/1.1\r\n" + HOST + "Fold: a\r\n b\r\nConnection: close\r\n\r\n"], true, (): void => {
            talk(port, "two lengths", ["POST /l HTTP/1.1\r\n" + HOST + "Content-Length: 1\r\nContent-Length: 1\r\n\r\na"], true, (): void => {
              talk(port, "chunked", ["POST /c HTTP/1.1\r\n" + HOST + "Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n2\r\nok\r\n0\r\n\r\n"], true, (): void => {
                talk(port, "no colon", ["GET /ok HTTP/1.1\r\n" + HOST + "\r\n", "GET /n HTTP/1.1\r\n" + HOST + "Bad\r\n\r\n"], true, (): void => {
                  talk(port, "bad url", ["GET /\u00ff HTTP/1.1\r\n" + HOST + "\r\n"], true, done);
                });
              });
            });
          });
        });
      });
    });
  }, next);
}

function endings(next: () => void): void {
  serve((req: IncomingMessage, res: ServerResponse): void => {
    const url = req.url!;
    res.on("prefinish", (): void => { log.push(url + " prefinish"); });
    res.on("finish", (): void => { log.push(url + " finish"); });
    res.on("close", (): void => { log.push(url + " close"); });
    const called = (): void => { log.push(url + " callback"); };
    if (url === "/text") res.end("ok", called);
    else if (url === "/utf8") res.end("h\u00e9 \u20ac", "utf8", called);
    else if (url === "/latin1") res.end("h\u00e9", "latin1", called);
    else if (url === "/hex") res.end("6869", "hex", called);
    else if (url === "/header") { res.setHeader("X-Name", "a, b"); res.end("h\u00e9", called); }
    else if (url === "/chunked") { res.setHeader("Transfer-Encoding", "chunked"); res.end("ok", called); }
    else if (url === "/length") { res.setHeader("Content-Length", 2); res.end("ok", called); }
    else if (url === "/204") { res.statusCode = 204; res.end("ok", called); }
    else if (url === "/304") { res.writeHead(304); res.end("ok", called); }
    else if (url === "/head") { res.writeHead(201, { "X-A": "1" }); res.end("ok", called); }
    else if (url === "/written") { res.write("a"); res.end("b", called); }
    else if (url === "/corked") { res.cork(); res.end("ok", called); }
    else if (url === "/empty") res.end("", called);
    else res.end(called);
    log.push(url + " ended " + res.writableEnded + " " + res.headersSent + " " + res.writableFinished);
  }, (port: number, done: () => void): void => {
    const urls = ["/text", "/utf8", "/latin1", "/hex", "/header", "/chunked", "/length", "/204", "/304", "/head", "/written", "/corked", "/empty", "/none"];
    talk(port, "endings", urls.map((url: string): string => "GET " + url + " HTTP/1.1\r\n" + HOST + "\r\n"), true, (): void => {
      talk(port, "HEAD", ["HEAD /text HTTP/1.1\r\n" + HOST + "Connection: close\r\n\r\n"], true, done);
    });
  }, next);
}

function readers(next: () => void): void {
  let requests = 0;
  serve((req: IncomingMessage, res: ServerResponse): void => {
    requests += 1;
    if (requests === 2) {
      const onData = (chunk: Buffer): void => {
        log.push("socket data " + chunk.length);
        req.socket.removeListener("data", onData);
      };
      req.socket.on("data", onData);
    }
    res.end("n" + requests);
  }, (port: number, done: () => void): void => {
    const one = "GET /r HTTP/1.1\r\n" + HOST + "\r\n";
    talk(port, "readers", [one, one, one, one], true, done);
  }, next);
}

function idle(next: () => void): void {
  const server = net.createServer((socket: Socket): void => {
    let fired = 0;
    socket.on("timeout", (): void => { fired += 1; });
    socket.resume();
    socket.setTimeout(200);
    socket.setTimeout(0);
    setTimeout((): void => {
      log.push("dropped " + fired + " " + socket.timeout);
      socket.setTimeout(600);
      setTimeout((): void => { socket.setTimeout(0); socket.setTimeout(600); }, 300);
      setTimeout((): void => { log.push("restarted " + fired); }, 700);
      setTimeout((): void => {
        log.push("fired " + fired + " " + socket.timeout);
        socket.setTimeout(100);
      }, 1400);
      setTimeout((): void => {
        log.push("again " + fired);
        socket.destroy();
        server.close();
      }, 1900);
    }, 400);
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client = net.connect((server.address() as AddressInfo).port, "127.0.0.1");
    client.on("error", (): void => {});
    client.on("close", (): void => {
      for (const line of log) console.log(line);
      next();
    });
  });
}

heads((): void => endings((): void => readers((): void => idle((): void => { console.log("done"); }))));
