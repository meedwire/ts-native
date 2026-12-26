// Port of test/parallel/test-tls-legacy-deprecated.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --no-warnings
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";

common.expectWarning(
  'DeprecationWarning',
  'tls.createSecurePair() is deprecated. Please use tls.TLSSocket instead.',
  'DEP0064'
);

tls.createSecurePair();
