// Port of test/parallel/test-tls-invalid-pfx.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the connect callback gets the error here.
import "native:string";
import { assert, connect, keys } from "../common/fixtures-tls-connect.ts";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import * as fixtures from "../common/fixtures.ts";


const invalidPfx = fixtures.readKey('cert-without-key.pfx');

connect({
  client: {
    pfx: invalidPfx,
    passphrase: 'test',
    rejectUnauthorized: false
  },
  server: keys.agent1
}, common.mustCall((e, pair, cleanup) => {
  assert.strictEqual(e!.message, 'Unable to load private key from PFX data');
  cleanup();
}));
