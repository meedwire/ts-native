// Port of test/parallel/test-tls-snicallback-error.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";
import net from "native:net";
import tls from "native:tls";

for (const SNICallback of ['fhqwhgads', 42, {}, []]) {
  assert.throws(() => {
    // @ts-expect-error: an SNICallback that is not a function, on purpose (ERR_INVALID_ARG_TYPE)
    tls.createServer({ SNICallback });
  }, {
    code: 'ERR_INVALID_ARG_TYPE',
    name: 'TypeError',
  });

  assert.throws(() => {
    // @ts-expect-error: an SNICallback that is not a function, on purpose (ERR_INVALID_ARG_TYPE)
    new tls.TLSSocket(new net.Socket(), { isServer: true, SNICallback });
  }, {
    code: 'ERR_INVALID_ARG_TYPE',
    name: 'TypeError',
  });
}
