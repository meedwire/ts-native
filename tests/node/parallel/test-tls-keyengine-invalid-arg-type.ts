// Port of test/parallel/test-tls-keyengine-invalid-arg-type.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

assert.throws(
  () => {
    // @ts-expect-error: a number engine, on purpose (ERR_INVALID_ARG_TYPE)
    tls.createSecureContext({ privateKeyEngine: 0,
                              privateKeyIdentifier: 'key' });
  },
  { code: 'ERR_INVALID_ARG_TYPE',
    message: / Received type number \(0\)$/ });

assert.throws(
  () => {
    tls.createSecureContext({ privateKeyEngine: 'engine',
                              // @ts-expect-error: a number identifier, on purpose (ERR_INVALID_ARG_TYPE)
                              privateKeyIdentifier: 0 });
  },
  { code: 'ERR_INVALID_ARG_TYPE',
    message: / Received type number \(0\)$/ });
