// Port of test/parallel/test-net-write-cb-on-destroy-before-connect.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

const server = net.createServer();
server.listen(0, common.mustCall(() => {
  const socket = new net.Socket();

  socket.on('connect', common.mustNotCall());

  socket.connect({
    port: (server.address() as AddressInfo).port,
  });

  assert(socket.connecting);

  socket.write('foo', common.expectsError({
    code: 'ERR_SOCKET_CLOSED_BEFORE_CONNECTION',
    name: 'Error'
  }));

  socket.destroy();
  server.close();
}));
