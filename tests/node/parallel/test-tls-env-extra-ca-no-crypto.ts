// Port of test/parallel/test-tls-env-extra-ca-no-crypto.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import { fork } from "native:child_process";

// This test ensures that trying to load extra certs won't throw even when
// there is no crypto support, i.e., built with "./configure --without-ssl".
if (process.argv[2] === 'child') {
  // exit
} else {
  const NODE_EXTRA_CA_CERTS = fixtures.path('keys', 'ca1-cert.pem');

  fork(
    process.argv[1],
    ['child'],
    { env: { ...process.env, NODE_EXTRA_CA_CERTS } },
  ).on('exit', common.mustCall(function(status) {
    // Client did not succeed in connecting
    assert.strictEqual(status, 0);
  }));
}
