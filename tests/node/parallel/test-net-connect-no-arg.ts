// Port of test/parallel/test-net-connect-no-arg.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

// Tests that net.connect() called without arguments throws ERR_MISSING_ARGS.

assert.throws(() => {
  // @ts-expect-error: missing or empty arguments on purpose (ERR_MISSING_ARGS).
  net.connect();
}, {
  code: 'ERR_MISSING_ARGS',
  message: 'The "options" or "port" or "path" argument must be specified',
});

assert.throws(() => {
  // @ts-expect-error: missing or empty arguments on purpose (ERR_MISSING_ARGS).
  new net.Socket().connect();
}, {
  code: 'ERR_MISSING_ARGS',
  message: 'The "options" or "port" or "path" argument must be specified',
});

assert.throws(() => {
  // @ts-expect-error: missing or empty arguments on purpose (ERR_MISSING_ARGS).
  net.connect({});
}, {
  code: 'ERR_MISSING_ARGS',
  message: 'The "options" or "port" or "path" argument must be specified',
});

assert.throws(() => {
  // @ts-expect-error: missing or empty arguments on purpose (ERR_MISSING_ARGS).
  new net.Socket().connect({});
}, {
  code: 'ERR_MISSING_ARGS',
  message: 'The "options" or "port" or "path" argument must be specified',
});
