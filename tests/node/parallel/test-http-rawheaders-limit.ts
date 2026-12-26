// Port of test/parallel/test-http-rawheaders-limit.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  const limit = server.maxHeadersCount! * 2;
  assert.ok(req.rawHeaders.length <= limit,
            `rawHeaders.length (${req.rawHeaders.length}) exceeds limit (${limit})`);
  res.end();
  server.close();
}));

server.maxHeadersCount = 50;

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const headers = Array.from({ length: 65 }, (_, i) => `X-${i}:v`).join('\r\n');
  const req = `GET / HTTP/1.1\r\nHost: localhost\r\n${headers}\r\n\r\n`;

  net.createConnection(port, 'localhost', function(this: import("native:net").Socket) {
    this.write(req);
    this.once('data', () => this.end());
  });
}));
