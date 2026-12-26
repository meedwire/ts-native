// Port of test/parallel/test-http2-status-code-invalid.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const server = http2.createServer();

function expectsError(code: number) {
  return common.expectsError({
    code: 'ERR_HTTP2_STATUS_INVALID',
    name: 'RangeError',
    message: `Invalid status code: ${code}`
  });
}

server.on('stream', common.mustCall((stream) => {

  // Anything lower than 100 and greater than 599 is rejected
  [ 99, 700, 1000 ].forEach((i) => {
    assert.throws(() => stream.respond({ ':status': i }), expectsError(i));
  });

  stream.respond();
  stream.end();
}));

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();
  req.on('response', common.mustCall((headers) => {
    assert.strictEqual(headers[':status'], 200);
  }));
  req.resume();
  req.on('end', common.mustCall(() => {
    server.close();
    client.close();
  }));
}));
