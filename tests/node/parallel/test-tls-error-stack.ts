// Port of test/parallel/test-tls-error-stack.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the validation function gets the thrown Error (with its OpenSSL error stack).
// This tests that the crypto error stack can be correctly converted.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

assert.throws(() => {
  tls.createSecureContext({ clientCertEngine: 'x' });
}, (err: Error & { opensslErrorStack?: string[] }) => {
  return err.name === 'Error' &&
         /could not load the shared library/.test(err.message) &&
         Array.isArray(err.opensslErrorStack) &&
        err.opensslErrorStack.length > 0;
});
