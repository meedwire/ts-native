// Port of test/parallel/test-http-double-content-length.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: the call that passes an invalid argument on purpose is marked @ts-expect-error.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
import http from "native:http";
import assert from "native:assert";

// The callback should never be invoked because the server
// should respond with a 400 Client Error when a double
// Content-Length header is received.
const server = http.createServer(common.mustNotCall());
server.on('clientError', common.mustCall((err, socket) => {
  assert.match(err.message, /^Parse Error/);
  assert.strictEqual(err.code, 'HPE_UNEXPECTED_CONTENT_LENGTH');
  socket.destroy();
}));

server.listen(0, () => {
  // @ts-expect-error: two numeric Content-Length values (the test checks the server's error)
  const req = http.get({
    port: (server.address() as AddressInfo).port,
    // Send two content-length header values.
    headers: { 'Content-Length': [1, 2] }
  }, common.mustNotCall('an error should have occurred'));
  req.on('error', common.mustCall(() => {
    server.close();
  }));
});
