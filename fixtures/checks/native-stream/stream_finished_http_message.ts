// finished() on an http message (a Stream that is not a Readable nor a
// Writable): it ends with 'close', at once when the message already closed,
// as Node's eos does for legacy streams (KNOWN_ISSUES §113). Compared with Node.
import { console } from "native:console";
import http from "native:http";
import { finished } from "native:stream";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";

const order: string[] = [];
const server = http.createServer((req: IncomingMessage, res: ServerResponse): void => {
  res.on("close", (): void => {
    order.push("close");
    finished(res, (): void => {
      order.push("finished after close");
      server.close();
      console.log(order.join(" | "));
    });
  });
  res.end("done");
  finished(res, (error?: unknown): void => {
    order.push("finished " + String(error === undefined));
  });
});
server.listen(0, "127.0.0.1", (): void => {
  http.get({ port: (server.address() as AddressInfo).port, host: "127.0.0.1" }, (res: IncomingMessage): void => {
    res.resume();
  });
});
