// Port of test/parallel/test-net-socket-connect-without-cb.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: server.address() is an AddressInfo once listening.
import "native:string";
import type { Socket } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that socket.connect can be called without callback
// which is optional.

import net from "native:net";

const server: import("native:net").Server = net.createServer(common.mustCall(function(conn: Socket) {
  conn.end();
  server.close();
})).listen(0, common.mustCall(function() {
  const client = new net.Socket();

  client.on('connect', common.mustCall(function() {
    client.end();
  }));

  const address: import("native:net").AddressInfo = server.address() as import("native:net").AddressInfo;
  if (!common.hasIPv6 && address!.family === 'IPv6') {
    // Necessary to pass CI running inside containers.
    client.connect(address!.port);
  } else {
    client.connect(address!);
  }
}));
