// Port of test/parallel/test-http-allow-content-length-304.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that the http-parser doesn't expect a body when
// a 304 Not Modified response has a non-zero Content-Length header

import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.setHeader('Content-Length', 11);
  res.statusCode = 304;
  res.end(null);
}));

server.listen(0, () => {
  const request: import("native:http").ClientRequest = http.request({
    port: (server.address() as AddressInfo).port,
  });

  request.on('response', common.mustCall((response: IncomingMessage) => {
    response.on('data', common.mustNotCall());
    response.on('aborted', common.mustNotCall());
    response.on('end', common.mustCall(() => {
      assert.strictEqual(response.headers['content-length'], '11');
      assert.strictEqual(response.statusCode, 304);
      server.close();
    }));
  }));

  request.end(null);
});
