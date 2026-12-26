// Port of test/parallel/test-net-remote-address.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import net from "native:net";
import { strictEqual } from "native:assert";

const server = net.createServer();

server.listen(common.mustCall(function() {
  const socket = net.connect({ port: (server.address() as AddressInfo).port });

  strictEqual(socket.connecting, true);
  strictEqual(socket.remoteAddress, undefined);

  socket.on('connect', common.mustCall(function() {
    strictEqual(socket.remoteAddress !== undefined, true);
    socket.end();
  }));

  socket.on('end', common.mustCall(function() {
    server.close();
  }));
}));
