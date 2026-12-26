// Port of test/parallel/test-tls-socket-constructor-alpn-options-parsing.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the connect callback's this is the TLS socket.
// Test that TLSSocket can take arrays of strings for ALPNProtocols.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";

new tls.TLSSocket(null, {
  ALPNProtocols: ['http/1.1'],
});

import assert from "native:assert";
import net from "native:net";
import * as fixtures from "../common/fixtures.ts";

const key = fixtures.readKey('agent1-key.pem');
const cert = fixtures.readKey('agent1-cert.pem');

const server: import("native:net").Server = net.createServer(common.mustCall((s) => {
  const tlsSocket = new tls.TLSSocket(s, {
    isServer: true,
    server,
    key,
    cert,
    ALPNProtocols: ['http/1.1'],
  });

  tlsSocket.on('secure', common.mustCall(() => {
    assert.strictEqual(tlsSocket.alpnProtocol, 'http/1.1');
    tlsSocket.end();
    server.close();
  }));
}));

server.listen(0, common.mustCall(() => {
  const alpnOpts = {
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
    ALPNProtocols: ['h2', 'http/1.1']
  };

  tls.connect(alpnOpts, common.mustCall(function(this: import("native:tls").TLSSocket) {
    this.end();
  }));
}));
