// Port of test/parallel/test-tls-get-ca-certificates-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// This tests that tls.getCACertificates() throws error when being
// passed an invalid argument.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto) common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

for (const invalid of [1, null, () => {}, true]) {
  // @ts-expect-error: a type that is not a string, on purpose (ERR_INVALID_ARG_TYPE)
  assert.throws(() => tls.getCACertificates(invalid), {
    code: 'ERR_INVALID_ARG_TYPE'
  });
}

// @ts-expect-error: an unknown store name, on purpose (ERR_INVALID_ARG_VALUE)
assert.throws(() => tls.getCACertificates('test'), {
  code: 'ERR_INVALID_ARG_VALUE'
});
