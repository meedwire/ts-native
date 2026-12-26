// Port of test/parallel/test-http-nodelay.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: the normalized-arguments array http passes to net.Socket.prototype.connect (args[0].noDelay).
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import net from "native:net";

const originalConnect = net.Socket.prototype.connect;

net.Socket.prototype.connect = common.mustCall(function(args) {
  assert.strictEqual(args[0].noDelay, true);
  return originalConnect.call(this, args);
});

const server: import("native:http").Server = http.createServer(common.mustCall((req: IncomingMessage, res: ServerResponse) => {
  res.writeHead(200);
  res.end();
  server.close();
}));

server.listen(0, common.mustCall(() => {
  assert.strictEqual(server.noDelay, true);

  const req: import("native:http").ClientRequest = http.request({
    method: 'GET',
    port: (server.address() as AddressInfo).port
  }, common.mustCall((res: IncomingMessage) => {
    res.on('end', () => {
      server.close();
      res.req.socket.end();
    });

    res.resume();
  }));

  req.end();
}));
