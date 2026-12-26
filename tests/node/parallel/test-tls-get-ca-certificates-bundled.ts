// Port of test/parallel/test-tls-get-ca-certificates-bundled.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that tls.getCACertificates() returns the bundled
// certificates correctly.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import { assertIsCAArray } from "../common/tls.ts";

const certs = tls.getCACertificates('bundled');
assertIsCAArray(certs);

// It's the same as tls.rootCertificates - both are
// Mozilla CA stores across platform.
assert.strictEqual(certs, tls.rootCertificates);

// It's cached on subsequent accesses.
assert.strictEqual(certs, tls.getCACertificates('bundled'));
