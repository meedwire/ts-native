// Port of test/parallel/test-net-listen-ipv6only.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: server.address() is an AddressInfo once listening.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasIPv6)
  common.skip('no IPv6 support');

// This test ensures that dual-stack support is disabled when
// we specify the `ipv6Only` option in `net.Server.listen()`.
import assert from "native:assert";
import net from "native:net";
import type { AddressInfo } from "native:net";

const host = '::';
const server = net.createServer();
server.listen({
  host,
  port: 0,
  ipv6Only: true,
}, common.mustCall(() => {
  const { port } = server.address() as AddressInfo;
  const socket = net.connect({
    host: '0.0.0.0',
    port,
  });

  socket.on('connect', common.mustNotCall());
  socket.on('error', common.mustCall((err) => {
    assert.strictEqual(err.code, 'ECONNREFUSED');
    server.close();
  }));
}));
