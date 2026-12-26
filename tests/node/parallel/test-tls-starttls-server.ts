// Port of test/parallel/test-tls-starttls-server.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Test asynchronous SNI+OCSP on TLSSocket created with `server` set to
// `net.Server` instead of `tls.Server`
// Adaptation: this annotated as TLSSocket in the connect callback.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import net from "native:net";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const key = fixtures.readKey('agent1-key.pem');
const cert = fixtures.readKey('agent1-cert.pem');

const server: import("native:net").Server = net.createServer(common.mustCall((s) => {
  const tlsSocket = new tls.TLSSocket(s, {
    isServer: true,
    server: server,

    secureContext: tls.createSecureContext({ key, cert }),

    SNICallback: common.mustCall((hostname, callback) => {
      assert.strictEqual(hostname, 'test.test');

      callback(null, null);
    })
  });

  tlsSocket.on('secure', common.mustCall(() => {
    tlsSocket.end();
    server.close();
  }));
})).listen(0, () => {
  const opts = {
    servername: 'test.test',
    port: (server.address() as AddressInfo).port,
    rejectUnauthorized: false,
    requestOCSP: true
  };

  tls.connect(opts, function(this: import("native:tls").TLSSocket) {
    this.end();
  });
});
