// Port of test/parallel/test-tls-wrap-event-emmiter.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Issue: https://github.com/nodejs/node/issues/3655
// Test checks if we get exception instead of runtime error
// Adaptation: @ts-expect-error on the TLSSocket constructor call, because the test passes an EventEmitter on purpose to prove the runtime validation.
import "native:string";
import __node_tls from "native:tls";
import __node_events from "native:events";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');

import assert from "native:assert";

const TlsSocket = __node_tls.TLSSocket;
const EventEmitter = __node_events.EventEmitter;
assert.throws(
  () => {
    // @ts-expect-error the test passes a non-socket on purpose
    new TlsSocket(new EventEmitter());
  },
  TypeError
);
