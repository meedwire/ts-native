// Port of test/parallel/test-http2-options-max-headers-block-length.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import assert from "native:assert";
import h2 from "native:http2";

const server = h2.createServer();

// We use the lower-level API here
server.on('stream', common.mustNotCall());
server.listen(0, common.mustCall(() => {

  // Setting the maxSendHeaderBlockLength, then attempting to send a
  // headers block that is too big should cause a 'frameError' to
  // be emitted, and will cause the stream to be shutdown.
  const options = {
    maxSendHeaderBlockLength: 10
  };

  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`,
                            options);

  client.on('error', () => {});

  const req = client.request();
  req.on('response', common.mustNotCall());

  req.resume();
  req.on('close', common.mustCall(() => {
    client.close();
    server.close();
  }));

  req.on('frameError', common.mustCall((type, code) => {
    assert.strictEqual(code, h2.constants.NGHTTP2_FRAME_SIZE_ERROR);
  }));

  // NGHTTP2 will automatically send the NGHTTP2_REFUSED_STREAM with
  // the GOAWAY frame.
  req.on('error', common.expectsError({
    code: 'ERR_HTTP2_STREAM_ERROR',
    name: 'Error',
    message: 'Stream closed with error code NGHTTP2_REFUSED_STREAM'
  }));
}));
