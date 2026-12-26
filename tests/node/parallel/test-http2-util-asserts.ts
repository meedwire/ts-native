// Port of test/parallel/test-http2-util-asserts.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Out of reach: Node internals with no public API: internal/http2/util.
// Flags: --expose-internals
import { Date } from "native:date";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
const {
  assertIsObject,
  assertWithinRange,
} = require('internal/http2/util');

[
  undefined,
  {},
  { __proto__: null },
  new Date(),
  new (class Foo {})(),
].forEach((input) => {
  assertIsObject(input, 'foo', 'Object');
});

[
  1,
  false,
  'hello',
  NaN,
  Infinity,
  [],
  [{}],
].forEach((input) => {
  assert.throws(
    () => assertIsObject(input, 'foo', 'Object'),
    {
      code: 'ERR_INVALID_ARG_TYPE',
      message: 'The "foo" argument must be of type object.' +
                common.invalidArgTypeHelper(input)
    });
});

assertWithinRange('foo', 1, 0, 2);

assert.throws(() => assertWithinRange('foo', 1, 2, 3),
              {
                code: 'ERR_HTTP2_INVALID_SETTING_VALUE',
                message: 'Invalid value for setting "foo": 1'
              });
