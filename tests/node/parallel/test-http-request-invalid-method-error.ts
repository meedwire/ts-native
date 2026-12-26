// Port of test/parallel/test-http-request-invalid-method-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

assert.throws(
  () => http.request({ method: '\0' }),
  {
    code: 'ERR_INVALID_HTTP_TOKEN',
    name: 'TypeError',
    message: 'Method must be a valid HTTP token ["\u0000"]'
  }
);
