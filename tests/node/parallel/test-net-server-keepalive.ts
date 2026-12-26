// Port of test/parallel/test-net-server-keepalive.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: socket._handle / server._handle (the libuv handle and its methods).
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server: import("native:net").Server = net.createServer({
  keepAlive: true,
  keepAliveInitialDelay: 1000
}, common.mustCall((socket: Socket) => {
  const setKeepAlive = socket._handle.setKeepAlive;
  socket._handle.setKeepAlive = common.mustCall((enable, initialDelay) => {
    assert.strictEqual(enable, true);
    assert.match(String(initialDelay), /^2|3$/);
    return setKeepAlive.call(socket._handle, enable, initialDelay);
  }, 2);
  socket.setKeepAlive(true, 1000);
  socket.setKeepAlive(true, 2000);
  socket.setKeepAlive(true, 3000);
  socket.destroy();
  server.close();
})).listen(0, common.mustCall(() => {
  net.connect((server.address() as AddressInfo).port);
}));

const onconnection = server._handle.onconnection;
server._handle.onconnection = common.mustCall((err, clientHandle) => {
  const setKeepAlive = clientHandle.setKeepAlive;
  clientHandle.setKeepAlive = common.mustCall((enable, initialDelayMsecs) => {
    assert.strictEqual(enable, server.keepAlive);
    assert.strictEqual(initialDelayMsecs, server.keepAliveInitialDelay);
    setKeepAlive.call(clientHandle, enable, initialDelayMsecs);
    clientHandle.setKeepAlive = setKeepAlive;
  });
  onconnection.call(server._handle, err, clientHandle);
});
