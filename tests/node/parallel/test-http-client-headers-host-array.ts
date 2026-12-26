// Port of test/parallel/test-http-client-headers-host-array.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import "../common/index.ts";

import assert from "native:assert";
import http from "native:http";

{

  const options = {
    port: '80',
    path: '/',
    headers: {
      host: []
    }
  };

  assert.throws(() => {
    http.request(options);
  }, {
    code: /ERR_INVALID_ARG_TYPE/
  }, 'http request should throw when passing array as header host');
}
