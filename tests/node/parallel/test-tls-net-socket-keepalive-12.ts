// Port of test/parallel/test-tls-net-socket-keepalive-12.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// test-tls-net-socket-keepalive specifically for TLS1.2.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import tls from "native:tls";

tls.DEFAULT_MAX_VERSION = 'TLSv1.2';

import "./test-tls-net-socket-keepalive.ts";
