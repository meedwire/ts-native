// Port of test/parallel/test-http2-server-rst-before-respond.js (Node v22.22.2): requires are native:* imports and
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
server.on('stream', common.mustCall(onStream));

function onStream(stream: { close: () => void; additionalHeaders: (arg0: { ':status': number; abc: number; }) => void; }, headers: undefined, flags: undefined) {
  stream.close();

  assert.throws(() => {
    stream.additionalHeaders({
      ':status': 123,
      'abc': 123
    });
  }, { code: 'ERR_HTTP2_INVALID_STREAM' });
}

server.listen(0);

server.on('listening', common.mustCall(() => {
  const client = h2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  const req = client.request();
  req.on('headers', common.mustNotCall());
  req.on('close', common.mustCall(() => {
    assert.strictEqual(h2.constants.NGHTTP2_NO_ERROR, req.rstCode);
    server.close();
    client.close();
  }));
  req.on('response', common.mustNotCall());
}));
