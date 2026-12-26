// Port of test/parallel/test-http-client-invalid-path.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

assert.throws(() => {
  http.request({
    path: '/thisisinvalid\uffe2'
  }).end();
}, {
  code: 'ERR_UNESCAPED_CHARACTERS',
  name: 'TypeError'
});
