// Port of test/parallel/test-net-end-destroyed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import assert from "native:assert";

const server = net.createServer();

server.on('connection', common.mustCall());

// Ensure that the socket is not destroyed when the 'end' event is emitted.

server.listen(common.mustCall(function() {
  const socket = net.createConnection({
    port: (server.address() as AddressInfo).port
  });

  socket.on('connect', common.mustCall(function() {
    socket.on('end', common.mustCall(function() {
      assert.strictEqual(socket.destroyed, false);
      server.close();
    }));

    socket.end();
  }));
}));
