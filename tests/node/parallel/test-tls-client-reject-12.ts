// Port of test/parallel/test-tls-client-reject-12.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// test-tls-client-reject specifically for TLS1.2.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";

tls.DEFAULT_MAX_VERSION = 'TLSv1.2';

import "./test-tls-client-reject.ts";
