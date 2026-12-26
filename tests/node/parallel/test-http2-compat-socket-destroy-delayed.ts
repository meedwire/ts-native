// Port of test/parallel/test-http2-compat-socket-destroy-delayed.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
import { setImmediate } from "native:timers";
import type { Buffer } from "native:buffer";
import "native:string";
import type { IncomingMessage, ServerResponse } from "native:http";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
const { mustCall } = common;

if (!common.hasCrypto)
  common.skip('missing crypto');

import http2 from "native:http2";
import assert from "native:assert";

const {
  HTTP2_HEADER_PATH,
  HTTP2_HEADER_METHOD,
} = http2.constants;

// This tests verifies that calling `req.socket.destroy()` via
// setImmediate does not crash.
// Fixes https://github.com/nodejs/node/issues/22855.

const app = http2.createServer(mustCall((req: import("native:http2").Http2ServerRequest, res: import("native:http2").Http2ServerResponse) => {
  res.end('hello');
  setImmediate(() => req.socket.destroy());
}));

app.listen(0, mustCall(() => {
  const session = http2.connect(`http://localhost:${(app.address() as AddressInfo).port}`);
  const request = session.request({
    ':path': '/',
    ':method': 'get'
  });
  request.once('response', mustCall((headers, flags) => {
    let data = '';
    request.on('data', (chunk: Buffer) => { data += chunk; });
    request.on('end', mustCall(() => {
      assert.strictEqual(data, 'hello');
      session.close();
      app.close();
    }));
  }));
  request.end();
}));
