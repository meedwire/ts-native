// Port of test/parallel/test-http2-alpn.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo, Socket } from "native:net";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";

// This test verifies that http2 server support ALPNCallback option.

if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import h2 from "native:http2";
import tls from "native:tls";

{
  // Server sets two incompatible ALPN options:
  assert.throws(() => h2.createSecureServer({
    ALPNCallback: () => 'a',
    ALPNProtocols: ['b', 'c']
  }), (error) => error.code === 'ERR_TLS_ALPN_CALLBACK_WITH_PROTOCOLS');
}

{
  const server = h2.createSecureServer({
    key: fixtures.readKey('rsa_private.pem'),
    cert: fixtures.readKey('rsa_cert.crt'),
    ALPNCallback: () => 'a',
  });

  server.on(
    'secureConnection',
    common.mustCall((socket: Socket) => {
      assert.strictEqual(socket.alpnProtocol, 'a');
      socket.end();
      server.close();
    })
  );

  server.listen(0, function() {
    const client: import("native:tls").TLSSocket = tls.connect({
      port: (server.address() as AddressInfo).port,
      rejectUnauthorized: false,
      ALPNProtocols: ['a'],
    }, common.mustCall(() => {
      assert.strictEqual(client.alpnProtocol, 'a');
      client.end();
    }));
  });
}
