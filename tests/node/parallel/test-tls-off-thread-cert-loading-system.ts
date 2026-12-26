// Port of test/parallel/test-tls-off-thread-cert-loading-system.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This test verifies that system root certificates loading is loaded off-thread if
// --use-system-ca is used.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}
import * as tmpdir from "../common/tmpdir.ts";
import { spawnSyncAndAssert } from "../common/child_process.ts";
import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import { writeCerts } from "../common/tls.ts";
import tls from "native:tls";

tmpdir.refresh();
writeCerts([
  // Check that the extra cert is loaded.
  fixtures.readKey('fake-startcom-root-cert.pem'),
  // Check that the system certs are loaded.
  ...tls.getCACertificates('system'),
  // Check that the bundled certs are loaded.
  ...tls.getCACertificates('bundled'),
], tmpdir.resolve('check-cert.pem'));

spawnSyncAndAssert(
  process.execPath,
  [ '--use-system-ca', '--use-bundled-ca', fixtures.path('list-certs.js') ],
  {
    env: {
      ...process.env,
      NODE_DEBUG_NATIVE: 'crypto',
      NODE_EXTRA_CA_CERTS: fixtures.path('keys', 'fake-startcom-root-cert.pem'),
      EXPECTED_CERTS_PATH: tmpdir.resolve('check-cert.pem'),
      CERTS_TYPE: 'default',
    }
  },
  {
    stderr(output: string) {
      assert.match(
        output,
        /Started loading bundled root certificates off-thread/
      );
      assert.match(
        output,
        /Started loading extra root certificates off-thread/
      );
      assert.match(
        output,
        /Started loading system root certificates off-thread/
      );
      return true;
    }
  }
);
