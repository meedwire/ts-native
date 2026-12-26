// Port of test/parallel/test-tls-net-socket-keepalive.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: server.address() is an AddressInfo once listening.
import "native:string";
import type { Socket } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";
import net from "native:net";

// Node's test hands net.Socket#connect the server's `address` too, an option net ignores; it is declared on the
// connect options for this test (types only).
declare module "native:net" {
  interface TcpSocketConnectOpts { address?: string }
}

// This test ensures that when tls sockets are created with `allowHalfOpen`,
// they won't hang.
const key = fixtures.readKey('agent1-key.pem');
const cert = fixtures.readKey('agent1-cert.pem');
const ca = fixtures.readKey('ca1-cert.pem');
const options = {
  key,
  cert,
  ca: [ca],
};

const server: import("native:tls").Server = tls.createServer(options, common.mustCall((conn: Socket) => {
  conn.write('hello', common.mustCall());
  conn.on('data', common.mustCall());
  conn.on('end', common.mustCall());
  conn.on('data', common.mustCall());
  conn.on('close', common.mustCall());
  conn.end();
})).listen(0, common.mustCall(() => {
  const netSocket = new net.Socket({
    allowHalfOpen: true,
  });

  const socket: import("native:tls").TLSSocket = tls.connect({
    socket: netSocket,
    rejectUnauthorized: false,
  });

  const { port, address } = server.address() as import("native:net").AddressInfo;

  // Doing `net.Socket.connect()` after `tls.connect()` will make tls module
  // wrap the socket in StreamWrap.
  netSocket.connect({
    port,
    address,
  });

  socket.on('secureConnect', common.mustCall());
  socket.on('end', common.mustCall());
  socket.on('data', common.mustCall());
  socket.on('close', common.mustCall(() => {
    server.close();
  }));

  socket.write('hello');
  socket.end();
}));
