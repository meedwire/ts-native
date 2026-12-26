// Port of test/parallel/test-http-dont-set-default-headers-with-set-header.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const server: import("native:http").Server = http.createServer(common.mustCall(function(req: IncomingMessage, res: ServerResponse) {
  assert.deepStrictEqual(req.rawHeaders, [
    'test', 'value',
    'HOST', `127.0.0.1:${(server.address() as AddressInfo).port}`,
    'foo', 'bar',
    'foo', 'baz',
    'connection', 'close',
  ]);

  res.end('ok');
  server.close();
}));
server.listen(0, common.localhostIPv4, function(this: import("native:http").Server) {
  const req = http.request({
    method: 'POST',
    host: common.localhostIPv4,
    port: (this.address() as AddressInfo).port,
    setDefaultHeaders: false,
  });

  req.setHeader('test', 'value');
  req.setHeader('HOST', `${common.localhostIPv4}:${(server.address() as AddressInfo).port}`);
  req.setHeader('foo', ['bar', 'baz']);
  req.setHeader('connection', 'close');

  req.end();
});
