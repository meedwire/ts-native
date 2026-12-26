// Port of test/parallel/test-tls-pfx-authorizationerror.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the client has its own certificate here.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('node compiled without crypto.');
import * as fixtures from "../common/fixtures.ts";

// This test ensures that TLS does not fail to read a self-signed certificate
// and thus throw an `authorizationError`.
// https://github.com/nodejs/node/issues/5100

import assert from "native:assert";
import tls from "native:tls";

const pfx = fixtures.readKey('agent1.pfx');

const server: import("native:tls").Server = tls
  .createServer(
    {
      pfx: pfx,
      passphrase: 'sample',
      requestCert: true,
      rejectUnauthorized: false
    },
    common.mustCall(function(c) {
      assert.strictEqual(c.getPeerCertificate().serialNumber,
                         '147D36C1C2F74206DE9FAB5F2226D78ADB00A426');
      assert.strictEqual(c.authorizationError, null);
      c.end();
    })
  )
  .listen(0, function(this: import("native:net").Server) {
    const client: import("native:tls").TLSSocket = tls.connect(
      {
        port: (this.address() as AddressInfo).port,
        pfx: pfx,
        passphrase: 'sample',
        rejectUnauthorized: false
      },
      function() {
        for (let i = 0; i < 10; ++i) {
          // Calling this repeatedly is a regression test that verifies
          // that .getCertificate() does not accidentally decrease the
          // reference count of the X509* certificate on the native side.
          assert.strictEqual(client.getCertificate()!.serialNumber,
                             '147D36C1C2F74206DE9FAB5F2226D78ADB00A426');
        }
        client.end();
        server.close();
      }
    );
  });
