// Port of test/parallel/test-http-set-max-idle-http-parser.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: _http_common.
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
const httpCommon = require('_http_common');
import http from "native:http";

[Symbol(), {}, [], () => {}, 1n, true, '1', null, undefined].forEach((value) => {
  assert.throws(() => http.setMaxIdleHTTPParsers(value), { code: 'ERR_INVALID_ARG_TYPE' });
});

[-1, -Infinity, NaN, 0, 1.1].forEach((value) => {
  assert.throws(() => http.setMaxIdleHTTPParsers(value), { code: 'ERR_OUT_OF_RANGE' });
});

[1, Number.MAX_SAFE_INTEGER].forEach((value) => {
  assert.notStrictEqual(httpCommon.parsers.max, value);
  http.setMaxIdleHTTPParsers(value);
  assert.strictEqual(httpCommon.parsers.max, value);
});
