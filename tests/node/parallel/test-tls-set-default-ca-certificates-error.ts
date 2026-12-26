// Port of test/parallel/test-tls-set-default-ca-certificates-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests input validation of tls.setDefaultCACertificates().
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import * as fixtures from "../common/fixtures.ts";
import assert from "native:assert";
import tls from "native:tls";
import { assertEqualCerts } from "../common/tls.ts";

const defaultCerts = tls.getCACertificates('default');
const fixtureCert = fixtures.readKey('fake-startcom-root-cert.pem');

for (const invalid of [null, undefined, 'string', 42, {}, true]) {
  // Test input validation - should throw when not passed an array
  // @ts-expect-error: a certificate list of a wrong type, on purpose (ERR_INVALID_ARG_TYPE)
  assert.throws(() => tls.setDefaultCACertificates(invalid), {
    code: 'ERR_INVALID_ARG_TYPE',
    message: /The "certs" argument must be an instance of Array/
  });
  // Verify that default certificates remain unchanged after error.
  assertEqualCerts(tls.getCACertificates('default'), defaultCerts);
}

for (const invalid of [null, undefined, 42, {}, true]) {
  // Test input validation - should throw when passed an array with invalid elements
  // @ts-expect-error: a certificate list of a wrong type, on purpose (ERR_INVALID_ARG_TYPE)
  assert.throws(() => tls.setDefaultCACertificates([invalid]), {
    code: 'ERR_INVALID_ARG_TYPE',
    message: /The "certs\[0\]" argument must be of type string or an instance of ArrayBufferView/
  });
  // Verify that default certificates remain unchanged after error.
  assertEqualCerts(tls.getCACertificates('default'), defaultCerts);

  // @ts-expect-error: a certificate list of a wrong type, on purpose (ERR_INVALID_ARG_TYPE)
  assert.throws(() => tls.setDefaultCACertificates([fixtureCert, invalid]), {
    code: 'ERR_INVALID_ARG_TYPE',
    message: /The "certs\[1\]" argument must be of type string or an instance of ArrayBufferView/
  });
  // Verify that default certificates remain unchanged after error.
  assertEqualCerts(tls.getCACertificates('default'), defaultCerts);
}
