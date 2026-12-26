// Port of test/parallel/test-tls-get-ca-certificates-extra.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that tls.getCACertificates('extra') returns the extra
// certificates from NODE_EXTRA_CA_CERTS correctly.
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

tmpdir.refresh();
const certsJSON = tmpdir.resolve('certs.json');

// If NODE_EXTRA_CA_CERTS is set, it should contain a list of certificates.
spawnSyncAndExitWithoutError(process.execPath, [fixtures.path('tls-get-ca-certificates.js')], {
  env: {
    ...process.env,
    NODE_EXTRA_CA_CERTS: fixtures.path('keys', 'ca1-cert.pem'),
    CA_TYPE: 'extra',
    CA_OUT: certsJSON,
  }
});

const parsed = JSON.parse(fs.readFileSync(certsJSON, 'utf-8'));
assert.deepStrictEqual(parsed, [fixtures.readKey('ca1-cert.pem', 'utf8')]);
