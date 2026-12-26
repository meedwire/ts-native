// Port of test/parallel/test-tls-session-timeout-errors.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests validation of sessionTimeout option in TLS server.
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import * as tmpdir from "../common/tmpdir.ts";
tmpdir.refresh();

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

const key = fixtures.readKey('rsa_private.pem');
const cert = fixtures.readKey('rsa_cert.crt');

// Node.js should not allow setting negative timeouts since new versions of
// OpenSSL do not handle those as users might expect

for (const sessionTimeout of [-1, -100, -(2 ** 31)]) {
  assert.throws(() => {
    tls.createServer({
      key: key,
      cert: cert,
      ca: [cert],
      sessionTimeout,
      maxVersion: 'TLSv1.2',
    });
  }, {
    code: 'ERR_OUT_OF_RANGE',
    message: 'The value of "options.sessionTimeout" is out of range. It ' +
              `must be >= 0 && <= ${2 ** 31 - 1}. Received ${sessionTimeout}`,
  });
}
