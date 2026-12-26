// Port of test/parallel/test-net-better-error-messages-path.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: invalid arguments are passed on purpose (@ts-expect-error: the test checks the error they cause).
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";
import net from "native:net";

{
  const fp = '/tmp/fadagagsdfgsdf';
  const c = net.connect(fp);

  c.on('connect', common.mustNotCall());
  c.on('error', common.expectsError({
    code: 'ENOENT',
    message: `connect ENOENT ${fp}`
  }));
}

{
  assert.throws(
    // @ts-expect-error: an invalid path on purpose (ERR_INVALID_ARG_TYPE).
    () => net.createConnection({ path: {} }),
    { code: 'ERR_INVALID_ARG_TYPE' }
  );
}
