// Port of test/parallel/test-http-zerolengthbuffer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Serving up a zero-length buffer should work.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  const buffer = Buffer.alloc(0);
  res.writeHead(200, { 'Content-Type': 'text/html',
                       'Content-Length': buffer.length });
  res.end(buffer);
});

server.listen(0, common.mustCall(() => {
  http.get({ port: (server.address() as AddressInfo).port }, common.mustCall((res: IncomingMessage) => {

    res.on('data', common.mustNotCall());

    res.on('end', (d?: unknown) => {
      server.close();
    });
  }));
}));
