// native:https: the highWaterMark option of https.request reaches the connection's
// stream (res.readableHighWaterMark), as in Node: 128000 and 0 as given, undefined
// the default. Compared with Node; logs are printed at the end.
import https from "native:https";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import { console } from "native:console";
import "native:string";
import { agent1Cert, agent1Key } from "../native-tls/tls_keys.ts";

const lines: string[] = [];

function main(): void {
  const server = https.createServer({ key: agent1Key, cert: agent1Cert }, (req: IncomingMessage, res: ServerResponse): void => {
    res.writeHead(200, {});
    res.end("ok");
  });
  const values = [128000, 0, undefined];
  let pending = values.length;
  server.listen(0, (): void => {
    const port = (server.address() as AddressInfo).port;
    for (const value of values) {
      https.request({ method: "GET", host: "localhost", port, rejectUnauthorized: false, highWaterMark: value }, (res: IncomingMessage): void => {
        lines.push("hwm " + value + " -> " + res.readableHighWaterMark);
        res.resume();
        pending--;
        if (pending === 0) {
          server.close();
          lines.sort();
          for (const line of lines) console.log(line);
        }
      }).end();
    }
  });
}

main();
