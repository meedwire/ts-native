// Port of test/parallel/test-net-socket-ready-without-cb.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that socket.connect can be called without callback
// which is optional.

import net from "native:net";

const server: import("native:net").Server = net.createServer(common.mustCall(function(conn: Socket) {
  conn.end();
  server.close();
})).listen(0, 'localhost', common.mustCall(function() {
  const client = new net.Socket();

  client.on('ready', common.mustCall(function() {
    client.end();
  }));

  client.connect(server.address() as AddressInfo);
}));
