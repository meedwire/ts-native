// Port of test/parallel/test-http-invalid-path-chars.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import http from "native:http";

const theExperimentallyDeterminedNumber = 39;

for (let i = 0; i <= theExperimentallyDeterminedNumber; i++) {
  const prefix = 'a'.repeat(i);
  for (let i = 0; i <= 32; i++) {
    assert.throws(() => {
      // @ts-expect-error: assert.fail as the callback the invalid request never calls, as in the Node test
      http.request({ path: prefix + String.fromCodePoint(i) }, assert.fail);
    }, {
      code: 'ERR_UNESCAPED_CHARACTERS',
      name: 'TypeError',
      message: 'Request path contains unescaped characters'
    });
  }
}
