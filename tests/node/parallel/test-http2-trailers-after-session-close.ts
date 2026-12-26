// Port of test/parallel/test-http2-trailers-after-session-close.js (Node v22.22.2): requires are native:* imports and
// the built-ins ts-native imports explicitly are imported; the test logic is unchanged.
// Typed: the stream has its session here.
// Adapted for TS Native Strong: computed header keys [HTTP2_HEADER_X] are written as the constant's value (the same key).
// Fixes: https://github.com/nodejs/node/issues/42713
import type { Buffer } from "native:buffer";
import "native:string";
import type { AddressInfo } from "native:net";
import * as common from "../common/index.ts";
if (!common.hasCrypto) {
  common.skip('missing crypto');
}
import assert from "native:assert";
import http2 from "native:http2";

const {
  HTTP2_HEADER_PATH,
  HTTP2_HEADER_STATUS,
  HTTP2_HEADER_METHOD,
} = http2.constants;

const server = http2.createServer();
server.on('stream', common.mustCall((stream) => {
  server.close();
  stream.session!.close();
  stream.on('wantTrailers', common.mustCall(() => {
    stream.sendTrailers({ xyz: 'abc' });
  }));

  stream.respond({ ':status': 200 }, { waitForTrailers: true });
  stream.write('some data');
  stream.end();
}));

server.listen(0, common.mustCall(() => {
  const port = (server.address() as AddressInfo).port;
  const client = http2.connect(`http://localhost:${port}`);
  client.socket.on('close', common.mustCall());
  const req = client.request({
    ':path': '/',
    ':method': 'POST',
  });
  req.end();
  req.on('response', common.mustCall());
  let data = '';
  req.on('data', (chunk: Buffer) => {
    data += chunk;
  });
  req.on('end', common.mustCall(() => {
    assert.strictEqual(data, 'some data');
  }));
  req.on('trailers', common.mustCall((headers) => {
    assert.strictEqual(headers.xyz, 'abc');
  }));
  req.on('close', common.mustCall());
}));
