// Port of test/parallel/test-tls-transport-destroy-after-own-gc.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Flags: --expose-gc
// Regression test for https://github.com/nodejs/node/issues/17475
// Unfortunately, this tests only "works" reliably when checked with valgrind or
// a similar tool.
import { setImmediate } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import { TLSSocket } from "native:tls";
import { duplexPair } from "native:stream";

let [ clientSide ] = duplexPair();

let clientTLS = new TLSSocket(clientSide, { isServer: false });
let clientTLSHandle = clientTLS._handle;  // eslint-disable-line no-unused-vars

setImmediate(() => {
  clientTLS = null;
  globalThis.gc();
  clientTLSHandle = null;
  globalThis.gc();
  setImmediate(() => {
    clientSide = null;
    globalThis.gc();
  });
});
