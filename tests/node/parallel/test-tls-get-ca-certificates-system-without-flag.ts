// Port of test/parallel/test-tls-get-ca-certificates-system-without-flag.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that tls.getCACertificates() returns the system
// certificates correctly when --use-system-ca is disabled.
import process from "native:process";
import { JSON } from "native:json";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import * as tmpdir from "../common/tmpdir.ts";
import fs from "native:fs";

import assert from "native:assert";
import { spawnSyncAndExitWithoutError } from "../common/child_process.ts";
import * as fixtures from "../common/fixtures.ts";
import tls from "native:tls";

const certs = tls.getCACertificates('system');
if (certs.length === 0) {
  common.skip('No trusted system certificates installed. Skip.');
}

tmpdir.refresh();
const certsJSON = tmpdir.resolve('certs.json');
spawnSyncAndExitWithoutError(process.execPath, [
  '--no-use-system-ca',
  fixtures.path('tls-get-ca-certificates.js'),
], {
  env: {
    ...process.env,
    CA_TYPE: 'system',
    CA_OUT: certsJSON,
  }
});

const parsed = JSON.parse(fs.readFileSync(certsJSON, 'utf-8'));
assert.deepStrictEqual(parsed, certs);
