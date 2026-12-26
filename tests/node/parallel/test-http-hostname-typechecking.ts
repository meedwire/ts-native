// Port of test/parallel/test-http-hostname-typechecking.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: Date comes from native:date; the invalid hostnames are passed on purpose (@ts-expect-error: the test checks ERR_INVALID_ARG_TYPE).
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import http from "native:http";
import { Date } from "native:date";

// All of these values should cause http.request() to throw synchronously
// when passed as the value of either options.hostname or options.host
const vals = [{}, [], NaN, Infinity, -Infinity, true, false, 1, 0, new Date()];

vals.forEach((v) => {
  const received = common.invalidArgTypeHelper(v);
  assert.throws(
    // @ts-expect-error: an invalid hostname on purpose (it must throw ERR_INVALID_ARG_TYPE).
    () => http.request({ hostname: v }),
    {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
      message: 'The "options.hostname" property must be of ' +
               'type string or one of undefined or null.' +
               received
    }
  );

  assert.throws(
    // @ts-expect-error: an invalid host on purpose (it must throw ERR_INVALID_ARG_TYPE).
    () => http.request({ host: v }),
    {
      code: 'ERR_INVALID_ARG_TYPE',
      name: 'TypeError',
      message: 'The "options.host" property must be of ' +
               'type string or one of undefined or null.' +
               received
    }
  );
});

// These values are OK and should not throw synchronously.
// Only testing for 'hostname' validation so ignore connection errors.
const dontCare = () => {};
const values = ['', undefined, null];
for (const v of values) {
  http.request({ hostname: v }).on('error', dontCare).end();
  http.request({ host: v }).on('error', dontCare).end();
}
