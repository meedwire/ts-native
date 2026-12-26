// Port of test/parallel/test-http2-too-large-headers.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import type { Settings } from "native:http2";
import assert from "native:assert";
const {
  NGHTTP2_ENHANCE_YOUR_CALM
} = http2.constants;

for (const prototype of ['maxHeaderListSize', 'maxHeaderSize']) {
  // `{ [prototype]: 100 }` written per setting name (a computed key is outside TS Native Strong).
  const settings: Settings = prototype === 'maxHeaderListSize' ? { maxHeaderListSize: 100 } : { maxHeaderSize: 100 };
  const server = http2.createServer({ settings });
  server.on('stream', common.mustNotCall());

  server.listen(0, common.mustCall(() => {
    const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);

    client.on('remoteSettings', () => {
      const req = client.request({ 'foo': 'a'.repeat(1000) });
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
    });

  }));
}
