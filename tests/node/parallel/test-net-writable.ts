// Port of test/parallel/test-net-writable.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server: import("native:net").Server = net.createServer(common.mustCall(function(s) {
  server.close();
  s.end();
})).listen(0, '127.0.0.1', common.mustCall(function(this: import("native:net").Server) {
  const socket = net.connect((this.address() as AddressInfo).port, '127.0.0.1');
  socket.on('end', common.mustCall(() => {
    assert.strictEqual(socket.writable, true);
    socket.write('hello world');
  }));
}));
