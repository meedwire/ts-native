// http.createServer / new http.Server with the IncomingMessage and
// ServerResponse options: each request and response is an instance of the
// given subclass (the runtime stored the classes and built the base ones), and
// the listener is typed with them. Checked against Node.
import { console } from "native:console";
import "native:string";
import http, { type IncomingMessage, type ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";

class TaggedRequest extends http.IncomingMessage {
  agent(): string {
    const value = this.headers["user-agent"];
    return typeof value === "string" ? value : "unknown";
  }
}

class TaggedResponse extends http.ServerResponse {
  status(code: number): this {
    this.statusCode = code;
    return this;
  }
}

const server = http.createServer({ IncomingMessage: TaggedRequest, ServerResponse: TaggedResponse },
  (req: TaggedRequest, res: TaggedResponse): void => {
    console.log("server", req instanceof TaggedRequest, res instanceof TaggedResponse, req.agent());
    res.status(201).end("done");
  });

const plain = new http.Server((req: IncomingMessage, res: ServerResponse): void => {
  console.log("plain", req instanceof TaggedRequest, res instanceof TaggedResponse);
  res.end();
});

server.listen(0, (): void => {
  const port = (server.address() as AddressInfo).port;
  http.get({ port, headers: { "User-Agent": "fixture" } }, (res: IncomingMessage): void => {
    let body = "";
    res.setEncoding("utf8");
    res.on("data", (chunk: string): void => { body += chunk; });
    res.on("end", (): void => {
      console.log("client", res.statusCode, body);
      server.close();
      plain.listen(0, (): void => {
        http.get({ port: (plain.address() as AddressInfo).port }, (second: IncomingMessage): void => {
          second.resume();
          second.on("end", (): void => { plain.close(); });
        });
      });
    });
  });
});
