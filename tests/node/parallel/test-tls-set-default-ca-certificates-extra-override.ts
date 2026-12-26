// Port of test/parallel/test-tls-set-default-ca-certificates-extra-override.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that tls.setDefaultCACertificates() properly overrides certificates
// added through NODE_EXTRA_CA_CERTS environment variable.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import { spawnSyncAndExitWithoutError } from "../common/child_process.ts";

spawnSyncAndExitWithoutError(process.execPath, [
  fixtures.path('tls-extra-ca-override.js'),
], {
  env: {
    ...process.env,
    NODE_EXTRA_CA_CERTS: fixtures.path('keys', 'fake-startcom-root-cert.pem')
  }
});
