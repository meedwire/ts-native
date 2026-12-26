// Port of test/parallel/test-tls-reduced-SECLEVEL-in-cipher.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";

{
  const options = {
    key: fixtures.readKey('agent11-key.pem'),
    cert: fixtures.readKey('agent11-cert.pem'),
    ciphers: 'DEFAULT'
  };

  // Should throw error as key is too small because openssl v3 doesn't allow it
  assert.throws(() => tls.createServer(options, common.mustNotCall()),
                /key too small/i);

  // Reducing SECLEVEL to 0 in ciphers retains compatibility with previous versions of OpenSSL like using a small key.
  // As ciphers are getting set before the cert and key get loaded.
  options.ciphers = 'DEFAULT:@SECLEVEL=0';
  assert.ok(tls.createServer(options, common.mustNotCall()));
}
