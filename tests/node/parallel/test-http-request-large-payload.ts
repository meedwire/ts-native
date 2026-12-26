// Port of test/parallel/test-http-request-large-payload.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "../common/index.ts";

// This test ensures Node.js doesn't throw an error when making requests with
// the payload 16kb or more in size.
// https://github.com/nodejs/node/issues/2821

import http from "native:http";

const server: import("native:http").Server = http.createServer(function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200);
  res.end();

  server.close();
});

server.listen(0, function(this: import("native:http").Server) {
  const req = http.request({
    method: 'POST',
    port: (this.address() as AddressInfo).port
  });

  const payload = Buffer.alloc(16390, 'Й');
  req.write(payload);
  req.end();
});
