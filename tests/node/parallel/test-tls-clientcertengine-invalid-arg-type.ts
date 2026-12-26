// Port of test/parallel/test-tls-clientcertengine-invalid-arg-type.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: an invalid option is passed on purpose (@ts-expect-error).
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

{
  assert.throws(
    // @ts-expect-error: an invalid clientCertEngine on purpose (ERR_INVALID_ARG_TYPE).
    () => { tls.createSecureContext({ clientCertEngine: 0 }); },
    { code: 'ERR_INVALID_ARG_TYPE',
      message: / Received type number \(0\)/ });
}
