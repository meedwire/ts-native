// Port of test/parallel/test-tls-client-renegotiation-13.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import { assert, connect, keys } from "../common/fixtures-tls-connect.ts";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}
import { hasOpenSSL3 } from "../common/crypto.ts";

import * as fixtures from "../common/fixtures.ts";

// Confirm that for TLSv1.3, renegotiate() is disallowed.


const server = keys.agent10;

connect({
  client: {
    ca: server.ca,
    checkServerIdentity: common.mustCall(),
  },
  server: {
    key: server.key,
    cert: server.cert,
  },
}, function(err, pair, cleanup) {
  assert.ifError(err);

  const client = pair.client.conn;

  assert.strictEqual(client!.getProtocol(), 'TLSv1.3');

  const ok = client!.renegotiate({}, common.mustCall((err) => {
    assert.throws(() => { throw err; }, {
      message: hasOpenSSL3 ?
        'error:0A00010A:SSL routines::wrong ssl version' :
        'error:1420410A:SSL routines:SSL_renegotiate:wrong ssl version',
      code: 'ERR_SSL_WRONG_SSL_VERSION',
      library: 'SSL routines',
      reason: 'wrong ssl version',
    });
    cleanup();
  }));

  assert.strictEqual(ok, false);
});
