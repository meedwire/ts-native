// Port of test/parallel/test-http2-head-request.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import http2 from "native:http2";

const errCheck = common.expectsError({
  name: 'Error',
  code: 'ERR_STREAM_WRITE_AFTER_END',
  message: 'write after end'
}, 1);

const {
  HTTP2_HEADER_PATH,
  HTTP2_HEADER_METHOD,
  HTTP2_HEADER_STATUS,
  HTTP2_METHOD_HEAD,
} = http2.constants;

const server = http2.createServer();
server.on('stream', (stream, headers) => {

  assert.strictEqual(headers[':method'], HTTP2_METHOD_HEAD);

  stream.respond({ ':status': 200 });

  // Because this is a head request, the outbound stream is closed automatically
  stream.on('error', errCheck);
  stream.write('data');
});


server.listen(0, () => {

  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const req = client.request({
    ':method': HTTP2_METHOD_HEAD,
    ':path': '/'
  });

  req.on('response', common.mustCall((headers, flags) => {
    assert.strictEqual(headers[':status'], 200);
    assert.strictEqual(flags, 5); // The end of stream flag is set
  }));
  req.on('data', common.mustNotCall());
  req.on('end', common.mustCall(() => {
    server.close();
    client.close();
  }));
});
