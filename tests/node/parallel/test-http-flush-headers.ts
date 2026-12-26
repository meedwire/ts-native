// Port of test/parallel/test-http-flush-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer();
server.on('request', function(req: IncomingMessage, res: ServerResponse) {
  assert.strictEqual(req.headers.foo, 'bar');
  res.end('ok');
  server.close();
});
server.listen(0, '127.0.0.1', function(this: import("native:http").Server) {
  const req = http.request({
    method: 'GET',
    host: '127.0.0.1',
    port: (this.address() as AddressInfo).port,
  });
  req.setHeader('foo', 'bar');
  req.flushHeaders();
});
