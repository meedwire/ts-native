// Port of test/parallel/test-net-server-options.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

// @ts-expect-error: invalid options on purpose (ERR_INVALID_ARG_TYPE).
assert.throws(() => net.createServer('path'),
              {
                code: 'ERR_INVALID_ARG_TYPE',
                name: 'TypeError'
              });

// @ts-expect-error: invalid options on purpose (ERR_INVALID_ARG_TYPE).
assert.throws(() => net.createServer(0),
              {
                code: 'ERR_INVALID_ARG_TYPE',
                name: 'TypeError'
              });
