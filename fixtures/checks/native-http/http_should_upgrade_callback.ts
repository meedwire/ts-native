// shouldUpgradeCallback (Node 22): it decides whether an Upgrade request becomes
// 'upgrade' (true) or an ordinary 'request' (false); true with no 'upgrade'
// listener loses the socket (the client sees ECONNRESET); a non-function option
// throws ERR_INVALID_ARG_TYPE. Compared with Node.
import http from "native:http";
import { console } from "native:console";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo, Socket } from "native:net";
import "native:string";

function upgradeRequest(port: number): http.ClientRequest {
  return http.request({ host: "127.0.0.1", port, path: "/ws", headers: { Upgrade: "websocket", Connection: "Upgrade" } });
}

function caseTrue(next: () => void): void {
  const server = http.createServer({ shouldUpgradeCallback: (req: IncomingMessage): boolean => req.url === "/ws" });
  server.on("upgrade", (req: IncomingMessage, socket: Socket): void => {
    console.log("true: server upgrade " + req.url);
    socket.end("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
  });
  server.listen(0, "127.0.0.1", (): void => {
    const req = upgradeRequest((server.address() as AddressInfo).port);
    req.on("upgrade", (res: IncomingMessage, socket: Socket): void => {
      console.log("true: client upgrade " + res.statusCode);
      socket.destroy();
      server.close(next);
    });
    req.end();
  });
}

function caseFalse(next: () => void): void {
  const server = http.createServer({ shouldUpgradeCallback: (): boolean => false }, (req: IncomingMessage, res: ServerResponse): void => {
    res.end("plain");
  });
  server.on("upgrade", (): void => { console.log("false: unexpected upgrade"); });
  server.listen(0, "127.0.0.1", (): void => {
    const req = upgradeRequest((server.address() as AddressInfo).port);
    req.on("response", (res: IncomingMessage): void => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string): void => { body += chunk; });
      res.on("end", (): void => {
        console.log("false: response " + res.statusCode + " " + body);
        server.close(next);
      });
    });
    req.end();
  });
}

function caseNoHandler(next: () => void): void {
  const server = http.createServer({ shouldUpgradeCallback: (): boolean => true });
  server.listen(0, "127.0.0.1", (): void => {
    const req = upgradeRequest((server.address() as AddressInfo).port);
    req.on("error", (error: Error): void => {
      console.log("no handler: client " + ("code" in error ? String(error.code) : "?"));
      server.close(next);
    });
    req.end();
  });
}

try {
  // @ts-expect-error: a non-function option on purpose
  http.createServer({ shouldUpgradeCallback: 1 });
} catch (error) {
  console.log("invalid option " + (error instanceof TypeError && "code" in error ? String(error.code) : "?"));
}
caseTrue((): void => caseFalse((): void => caseNoHandler((): void => console.log("done"))));
