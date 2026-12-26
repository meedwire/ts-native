// Port of test/parallel/test-http-outgoing-destroy.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import * as common from "../common/index.ts";
import assert from "native:assert";

import http from "native:http";
const OutgoingMessage = http.OutgoingMessage;

{
  const msg = new OutgoingMessage();
  assert.strictEqual(msg.destroyed, false);
  msg.destroy();
  assert.strictEqual(msg.destroyed, true);
  msg.write('asd', common.mustCall((err) => {
    assert.strictEqual(err!.code, 'ERR_STREAM_DESTROYED');
  }));
  msg.on('error', common.mustNotCall());
}
