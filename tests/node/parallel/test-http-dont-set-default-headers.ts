// Port of test/parallel/test-http-dont-set-default-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  assert.deepStrictEqual(req.rawHeaders, [
    'host', `${common.localhostIPv4}:${(server.address() as AddressInfo).port}`,
    'foo', 'bar',
    'test', 'value',
    'foo', 'baz',
  ]);

  res.end('ok');
  server.close();
}));
server.listen(0, common.localhostIPv4, function(this: import("native:http").Server) {
  http.request({
    method: 'POST',
    host: common.localhostIPv4,
    port: (this.address() as AddressInfo).port,
    setDefaultHeaders: false,
    headers: [
      'host', `${common.localhostIPv4}:${(server.address() as AddressInfo).port}`,
      'foo', 'bar',
      'test', 'value',
      'foo', 'baz',
    ]
  }).end();
});
