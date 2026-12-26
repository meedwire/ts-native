// Port of test/parallel/test-http2-server-settimeout-no-callback.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid callbacks are passed on purpose (@ts-expect-error).
// Typed: verifyCallbacks takes the http2 server or the secure one.
import { setTimeout } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";

// Verify that setTimeout callback verifications work correctly
const verifyCallbacks = (server: import("native:http2").Http2Server | import("native:http2").Http2SecureServer) => {
  const testTimeout = 10;

  [true, 1, {}, [], null, 'test'].forEach((notFunction) => {
    assert.throws(
      // @ts-expect-error: a non-function callback on purpose (ERR_INVALID_ARG_TYPE).
      () => server.setTimeout(testTimeout, notFunction),
      {
        name: 'TypeError',
        code: 'ERR_INVALID_ARG_TYPE',
      }
    );
  });

  // No callback
  const returnedVal = server.setTimeout(testTimeout);
  assert.strictEqual(returnedVal.timeout, testTimeout);
};

// Test with server
{
  const server = http2.createServer();
  verifyCallbacks(server);
}

// Test with secure server
{
  const secureServer = http2.createSecureServer({});
  verifyCallbacks(secureServer);
}
