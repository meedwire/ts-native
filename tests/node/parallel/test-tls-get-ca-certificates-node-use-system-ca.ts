// Port of test/parallel/test-tls-get-ca-certificates-node-use-system-ca.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that NODE_USE_SYSTEM_CA environment variable works the same
// as --use-system-ca flag by comparing certificate counts.
import process from "native:process";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import tls from "native:tls";
import { spawnSyncAndExitWithoutError } from "../common/child_process.ts";

const systemCerts = tls.getCACertificates('system');
if (systemCerts.length === 0) {
  common.skip('no system certificates available');
}

const { child: { stdout: expectedLength } } = spawnSyncAndExitWithoutError(process.execPath, [
  '--use-system-ca',
  '-p',
  `tls.getCACertificates('default').length`,
], {
  env: { ...process.env, NODE_USE_SYSTEM_CA: '0' },
});

spawnSyncAndExitWithoutError(process.execPath, [
  '-p',
  `assert.strictEqual(tls.getCACertificates('default').length, ${expectedLength.toString()})`,
], {
  env: { ...process.env, NODE_USE_SYSTEM_CA: '1' },
});
