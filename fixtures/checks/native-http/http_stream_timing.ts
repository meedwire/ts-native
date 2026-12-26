// Compared with Node: `once('data')` starts a Readable's flow as `on('data')`
// does; a connection that sends nothing gets 408 after headersTimeout (the
// clock starts with the connection, not at the first byte); a request body
// read through once('data') is not dumped when the response finishes.
import { console } from "native:console";
import { JSON } from "native:json";
import { Readable } from "native:stream";
import http from "native:http";
import net from "native:net";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import { Buffer } from "native:buffer";
import "native:string";

function onceFlow(next: () => void): void {
  const readable = new Readable({ read(): void {} });
  readable.push("a");
  readable.push("b");
  readable.push(null);
  readable.once("data", (chunk: Buffer): void => {
    console.log("once data " + chunk.toString());
  });
  readable.on("end", (): void => {
    console.log("once end");
    next();
  });
}

function idleTimeout(next: () => void): void {
  const server = http.createServer({ headersTimeout: 200, requestTimeout: 0, keepAliveTimeout: 0, connectionsCheckingInterval: 50 }, (): void => {
    console.log("idle: unexpected request");
  });
  server.listen(0, "127.0.0.1", (): void => {
    const client: Socket = net.connect((server.address() as AddressInfo).port, "127.0.0.1");
    client.setEncoding("latin1");
    let reply = "";
    client.on("data", (chunk: string): void => {
      reply = reply + chunk;
    });
    client.on("error", (): void => {});
    client.on("close", (): void => {
      console.log("idle => " + JSON.stringify(reply));
      server.close();
      next();
    });
  });
}

function bodyNotDumped(next: () => void): void {
  const server = http.createServer((req: IncomingMessage, res: ServerResponse): void => {
    req.once("data", (chunk: Buffer): void => {
      req.pause();
      res.writeHead(200);
      res.end();
      res.on("finish", (): void => {
        console.log("body chunk=" + chunk.length + " dumped=" + String(req._dumped));
      });
    });
  });
  server.listen(0, "127.0.0.1", (): void => {
    const req = http.request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, method: "POST", path: "/", agent: false }, (res: IncomingMessage): void => {
      res.resume();
      res.on("end", (): void => {
        server.close();
        next();
      });
    });
    req.end(Buffer.alloc(64));
  });
}

onceFlow((): void => {
  idleTimeout((): void => {
    bodyNotDumped((): void => {
      console.log("STREAM_TIMING_DONE");
    });
  });
});
