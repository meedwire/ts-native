// native:https: a server (agent1, issued by ca1) and four requests, one after
// the other: GET trusting ca1 with servername agent1, POST with agent false and
// rejectUnauthorized false, GET without a CA (the 'error' Node reports), and a
// URL string with options. Then the Agent's defaults and pool key. Compared with
// Node; logs are printed at the end.
import https from "native:https";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { TLSSocket } from "native:tls";
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key, ca1Cert } from "../native-tls/tls_keys.ts";

const lines: string[] = [];
const serverLines: string[] = [];

function text(value: unknown): string {
  return value === null ? "null" : value === undefined ? "undefined" : typeof value === "string" ? value : "" + value;
}

const server = https.createServer({ key: agent1Key, cert: agent1Cert }, (req: IncomingMessage, res: ServerResponse): void => {
  const socket = req.socket as TLSSocket;
  let body = "";
  req.on("data", (chunk: Buffer): void => {
    body += chunk.toString();
  });
  req.on("end", (): void => {
    serverLines.push("server " + req.method + " " + text(req.url) + " encrypted=" + socket.encrypted + " alpn=" + text(socket.alpnProtocol) +
      " servername=" + text(socket.servername) + " body=" + body);
    res.setHeader("x-served", "https");
    res.end("hello " + req.method + " " + text(req.url) + " " + body.length);
  });
});

function collect(label: string, res: IncomingMessage, next: () => void): void {
  const socket = res.socket as TLSSocket;
  lines.push(label + " status=" + res.statusCode + " x-served=" + text(res.headers["x-served"]) + " authorized=" + socket.authorized +
    " error=" + text(socket.authorizationError) + " protocol=" + text(socket.getProtocol()));
  let body = "";
  res.on("data", (chunk: Buffer): void => {
    body += chunk.toString();
  });
  res.on("end", (): void => {
    lines.push(label + " body=" + body);
    next();
  });
}

function trusted(port: number, next: () => void): void {
  https.get({ port, host: "127.0.0.1", servername: "agent1", ca: ca1Cert, path: "/trusted" }, (res: IncomingMessage): void => {
    collect("trusted", res, next);
  });
}

function posted(port: number, next: () => void): void {
  const req = https.request({ port, host: "127.0.0.1", method: "POST", path: "/post", agent: false, rejectUnauthorized: false }, (res: IncomingMessage): void => {
    collect("posted", res, next);
  });
  req.write("abc");
  req.end("def");
}

function strict(port: number, next: () => void): void {
  const req = https.get({ port, host: "127.0.0.1", servername: "agent1", path: "/strict" }, (): void => {
    lines.push("strict response (unexpected)");
  });
  req.on("error", (error: Error): void => {
    lines.push("strict error code=" + text((error as Error & { code?: string }).code) + " message=" + error.message);
    next();
  });
}

function fromUrl(port: number, next: () => void): void {
  https.get("https://127.0.0.1:" + port + "/url?q=1", { ca: ca1Cert, servername: "agent1" }, (res: IncomingMessage): void => {
    collect("url", res, next);
  });
}

function agents(): void {
  const agent = new https.Agent();
  lines.push("agent defaultPort=" + agent.defaultPort + " protocol=" + agent.protocol + " maxCachedSessions=" + agent.maxCachedSessions);
  lines.push("globalAgent defaultPort=" + https.globalAgent.defaultPort + " protocol=" + https.globalAgent.protocol +
    " keepAlive=" + https.globalAgent.keepAlive);
  lines.push("name " + agent.getName({ host: "a.com", port: 8443, servername: "b.com", rejectUnauthorized: false, ca: "CA" }));
  lines.push("name " + agent.getName({ host: "a.com", port: 443, servername: "a.com" }));
  lines.push("name " + agent.getName({}));
}

server.listen(0, "127.0.0.1", (): void => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  trusted(port, (): void => {
    posted(port, (): void => {
      strict(port, (): void => {
        fromUrl(port, (): void => {
          server.close((): void => {
            agents();
            let index = 0;
            while (index < lines.length) {
              console.log(lines[index]!);
              index += 1;
            }
            index = 0;
            while (index < serverLines.length) {
              console.log(serverLines[index]!);
              index += 1;
            }
          });
          // Idle keep-alive sockets of the global agent end with the server.
          server.closeAllConnections();
        });
      });
    });
  });
});
