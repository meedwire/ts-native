// Port of test/parallel/test-http2-util-nghttp2error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http2/util.
// Flags: --expose-internals
import "native:string";
import "../common/index.ts";
import { strictEqual, throws } from "native:assert";
const { NghttpError } = require('internal/http2/util');

throws(() => {
  const err = new NghttpError(-501);
  strictEqual(err.errno, -501);
  throw err;
}, {
  code: 'ERR_HTTP2_ERROR',
  constructor: NghttpError,
  message: 'Invalid argument'
});

// Should convert the NghttpError object to string properly
{
  const err = new NghttpError(401);
  strictEqual(err.toString(), 'Error [ERR_HTTP2_ERROR]: Unknown error code');
}
