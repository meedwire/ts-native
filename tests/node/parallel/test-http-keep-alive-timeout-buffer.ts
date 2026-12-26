// Port of test/parallel/test-http-keep-alive-timeout-buffer.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

const server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  const body = 'buffer test\n';

  res.writeHead(200, { 'Content-Length': body.length });
  res.write(body);
  res.end();
}));

server.keepAliveTimeout = 100;

if (server.keepAliveTimeoutBuffer === undefined) {
  server.keepAliveTimeoutBuffer = 1000;
}
assert.strictEqual(server.keepAliveTimeoutBuffer, 1000);

server.listen(0, () => {
  http.get({
    port: (server.address() as AddressInfo).port,
    path: '/',
  }, (res: IncomingMessage) => {
    res.resume();
    server.close();
  });
});

{
  const customBuffer = 3000;
  const server = http.createServer(() => {});
  server.keepAliveTimeout = 200;
  server.keepAliveTimeoutBuffer = customBuffer;
  assert.strictEqual(server.keepAliveTimeoutBuffer, customBuffer);
  server.close();
}
