// Port of test/parallel/test-http-outgoing-settimeout.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import { setTimeout } from "native:timers";
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";

import { OutgoingMessage } from "native:http";
import { Socket } from "native:net";

// Node's test hands OutgoingMessage a duck-typed `{ setTimeout }`; a Socket whose setTimeout reports the call is
// the same fake with a declared type (an unconnected Socket has no handle, so nothing else runs).
class SetTimeoutSocket extends Socket {
  onSetTimeout: (msecs: number) => void;
  constructor(onSetTimeout: (msecs: number) => void) {
    super();
    this.onSetTimeout = onSetTimeout;
  }
  setTimeout(msecs: number): this {
    this.onSetTimeout(msecs);
    return this;
  }
}

{
  // Tests for settimeout method with socket
  const expectedMsecs = 42;
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.socket = new SetTimeoutSocket(common.mustCall((msecs: number) => {
    assert.strictEqual(msecs, expectedMsecs);
  }));
  outgoingMessage.setTimeout(expectedMsecs);
}

{
  // Tests for settimeout method without socket
  const expectedMsecs = 23;
  const outgoingMessage = new OutgoingMessage();
  outgoingMessage.setTimeout(expectedMsecs);

  outgoingMessage.emit('socket', new SetTimeoutSocket(common.mustCall((msecs: number) => {
    assert.strictEqual(msecs, expectedMsecs);
  })));
}
