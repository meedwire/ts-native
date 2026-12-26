// Port of test/parallel/test-tls-set-default-ca-certificates-recovery.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the expected certificates are the PEM strings getCACertificates gives.
// This tests error recovery and fallback behavior for tls.setDefaultCACertificates()
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";
import * as fixtures from "../common/fixtures.ts";
import { assertEqualCerts } from "../common/tls.ts";

const fixtureCert = fixtures.readKey('fake-startcom-root-cert.pem');

// Test recovery from errors when setting default CA certificates.
function testRecovery(expectedCerts: string[]) {
  {
    const invalidCert = 'not a valid certificate';
    assert.throws(() => tls.setDefaultCACertificates([invalidCert]), {
      code: 'ERR_CRYPTO_OPERATION_FAILED',
      message: /No valid certificates found in the provided array/
    });
    assertEqualCerts(tls.getCACertificates('default'), expectedCerts);
  }

  // Test with mixed valid and invalid certificate formats.
  {
    const invalidCert = '-----BEGIN CERTIFICATE-----\nvalid cert content\n-----END CERTIFICATE-----';
    assert.throws(() => tls.setDefaultCACertificates([fixtureCert, invalidCert]), {
      code: 'ERR_OSSL_PEM_ASN1_LIB',
    });
    assertEqualCerts(tls.getCACertificates('default'), expectedCerts);
  }
}

const originalDefaultCerts = tls.getCACertificates('default');
testRecovery(originalDefaultCerts);

// Check that recovery still works after replacing the default certificates.
const subset = tls.getCACertificates('bundled').slice(0, 3);
tls.setDefaultCACertificates(subset);
assertEqualCerts(tls.getCACertificates('default'), subset);
testRecovery(subset);
