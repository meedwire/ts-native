// Port of test/parallel/test-http-flush-response-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server = http.createServer();

server.on('request', function(req: IncomingMessage, res: ServerResponse) {
  res.writeHead(200, { 'foo': 'bar' });
  res.flushHeaders();
  res.flushHeaders(); // Should be idempotent.
});
server.listen(0, common.localhostIPv4, function(this: import("native:http").Server) {
  const req = http.request({
    method: 'GET',
    host: common.localhostIPv4,
    port: (this.address() as AddressInfo).port,
  }, onResponse);

  req.end();

  function onResponse(res: IncomingMessage) {
    assert.strictEqual(res.headers.foo, 'bar');
    res.destroy();
    server.close();
  }
});
