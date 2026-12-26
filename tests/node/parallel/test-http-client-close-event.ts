// Port of test/parallel/test-http-client-close-event.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";

// This test ensures that the `'close'` event is emitted after the `'error'`
// event when a request is made and the socket is closed before we started to
// receive a response.

import assert from "native:assert";
import http from "native:http";

const server = http.createServer(common.mustNotCall());

server.listen(0, common.mustCall(() => {
  const req = http.get({ port: (server.address() as AddressInfo).port }, common.mustNotCall());
  let errorEmitted = false;

  req.on('error', common.mustCall((err) => {
    errorEmitted = true;
    assert.strictEqual(err.constructor, Error);
    assert.strictEqual(err.message, 'socket hang up');
    assert.strictEqual(err.code, 'ECONNRESET');
  }));

  req.on('close', common.mustCall(() => {
    assert.strictEqual(req.destroyed, true);
    assert.strictEqual(errorEmitted, true);
    server.close();
  }));

  req.destroy();
}));
