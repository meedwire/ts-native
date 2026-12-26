// native:https: the per-request/per-server HTTP parser options (insecureHTTPParser,
// maxHeaderSize) must reach the parser of https.request (a custom createConnection stream) and https.createServer, as in
// Node. Compared with Node; logs are printed at the end.
import https from "native:https";
import http from "native:http";
import tls from "native:tls";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import { duplexPair, finished } from "native:stream";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, ca1Cert } from "../native-tls/tls_keys.ts";

const lines: string[] = [];
const big = http.maxHeaderSize * 3;

function clientCase(name: string, options: { insecureHTTPParser?: boolean; maxHeaderSize?: number }, header: string, next: () => void): void {
  const [clientSide, serverSide] = duplexPair();
  let created = 0;
  const req = https.request({
    rejectUnauthorized: false,
    createConnection: (): typeof clientSide => {
      created++;
      return clientSide;
    },
    ...options,
  }, (res: IncomingMessage): void => {
    lines.push(name + " response hello.length=" + String(res.headers.hello).length + " hwm=" + res.readableHighWaterMark);
    res.resume();
    res.on("end", (): void => {
      lines.push(name + " end created=" + created);
      next();
    });
  });
  req.on("error", (error: Error): void => {
    lines.push(name + " error created=" + created + " " + (error as Error & { code?: string }).code);
    next();
  });
  req.end();
  serverSide.resume();
  serverSide.end("HTTP/1.1 200 OK\r\nHost: example.com\r\nHello: " + header + "\r\nContent-Length: 0\r\n\r\n\r\n");
}

function serverCase(name: string, options: { insecureHTTPParser?: boolean; maxHeaderSize?: number }, header: string, next: () => void): void {
  let handled = 0;
  let clientErrors = 0;
  const server = https.createServer({ key: agent1Key, cert: agent1Cert, ca: ca1Cert, ...options }, (req: IncomingMessage, res: ServerResponse): void => {
    handled++;
    res.end("ok");
  });
  server.on("clientError", (): void => {
    clientErrors++;
  });
  server.listen(0, (): void => {
    const client = tls.connect({ port: (server.address() as AddressInfo).port, rejectUnauthorized: false });
    client.write("GET / HTTP/1.1\r\nHost: example.com\r\nHello: " + header + "\r\n\r\n\r\n");
    client.end();
    client.on("data", (): void => {});
    finished(client, (): void => {
      lines.push(name + " server handled=" + handled + " clientErrors>0=" + (clientErrors > 0));
      server.close();
      next();
    });
  });
}

clientCase("c-insecure", { insecureHTTPParser: true }, "foo\x08foo", (): void => {
  clientCase("c-strict", {}, "foo\x08foo", (): void => {
    clientCase("c-maxhdr", { maxHeaderSize: http.maxHeaderSize * 4 }, "A".repeat(big), (): void => {
      clientCase("c-default", {}, "A".repeat(big), (): void => {
        serverCase("s-insecure", { insecureHTTPParser: true }, "foo\x08foo", (): void => {
          serverCase("s-strict", {}, "foo\x08foo", (): void => {
            serverCase("s-maxhdr", { maxHeaderSize: http.maxHeaderSize * 4 }, "A".repeat(big), (): void => {
              serverCase("s-default", {}, "A".repeat(big), (): void => {
                lines.sort();
                for (const line of lines) console.log(line);
              });
            });
          });
        });
      });
    });
  });
}
);
