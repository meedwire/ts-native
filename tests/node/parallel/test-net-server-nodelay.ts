// Port of test/parallel/test-net-server-nodelay.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: socket._handle / server._handle (the libuv handle and its methods).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server: import("native:net").Server = net.createServer({
  noDelay: true
}, common.mustCall((socket: Socket) => {
  socket._handle.setNoDelay = common.mustNotCall();
  socket.setNoDelay(true);
  socket.destroy();
  server.close();
})).listen(0, common.mustCall(() => {
  net.connect((server.address() as AddressInfo).port);
}));

const onconnection = server._handle.onconnection;
server._handle.onconnection = common.mustCall((err, clientHandle) => {
  const setNoDelay = clientHandle.setNoDelay;
  clientHandle.setNoDelay = common.mustCall((enable) => {
    assert.strictEqual(enable, server.noDelay);
    setNoDelay.call(clientHandle, enable);
    clientHandle.setNoDelay = setNoDelay;
  });
  onconnection.call(server._handle, err, clientHandle);
});
