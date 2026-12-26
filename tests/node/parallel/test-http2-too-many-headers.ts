// Port of test/parallel/test-http2-too-many-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import assert from "native:assert";
const {
  NGHTTP2_ENHANCE_YOUR_CALM
} = http2.constants;

// By default, the maximum number of header fields allowed per
// block is 128, including the HTTP pseudo-header fields. The
// minimum value for servers is 4, setting this to any value
// less than 4 will still leave the minimum to 4.
const server = http2.createServer({ maxHeaderListPairs: 0 });
server.on('stream', common.mustNotCall());

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

  const req = client.request({ foo: 'bar' });
  req.on('error', common.expectsError({
    code: 'ERR_HTTP2_STREAM_ERROR',
    name: 'Error',
    message: 'Stream closed with error code NGHTTP2_ENHANCE_YOUR_CALM'
  }));
  req.on('close', common.mustCall(() => {
    assert.strictEqual(req.rstCode, NGHTTP2_ENHANCE_YOUR_CALM);
    server.close();
    client.close();
  }));

}));
