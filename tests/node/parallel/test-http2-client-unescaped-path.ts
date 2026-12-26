// Port of test/parallel/test-http2-client-unescaped-path.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto)
  common.skip('missing crypto');
import http2 from "native:http2";
import Countdown from "../common/countdown.ts";

const server = http2.createServer();

server.on('stream', common.mustNotCall());

const count = 32;

server.listen(0, common.mustCall(() => {
  const client = http2.connect(`http://localhost:${(server.address() as AddressInfo).port}`);
  client.setMaxListeners(33);

  const countdown = new Countdown(count + 1, () => {
    server.close();
    client.close();
  });

  // nghttp2 will catch the bad header value for us.
  function doTest(i: number) {
    const req = client.request({ ':path': `bad${String.fromCharCode(i)}path` });
    req.on('error', common.expectsError({
      code: 'ERR_HTTP2_STREAM_ERROR',
      name: 'Error',
      message: 'Stream closed with error code NGHTTP2_PROTOCOL_ERROR'
    }));
    req.on('close', common.mustCall(() => countdown.dec()));
  }

  for (let i = 0; i <= count; i += 1)
    doTest(i);
}));
