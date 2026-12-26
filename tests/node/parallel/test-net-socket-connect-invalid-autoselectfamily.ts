// Port of test/parallel/test-net-socket-connect-invalid-autoselectfamily.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

assert.throws(() => {
  // @ts-expect-error: an invalid autoSelectFamily on purpose (ERR_INVALID_ARG_TYPE).
  net.connect({ port: 8080, autoSelectFamily: 'INVALID' });
}, { code: 'ERR_INVALID_ARG_TYPE' });
