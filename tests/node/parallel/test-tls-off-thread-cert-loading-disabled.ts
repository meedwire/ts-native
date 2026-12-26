// Port of test/parallel/test-tls-off-thread-cert-loading-disabled.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that when --use-openssl-ca is specified, no off-thread cert loading happens.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}
import { spawnSyncAndAssert } from "../common/child_process.ts";
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";

spawnSyncAndAssert(
  process.execPath,
  [ '--use-openssl-ca', fixtures.path('list-certs.js') ],
  {
    env: {
      ...process.env,
      NODE_DEBUG_NATIVE: 'crypto',
      NODE_EXTRA_CA_CERTS: fixtures.path('keys', 'fake-startcom-root-cert.pem'),
      CERTS_TYPE: 'default',
    }
  },
  {
    stderr(output: string) {
      assert.doesNotMatch(
        output,
        /Started loading bundled root certificates off-thread/
      );
      assert.doesNotMatch(
        output,
        /Started loading extra root certificates off-thread/
      );
      assert.doesNotMatch(
        output,
        /Started loading system root certificates off-thread/
      );
      return true;
    }
  }
);
