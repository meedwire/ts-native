// Port of test/parallel/test-tls-ticket-12.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

// Run test-tls-ticket.js with TLS1.2

import tls from "native:tls";

tls.DEFAULT_MAX_VERSION = 'TLSv1.2';

import "./test-tls-ticket.ts";
