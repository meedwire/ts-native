// Port of test/parallel/test-http2-createserver-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adaptation: @ts-expect-error on the calls that pass invalid options on purpose; the computed-key options literal is built with common.setKey.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import http2 from "native:http2";

// Error if invalid options are passed to createServer.
const invalidOptions = [1, true, 'test', null, Symbol('test')];
invalidOptions.forEach((invalidOption) => {
  assert.throws(
    // @ts-expect-error invalid options on purpose
    () => http2.createServer(invalidOption),
    {
      name: 'TypeError',
      code: 'ERR_INVALID_ARG_TYPE',
      message: 'The "options" argument must be of type object.' +
               common.invalidArgTypeHelper(invalidOption)
    }
  );
});

// Error if invalid options.settings are passed to createServer.
invalidOptions.forEach((invalidSettingsOption) => {
  assert.throws(
    // @ts-expect-error invalid options.settings on purpose
    () => http2.createServer({ settings: invalidSettingsOption }),
    {
      name: 'TypeError',
      code: 'ERR_INVALID_ARG_TYPE',
      message: 'The "options.settings" property must be of type object.' +
               common.invalidArgTypeHelper(invalidSettingsOption)
    }
  );
});

// Test that http2.createServer validates input options.
Object.entries({
  maxSessionInvalidFrames: [
    {
      val: -1,
      err: {
        name: 'RangeError',
        code: 'ERR_OUT_OF_RANGE',
      },
    },
    {
      val: Number.NEGATIVE_INFINITY,
      err: {
        name: 'RangeError',
        code: 'ERR_OUT_OF_RANGE',
      },
    },
  ],
  maxSessionRejectedStreams: [
    {
      val: -1,
      err: {
        name: 'RangeError',
        code: 'ERR_OUT_OF_RANGE',
      },
    },
    {
      val: Number.NEGATIVE_INFINITY,
      err: {
        name: 'RangeError',
        code: 'ERR_OUT_OF_RANGE',
      },
    },
  ]
}).forEach(([opt, tests]) => {
  tests.forEach(({ val, err }) => {
    const options: Record<string, number> = {};
    common.setKey(options, opt, val);
    assert.throws(
      () => http2.createServer(options),
      err
    );
  });
});
