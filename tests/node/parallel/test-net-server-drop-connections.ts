// Port of test/parallel/test-net-server-drop-connections.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

let firstSocket: Socket;
const dormantServer = net.createServer(common.mustNotCall());
const server = net.createServer(common.mustCall((socket: Socket) => {
  firstSocket = socket;
}));

dormantServer.maxConnections = 0;
server.maxConnections = 1;

dormantServer.on('drop', common.mustCall((data) => {
  assert.strictEqual(!!data!.localAddress, true);
  assert.strictEqual(!!data!.localPort, true);
  assert.strictEqual(!!data!.remoteAddress, true);
  assert.strictEqual(!!data!.remotePort, true);
  assert.strictEqual(!!data!.remoteFamily, true);
  dormantServer.close();
}));

server.on('drop', common.mustCall((data) => {
  assert.strictEqual(!!data!.localAddress, true);
  assert.strictEqual(!!data!.localPort, true);
  assert.strictEqual(!!data!.remoteAddress, true);
  assert.strictEqual(!!data!.remotePort, true);
  assert.strictEqual(!!data!.remoteFamily, true);
  firstSocket.destroy();
  server.close();
}));

dormantServer.listen(0, () => {
  net.createConnection((dormantServer.address() as AddressInfo).port);
});

server.listen(0, () => {
  net.createConnection((server.address() as AddressInfo).port);
  net.createConnection((server.address() as AddressInfo).port);
});
