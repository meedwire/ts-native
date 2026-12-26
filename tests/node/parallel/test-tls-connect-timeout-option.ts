// Port of test/parallel/test-tls-connect-timeout-option.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";

// This test verifies that `tls.connect()` honors the `timeout` option when the
// socket is internally created.

if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import tls from "native:tls";

const socket = tls.connect({
  port: 42,
  lookup: () => {},
  timeout: 1000
});

assert.strictEqual(socket.timeout, 1000);
