// Port of test/parallel/test-net-server-reset.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const sockets: Socket[] = [];

const server: import("native:net").Server = net.createServer(function(c) {
  c.on('close', common.mustCall());

  sockets.push(c);

  if (sockets.length === 2) {
    assert.strictEqual(server.close(), server);
    sockets.forEach((c) => c.resetAndDestroy());
  }
});

server.on('close', common.mustCall());

assert.strictEqual(server, server.listen(0, () => {
  net.createConnection((server.address() as AddressInfo).port)
    .on('error', common.mustCall((error) => {
      assert.strictEqual(error.code, 'ECONNRESET');
    }));
  net.createConnection((server.address() as AddressInfo).port)
    .on('error', common.mustCall((error) => {
      assert.strictEqual(error.code, 'ECONNRESET');
    }));
}));
