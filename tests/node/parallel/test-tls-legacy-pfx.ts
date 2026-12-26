// Port of test/parallel/test-tls-legacy-pfx.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the connect callback gets the error here.
import "native:string";
import { assert, connect, keys } from "../common/fixtures-tls-connect.ts";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}

import { hasOpenSSL3 } from "../common/crypto.ts";

if (!hasOpenSSL3) {
  common.skip('OpenSSL legacy failures are only testable with OpenSSL 3+');
}

import * as fixtures from "../common/fixtures.ts";


const legacyPfx = fixtures.readKey('legacy.pfx');

connect({
  client: {
    pfx: legacyPfx,
    passphrase: 'legacy',
    rejectUnauthorized: false
  },
  server: keys.agent1
}, common.mustCall((e, pair, cleanup) => {
  assert.strictEqual(e!.code, 'ERR_CRYPTO_UNSUPPORTED_OPERATION');
  assert.strictEqual(e!.message, 'Unsupported PKCS12 PFX data');
  cleanup();
}));
